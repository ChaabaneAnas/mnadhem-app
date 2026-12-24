import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { OrderStatus, ShipmentStatus, type Courier, type Prisma, WorkspaceKind } from '@mnadhem/database';
import { PDFDocument } from 'pdf-lib';
import { PrismaService } from '../prisma/prisma.service';
import { labelUrlFor, trackingUrlFor } from '../couriers/carrier-catalog';
import { mayHaveGoneThrough } from '../couriers/courier-http';
import { CourierRegistryService } from '../couriers/courier-registry.service';
import { WITH_PICKUP, type AwbRequest, type AwbResult, type CarrierCredentials } from '../couriers/carrier.types';
import { InventoryStateMachineService } from '../webhooks/inventory-state-machine.service';
import { claimCutoff } from './label-claim';

/**
 * The on-demand steps between a confirmed order and a collected parcel:
 * request an AWB, print the label, ask for a pickup.
 *
 * Kept out of OrdersService, which owns order CRUD and stock reservation. The
 * two touch the same rows but for different reasons, and only this one talks to
 * a carrier.
 *
 * None of these actions moves stock. A manual order reserves its stock at
 * creation (OrdersService.createManual), so an AWB and a pickup only advance
 * the order's status — see PRE_TRANSIT_STATUSES in the inventory state machine,
 * which relies on exactly that.
 */

export interface SkippedOrder {
  orderId: string;
  reference: string;
  /** Stable code the frontend translates; see the `errors` message namespace. */
  reason: string;
}

export interface FulfillmentResult {
  succeeded: number;
  skipped: SkippedOrder[];
}

export interface PrintLabelsResult extends FulfillmentResult {
  /** Merged PDF, base64. Null when no selected label is a stored PDF. */
  pdfBase64: string | null;
  /** Labels that exist only as a carrier page to open and print. */
  labelLinks: { orderId: string; reference: string; url: string }[];
}

export interface SyncStatusesResult {
  /** Open parcels whose state was read. */
  checked: number;
  /** Of those, how many moved on our side. */
  updated: number;
  /** Parcels whose state could not be read; logged. */
  failed: number;
}

/**
 * How long "Sync" keeps asking a rate-limited carrier while the merchant waits.
 * What is left is read by the half-hourly poll.
 */
const SYNC_BUDGET_MS = 15_000;

/** Order shape the fulfillment actions need, including what a carrier asks for. */
const ORDER_INCLUDE = {
  items: { include: { variant: { select: { name: true } } } },
  shipment: true,
  tenant: { select: { name: true, workspace: { select: { kind: true } } } },
} satisfies Prisma.OrderInclude;

type FulfillableOrder = Prisma.OrderGetPayload<{ include: typeof ORDER_INCLUDE }>;

/** "colissimo-poll", "first-delivery-poll": where an audited status change came from. */
const pollSource = (courier: Courier) => `${courier.toLowerCase().replaceAll('_', '-')}-poll`;

@Injectable()
export class OrderFulfillmentService {
  private readonly logger = new Logger(OrderFulfillmentService.name);

  /** Set while a poll runs, so a slow one is not overlapped by the next. */
  private polling = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: CourierRegistryService,
    private readonly stateMachine: InventoryStateMachineService,
  ) {}

  /** The selected orders that are in the caller's stores; the rest are reported missing. */
  private load(orderIds: string[], storeIds: string[]): Promise<FulfillableOrder[]> {
    return this.prisma.order.findMany({
      where: { id: { in: [...new Set(orderIds)] }, tenantId: { in: storeIds }, deletedAt: null },
      include: ORDER_INCLUDE,
      orderBy: { createdAt: 'asc' },
    });
  }

  /**
   * Ids that matched no live order — deleted, or another tenant's. Reported as
   * skipped rather than ignored, so the counts in the toast always add up to
   * what the merchant selected.
   */
  private missing(orderIds: string[], found: FulfillableOrder[]): SkippedOrder[] {
    const seen = new Set(found.map((order) => order.id));
    return [...new Set(orderIds)]
      .filter((id) => !seen.has(id))
      .map((id) => ({ orderId: id, reference: '—', reason: 'ORDER_NOT_FOUND' }));
  }

  private toAwbRequest(order: FulfillableOrder): AwbRequest {
    return {
      reference: order.reference,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      wilaya: order.wilaya,
      commune: order.commune,
      address: order.address,
      codAmount: Number(order.codAmount),
      items: order.items.map((item) => ({
        name: item.variant.name,
        quantity: item.quantity,
      })),
      brand: order.tenant.workspace.kind === WorkspaceKind.FULFILLMENT ? order.tenant.name : null,
    };
  }

  // ── AWB generation ────────────────────────────────────────────────────────

  /**
   * Books a label for every eligible order against the tenant's default carrier.
   *
   * The carrier call deliberately runs *outside* the database transaction.
   * Stock mutations must be transactional (CLAUDE.md rule 2), but holding a
   * transaction open across a network round-trip is what exhausts the pool
   * during a webhook burst — and these run in a loop. Each order gets its own
   * short transaction after its carrier call returns, so a failure on the
   * seventh parcel leaves the first six correctly recorded.
   */
  async generateAwbs(
    orderIds: string[],
    storeIds: string[],
    workspaceId: string,
    courierAccountId?: string,
  ): Promise<FulfillmentResult> {
    const orders = await this.load(orderIds, storeIds);
    const skipped = this.missing(orderIds, orders);

    const eligible = orders.filter((order) => {
      const reason = this.awbIneligibility(order);
      if (reason) skipped.push({ orderId: order.id, reference: order.reference, reason });
      return reason === null;
    });

    if (eligible.length === 0) return { succeeded: 0, skipped };

    // Resolved once: a missing or disabled carrier should fail the whole action
    // loudly rather than reporting every order as individually skipped.
    const courier = await this.registry.resolveForWorkspace(workspaceId, courierAccountId);

    let succeeded = 0;
    for (const { id, reference } of eligible) {
      const claimedAt = await this.claimForLabel(id);
      // Read after claiming: a long batch leaves time to edit or cancel an order.
      const [order] = await this.load([id], storeIds);
      const outcome = !order
        ? 'ORDER_NOT_FOUND'
        : claimedAt
          ? await this.generateOne(order, courier, claimedAt)
          : (this.awbIneligibility(order) ?? 'LABEL_IN_PROGRESS');
      if (outcome === null) succeeded += 1;
      else skipped.push({ orderId: id, reference, reason: outcome });
    }

    return { succeeded, skipped };
  }

  /** Returns a skip reason, or null when the order can have an AWB generated. */
  private awbIneligibility(order: FulfillableOrder): string | null {
    // Checked before status: an order that already has a waybill must never be
    // sent to the carrier again. Carriers bill per label, and a second one
    // creates a ghost parcel nobody will ever collect.
    if (order.shipment) return 'ORDER_ALREADY_HAS_AWB';
    if (order.status !== OrderStatus.PENDING_FULFILLMENT) return 'ORDER_NOT_PENDING';
    return null;
  }

  /**
   * Reserves the order for one label request, in a single statement so that two
   * requests cannot both win. Everything else that changes an order respects it.
   * Returns the claim, which only its owner may use or release, or null.
   */
  private async claimForLabel(id: string): Promise<Date | null> {
    const claimedAt = new Date();
    const { count } = await this.prisma.order.updateMany({
      where: {
        id,
        status: OrderStatus.PENDING_FULFILLMENT,
        deletedAt: null,
        OR: [{ labelStartedAt: null }, { labelStartedAt: { lte: claimCutoff() } }],
      },
      data: { labelStartedAt: claimedAt },
    });
    return count === 1 ? claimedAt : null;
  }

  /** No label came of it. If even this fails, the claim expires on its own. */
  private async releaseClaim(id: string, claimedAt: Date): Promise<void> {
    await this.prisma.order
      .updateMany({ where: { id, labelStartedAt: claimedAt }, data: { labelStartedAt: null } })
      .catch((err: unknown) =>
        this.logger.warn(`Label claim on ${id} left to expire: ${err instanceof Error ? err.message : 'unknown'}`),
      );
  }

  private async generateOne(
    order: FulfillableOrder,
    courier: CarrierCredentials,
    claimedAt: Date,
  ): Promise<string | null> {
    let awb: AwbResult;
    try {
      awb = await this.registry.generateAwb(this.toAwbRequest(order), courier);
    } catch (err) {
      this.logger.warn(
        `AWB generation failed for ${order.reference}: ${err instanceof Error ? err.message : 'unknown'}`,
      );
      await this.releaseClaim(order.id, claimedAt);
      // Trying again at once could create a second parcel, whichever the carrier.
      return mayHaveGoneThrough(err) ? 'PARCEL_NOT_CONFIRMED' : this.codeOf(err, 'COURIER_API_ERROR');
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.shipment.create({
          data: {
            orderId: order.id,
            tenantId: order.tenantId,
            trackingNumber: awb.awbNumber,
            courier: courier.account.courier,
            courierAccountId: courier.account.id,
            status: ShipmentStatus.PENDING,
            // Prisma's Bytes maps to Uint8Array; Buffer's backing store is typed
            // as possibly shared, so copy into a plain view rather than cast.
            labelPdf: awb.labelPdf ? new Uint8Array(awb.labelPdf) : null,
            labelPdfUrl: awb.labelPdfUrl,
            awbGeneratedAt: new Date(),
          },
        });

        // Undoes the shipment too: the order may have been edited or cancelled since.
        const { count } = await tx.order.updateMany({
          where: {
            id: order.id,
            labelStartedAt: claimedAt,
            status: OrderStatus.PENDING_FULFILLMENT,
            deletedAt: null,
          },
          data: { status: OrderStatus.READY_FOR_SHIPMENT, labelStartedAt: null },
        });
        if (count !== 1) throw new Error('the order changed before the answer came');
      });
      return null;
    } catch (err) {
      // The carrier has already issued this waybill and charged for it, so the
      // number is logged at error level: it is the only record left, and the
      // shipment can be reconciled by hand from it.
      this.logger.error(
        `Carrier issued AWB ${awb.awbNumber} for order ${order.reference} (${order.id}) but it ` +
          `could not be saved: ${err instanceof Error ? err.message : 'unknown'}. ` +
          'This label exists at the carrier and needs manual reconciliation.',
      );
      await this.releaseClaim(order.id, claimedAt);
      return 'AWB_NOT_RECORDED';
    }
  }

  // ── Pickup requests ───────────────────────────────────────────────────────

  /**
   * Asks each carrier to collect the selected parcels. A carrier schedules and
   * prices a pickup per visit, not per parcel, so each carrier account gets one
   * call with all of its waybills.
   */
  async requestPickups(orderIds: string[], storeIds: string[], workspaceId: string): Promise<FulfillmentResult> {
    const orders = await this.load(orderIds, storeIds);
    const skipped = this.missing(orderIds, orders);

    const byAccount = new Map<string, FulfillableOrder[]>();
    for (const order of orders) {
      const reason = this.pickupIneligibility(order);
      if (reason) {
        skipped.push({ orderId: order.id, reference: order.reference, reason });
        continue;
      }
      const accountId = order.shipment!.courierAccountId!;
      byAccount.set(accountId, [...(byAccount.get(accountId) ?? []), order]);
    }

    let succeeded = 0;
    for (const [accountId, group] of byAccount) {
      const reason = await this.requestPickup(accountId, group, workspaceId);
      if (reason === null) succeeded += group.length;
      else
        for (const order of group)
          skipped.push({ orderId: order.id, reference: order.reference, reason });
    }

    return { succeeded, skipped };
  }

  /** One carrier's visit. Returns a skip reason for the whole group, or null. */
  private async requestPickup(
    accountId: string,
    group: FulfillableOrder[],
    workspaceId: string,
  ): Promise<string | null> {
    const awbNumbers = group.map((order) => order.shipment!.trackingNumber!);

    let pickup: Awaited<ReturnType<typeof this.registry.requestPickup>>;
    try {
      const courier = await this.registry.resolveAccount(accountId, workspaceId);
      pickup = await this.registry.requestPickup(awbNumbers, courier);
    } catch (err) {
      this.logger.warn(
        `Pickup request failed for ${awbNumbers.length} parcel(s): ` +
          `${err instanceof Error ? err.message : 'unknown'}`,
      );
      return this.codeOf(err, 'COURIER_API_ERROR');
    }

    // One transaction for the batch: the carrier committed to a single visit,
    // so the orders either all reflect it or none do.
    const ids = group.map((order) => order.id);
    await this.prisma.$transaction([
      this.prisma.shipment.updateMany({
        where: { orderId: { in: ids } },
        data: {
          pickupReference: pickup.pickupReference,
          pickupScheduledAt: pickup.scheduledAt,
        },
      }),
      this.prisma.order.updateMany({
        // An order shipped by hand while the carrier was answering must not go back.
        where: { id: { in: ids }, status: OrderStatus.READY_FOR_SHIPMENT },
        data: { status: OrderStatus.PICKUP_REQUESTED },
      }),
    ]);
    return null;
  }

  private pickupIneligibility(order: FulfillableOrder): string | null {
    if (order.status !== OrderStatus.READY_FOR_SHIPMENT) return 'ORDER_NOT_READY';
    if (!order.shipment?.trackingNumber) return 'ORDER_HAS_NO_AWB';
    // Only a label made through a carrier's API has an account to ask.
    if (!order.shipment.courierAccountId) return 'CARRIER_NOT_AUTOMATIC';
    return null;
  }

  // ── Label printing ────────────────────────────────────────────────────────

  /**
   * Merges the stored labels into one document, in the order the merchant sees
   * them, so a packing batch is a single print job rather than N downloads.
   *
   * Reads the bytes captured at AWB generation rather than re-fetching from the
   * carrier: printing stays fast, works offline, and survives the carrier
   * expiring its label links.
   */
  async printLabels(orderIds: string[], storeIds: string[]): Promise<PrintLabelsResult> {
    const orders = await this.load(orderIds, storeIds);
    const skipped = this.missing(orderIds, orders);

    const labelLinks: PrintLabelsResult['labelLinks'] = [];

    const printable = orders.filter((order) => {
      if (!order.shipment) {
        skipped.push({ orderId: order.id, reference: order.reference, reason: 'ORDER_HAS_NO_AWB' });
        return false;
      }
      if (!order.shipment.labelPdf && order.shipment.labelPdfUrl) {
        labelLinks.push({ orderId: order.id, reference: order.reference, url: order.shipment.labelPdfUrl });
        return false;
      }
      if (!order.shipment.labelPdf) {
        const reason = labelUrlFor(order.shipment.courier) ? 'LABEL_ON_CARRIER_SITE' : 'LABEL_NOT_STORED';
        skipped.push({ orderId: order.id, reference: order.reference, reason });
        return false;
      }
      return true;
    });

    if (printable.length === 0)
      return { succeeded: labelLinks.length, skipped, pdfBase64: null, labelLinks };

    const merged = await PDFDocument.create();
    let succeeded = labelLinks.length;

    for (const order of printable) {
      try {
        const source = await PDFDocument.load(Uint8Array.from(order.shipment!.labelPdf!));
        const pages = await merged.copyPages(source, source.getPageIndices());
        for (const page of pages) merged.addPage(page);
        succeeded += 1;
      } catch (err) {
        // One corrupt label must not cost the merchant the rest of the batch.
        this.logger.warn(
          `Label for ${order.reference} could not be merged: ${err instanceof Error ? err.message : 'unknown'}`,
        );
        skipped.push({
          orderId: order.id,
          reference: order.reference,
          reason: 'LABEL_UNREADABLE',
        });
      }
    }

    if (merged.getPageCount() === 0) return { succeeded, skipped, pdfBase64: null, labelLinks };

    return {
      succeeded,
      skipped,
      pdfBase64: Buffer.from(await merged.save()).toString('base64'),
      labelLinks,
    };
  }

  // ── Status sync (carriers without webhooks) ───────────────────────────────

  /** Some carriers send no webhooks, so their parcels are polled. */
  @Cron(CronExpression.EVERY_30_MINUTES)
  async pollStatuses(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      const result = await this.syncStatuses();
      if (result.checked > 0) this.logger.log(`Status poll: ${JSON.stringify(result)}`);
    } finally {
      this.polling = false;
    }
  }

  /**
   * Reads the state of every open parcel of the polled carriers — of the given stores, or
   * all — and applies the ones that mean something to us through the same `applyEvent` a
   * webhook uses. One parcel failing does not stop the rest, and carriers are read side
   * by side so a rate-limited one does not hold up the others.
   *
   * shortcut: a rate-limited carrier is read one parcel at a time for all merchants, about
   * 1600 per half hour; read merchants side by side when it has more open parcels than that.
   */
  async syncStatuses(storeIds?: string[]): Promise<SyncStatusesResult> {
    const results = await Promise.all(
      this.registry
        .polledCouriers()
        .map(({ courier, rateLimited }) =>
          this.syncCourier(courier, storeIds, storeIds && rateLimited ? Date.now() + SYNC_BUDGET_MS : Infinity),
        ),
    );
    return results.reduce((sum, r) => ({
      checked: sum.checked + r.checked,
      updated: sum.updated + r.updated,
      failed: sum.failed + r.failed,
    }));
  }

  private async syncCourier(courier: Courier, storeIds: string[] | undefined, deadline: number): Promise<SyncStatusesResult> {
    const shipments = await this.prisma.shipment.findMany({
      where: {
        status: { in: [ShipmentStatus.PENDING, ShipmentStatus.IN_TRANSIT] },
        trackingNumber: { not: null },
        courierAccount: { courier },
        order: { deletedAt: null, status: { not: OrderStatus.CANCELLED }, ...(storeIds && { tenantId: { in: storeIds } }) },
      },
      include: { courierAccount: { include: WITH_PICKUP }, order: { select: { tenantId: true } } },
      orderBy: { awbGeneratedAt: 'asc' },
    });

    const result: SyncStatusesResult = { checked: 0, updated: 0, failed: 0 };
    const credentials = new Map<string, CarrierCredentials>();

    for (const shipment of shipments) {
      if (Date.now() > deadline) break;
      const account = shipment.courierAccount!;
      try {
        let creds = credentials.get(account.id);
        if (!creds) {
          creds = this.registry.credentialsFor(account);
          credentials.set(account.id, creds);
        }

        const state = await this.registry.fetchState(shipment.trackingNumber!, creds);
        result.checked += 1;

        if (state.deleted) {
          if (await this.detachDeletedParcel(shipment, courier, state.etat)) result.updated += 1;
          continue;
        }

        // Follows the carrier both ways, so an order marked requested whose manifest
        // was never validated goes back to ready. No stock moves here.
        if (state.pickupStatus) {
          const moved = await this.prisma.order.updateMany({
            where: {
              id: shipment.orderId,
              status: { in: [OrderStatus.READY_FOR_SHIPMENT, OrderStatus.PICKUP_REQUESTED], not: state.pickupStatus },
              // The label may have been replaced while the carrier was answering.
              shipment: { id: shipment.id, status: ShipmentStatus.PENDING },
            },
            data: { status: state.pickupStatus },
          });
          result.updated += moved.count;
          continue;
        }

        // A parcel already in transit keeps reporting "En cours": not a change,
        // and recording it every half hour would bury the real history.
        if (!state.event || (state.event === 'IN_TRANSIT' && shipment.status !== ShipmentStatus.PENDING))
          continue;

        const changed = await this.prisma.$transaction((tx) =>
          this.stateMachine.applyEvent(
            {
              shipmentId: shipment.id,
              orderId: shipment.orderId,
              tenantId: shipment.order.tenantId,
              event: state.event!,
              courier,
              payload: { source: pollSource(courier), etat: state.etat, motif: state.motif },
            },
            tx,
          ),
        );
        if (changed) result.updated += 1;
      } catch (err) {
        result.failed += 1;
        this.logger.warn(
          `Could not sync ${courier} parcel ${shipment.trackingNumber}: ${err instanceof Error ? err.message : 'unknown'}`,
        );
      }
    }

    return result;
  }

  /**
   * A parcel deleted in the carrier's dashboard before pickup leaves the order
   * with a dead barcode. The label is dropped and the order goes back to
   * pending, so the merchant can generate a new one or cancel. Stock is not
   * touched: it stays reserved by the order, as it was before the label.
   *
   * Only before pickup — a parcel the carrier already holds being "deleted" is
   * not something to resolve automatically, so it is left as it is and logged.
   */
  private async detachDeletedParcel(
    shipment: { id: string; orderId: string; status: ShipmentStatus; trackingNumber: string | null; order: { tenantId: string } },
    courier: Courier,
    etat: string,
  ): Promise<boolean> {
    if (shipment.status !== ShipmentStatus.PENDING) {
      this.logger.warn(`${courier} reports parcel ${shipment.trackingNumber} deleted after pickup; left unchanged`);
      return false;
    }

    return this.prisma.$transaction(async (tx) => {
      // Re-checked inside the transaction: a webhook or a button may have moved it meanwhile.
      const removed = await tx.shipment.deleteMany({
        where: { id: shipment.id, status: ShipmentStatus.PENDING },
      });
      if (removed.count === 0) return false;

      await tx.order.updateMany({
        where: {
          id: shipment.orderId,
          status: { in: [OrderStatus.READY_FOR_SHIPMENT, OrderStatus.PICKUP_REQUESTED] },
        },
        data: { status: OrderStatus.PENDING_FULFILLMENT },
      });
      // The shipment row is gone, so the barcode lives on in the audit trail.
      await tx.webhookEvent.create({
        data: {
          courier,
          eventType: 'PARCEL_DELETED',
          tenantId: shipment.order.tenantId,
          payload: {
            source: pollSource(courier),
            etat,
            trackingNumber: shipment.trackingNumber,
            orderId: shipment.orderId,
            action: 'label removed, order back to pending',
          },
        },
      });
      return true;
    });
  }

  // ── Tracking ──────────────────────────────────────────────────────────────

  // shortcut: orders carry their own `trackingUrl` now; delete this and its route once the web app that calls it is replaced.
  /** Public tracking page for one order's parcel, or null if unavailable. */
  async trackingUrl(orderId: string, storeIds: string[]): Promise<{ url: string | null }> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId: { in: storeIds }, deletedAt: null },
      include: {
        shipment: {
          select: {
            trackingNumber: true,
            courier: true,
            courierAccount: { select: { courier: true, name: true, trackingUrlTemplate: true } },
          },
        },
      },
    });

    if (!order)
      throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found' });

    return { url: order.shipment && trackingUrlFor(order.shipment) };
  }

  /**
   * Pulls the stable `code` out of a Nest exception body so a per-order skip
   * reason stays translatable, falling back when the error is something else.
   */
  private codeOf(err: unknown, fallback: string): string {
    if (err instanceof Error && 'getResponse' in err && typeof err.getResponse === 'function') {
      const body = (err as { getResponse: () => unknown }).getResponse();
      if (typeof body === 'object' && body !== null && 'code' in body) {
        return String((body as { code: unknown }).code);
      }
    }
    return fallback;
  }
}
