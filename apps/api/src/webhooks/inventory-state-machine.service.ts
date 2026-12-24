import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { OrderStatus, Prisma, ShipmentStatus, type Courier } from '@mnadhem/database';
import { PrismaService } from '../prisma/prisma.service';
import type { ICourierWebhookPayload, WebhookEventType } from './interfaces/courier-webhook-payload.interface';

type Tx = Prisma.TransactionClient;

// No label PDF: every webhook event locks its order, and none of them reads it.
const LOCKED_ORDER_INCLUDE = { items: true, shipment: { omit: { labelPdf: true } } } satisfies Prisma.OrderInclude;

export type LockedOrder = Prisma.OrderGetPayload<{ include: typeof LOCKED_ORDER_INCLUDE }>;

interface StockDelta {
  physical: number;
  reserved: number;
  available: number;
}

// Maps each courier event to the signed delta applied per unit of quantity.
// IN_TRANSIT  : Available → Reserved (physical unchanged)
// DELIVERED   : sale finalised — physical and reserved both shrink
// RETURNED    : reservation cancelled — reserved shrinks, available recovers
// OUT_OF_ZONE : treated identically to RETURNED
const DELTA_MAP: Partial<Record<WebhookEventType, StockDelta>> = {
  IN_TRANSIT: { physical: 0, reserved: 1, available: -1 },
  DELIVERED: { physical: -1, reserved: -1, available: 0 },
  RETURNED: { physical: 0, reserved: -1, available: 1 },
  OUT_OF_ZONE: { physical: 0, reserved: -1, available: 1 },
};

const SHIPMENT_STATUS_MAP: Partial<Record<WebhookEventType, ShipmentStatus>> = {
  IN_TRANSIT: ShipmentStatus.IN_TRANSIT,
  DELIVERED: ShipmentStatus.DELIVERED,
  RETURNED: ShipmentStatus.RETURNED,
  OUT_OF_ZONE: ShipmentStatus.OUT_OF_ZONE,
};

const ORDER_STATUS_MAP: Partial<Record<WebhookEventType, OrderStatus>> = {
  IN_TRANSIT: OrderStatus.PROCESSING,
  DELIVERED: OrderStatus.DELIVERED,
  RETURNED: OrderStatus.RETURNED,
  OUT_OF_ZONE: OrderStatus.RETURNED,
};

// Every state a manual order can sit in while its stock is already reserved and
// the courier has not yet collected the parcel. Generating an AWB and requesting
// a pickup move an order through these without touching inventory, so all three
// must suppress the IN_TRANSIT reservation below — testing only for
// PENDING_FULFILLMENT would let a parcel reserve its stock a second time the
// moment the merchant used either fulfillment action.
const PRE_TRANSIT_STATUSES: ReadonlySet<OrderStatus> = new Set([
  OrderStatus.PENDING_FULFILLMENT,
  OrderStatus.READY_FOR_SHIPMENT,
  OrderStatus.PICKUP_REQUESTED,
]);

// Shipment statuses each event may advance from. Delivered, returned and out of
// zone are final, so repeated or late webhooks match nothing and change nothing.
const ALLOWED_FROM: Partial<Record<WebhookEventType, ShipmentStatus[]>> = {
  IN_TRANSIT: [ShipmentStatus.PENDING],
  DELIVERED: [ShipmentStatus.PENDING, ShipmentStatus.IN_TRANSIT],
  RETURNED: [ShipmentStatus.PENDING, ShipmentStatus.IN_TRANSIT],
  OUT_OF_ZONE: [ShipmentStatus.PENDING, ShipmentStatus.IN_TRANSIT],
};

@Injectable()
export class InventoryStateMachineService {
  private readonly logger = new Logger(InventoryStateMachineService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Reserves stock for a manual order, or gives it back where `quantity` is
   * negative. Must be called inside an existing $transaction from OrdersService
   * so the stock mutation and the order's change are atomic.
   *
   * Moves units: stockAvailable -= quantity, stockReserved += quantity.
   * Throws BadRequestException if any item has insufficient available stock.
   */
  async changeReservation(
    items: { variantId: string; quantity: number }[],
    tenantId: string,
    tx: Tx,
  ): Promise<void> {
    // Held until the transaction ends, so two orders cannot both take the last
    // unit. Always in the same order, so they cannot block each other either.
    await tx.$queryRaw`
      SELECT "id" FROM "Variant"
      WHERE "id" = ANY(${items.map((item) => item.variantId)})
      ORDER BY "id" FOR UPDATE`;

    for (const { variantId, quantity } of items) {
      if (quantity > 0) {
        const variant = await tx.variant.findFirst({
          where: { id: variantId, product: { tenantId }, deletedAt: null },
        });
        if (!variant) {
          throw new BadRequestException({
            code: 'INVALID_VARIANTS',
            message: `Variant "${variantId}" not found in this store`,
          });
        }
        if (variant.stockAvailable < quantity) {
          throw new BadRequestException({
            code: 'NOT_ENOUGH_STOCK',
            message: `Not enough stock for "${variant.name}": ${variant.stockAvailable} ready to sell, ${quantity} more needed`,
          });
        }
      }

      await tx.variant.update({
        where: { id: variantId },
        data: {
          stockAvailable: { decrement: quantity },
          stockReserved: { increment: quantity },
        },
      });
    }
  }

  /**
   * Reverses a manual order's stock reservation. Must be called inside an
   * existing $transaction from OrdersService so the stock rollback and the
   * order status update are atomic.
   *
   * Moves units: stockAvailable++, stockReserved-- for each item.
   * Safe to call if the order has no items (no-op).
   */
  async releaseOrderReservation(orderId: string, tenantId: string, tx: Tx): Promise<void> {
    const order = await tx.order.findFirst({
      where: { id: orderId, tenantId },
      include: { items: true },
    });

    if (!order) return;

    for (const item of order.items) {
      await tx.variant.update({
        where: { id: item.variantId },
        data: {
          stockAvailable: { increment: item.quantity },
          stockReserved: { decrement: item.quantity },
        },
      });
    }
  }

  /**
   * Reads one order and holds its row until `tx` ends. Every path that changes an
   * order's status goes through here first, so a button, a webhook and a cancel
   * arriving together run one after another, each seeing the previous result.
   *
   * Null when the order is deleted or in none of `storeIds` (the caller's scope).
   */
  async lockOrder(orderId: string, storeIds: string[], tx: Tx): Promise<LockedOrder | null> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Order"
      WHERE "id" = ${orderId} AND "tenantId" = ANY(${storeIds}) AND "deletedAt" IS NULL
      FOR UPDATE`;
    if (rows.length === 0) return null;

    return tx.order.findUnique({ where: { id: orderId }, include: LOCKED_ORDER_INCLUDE });
  }

  /**
   * Entry point for carrier webhooks, which identify a parcel by its number.
   * The account is the workspace's, shared by all its stores; the store is the
   * parcel's order's.
   */
  async handle(
    payload: ICourierWebhookPayload,
    workspaceId: string,
    courierAccountId: string,
  ): Promise<void> {
    const { trackingNumber, event, courier, rawPayload } = payload;

    // Scoped to the account whose key authenticated the webhook, and to its
    // workspace's stores: two carriers may issue the same number, and one
    // workspace can never move another's stock.
    const shipment = trackingNumber
      ? await this.prisma.shipment.findFirst({
          where: { trackingNumber, courierAccountId, order: { tenant: { workspaceId } } },
          select: { id: true, orderId: true, order: { select: { tenantId: true } } },
        })
      : null;

    if (!shipment) {
      this.logger.warn(`Unmatched webhook — tracking: ${trackingNumber}, event: ${event}`);
      // An audit row needs a store; an unmatched parcel has none, so it goes to the workspace's first.
      const store = await this.prisma.tenant.findFirst({
        where: { workspaceId },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      if (store)
        await this.prisma.webhookEvent.create({
          data: { courier, eventType: event, payload: rawPayload as never, tenantId: store.id },
        });
      return;
    }
    const tenantId = shipment.order.tenantId;

    const changed = await this.prisma.$transaction((tx) =>
      this.applyEvent(
        {
          shipmentId: shipment.id,
          orderId: shipment.orderId,
          tenantId,
          event,
          courier,
          payload: rawPayload,
        },
        tx,
      ),
    );

    if (changed) this.logger.log(`Handled ${event} for ${trackingNumber} (tenant: ${tenantId})`);
    else this.logger.warn(`Ignored ${event} for ${trackingNumber}: nothing to change`);
  }

  /**
   * The single place a parcel's status changes, whoever reports it. Moves the
   * stock, advances the shipment and the order, and records the event.
   *
   * Returns false when nothing changed: the event is a repeat, arrived late, or
   * its order was cancelled or deleted. It is still recorded.
   */
  async applyEvent(
    input: {
      shipmentId: string;
      orderId: string;
      tenantId: string;
      event: WebhookEventType;
      courier: Courier;
      payload: Record<string, unknown>;
    },
    tx: Tx,
  ): Promise<boolean> {
    const { shipmentId, orderId, tenantId, event, courier, payload } = input;
    const deltaSign = DELTA_MAP[event];
    const newOrderStatus = ORDER_STATUS_MAP[event];
    const stockDeltas: unknown[] = [];

    const order = await this.lockOrder(orderId, [tenantId], tx);

    // Cancelling or deleting already gave the stock back, so a late event must not
    // move it again.
    const claimed =
      order && order.status !== OrderStatus.CANCELLED && deltaSign
        ? await tx.shipment.updateMany({
            where: { id: shipmentId, status: { in: ALLOWED_FROM[event] } },
            data: {
              status: SHIPMENT_STATUS_MAP[event],
              ...(event === 'DELIVERED' && { collectedCash: order.codAmount }),
            },
          })
        : null;
    const changed = claimed?.count === 1;

    if (changed && order && deltaSign) {
      // IN_TRANSIT on an order that has not yet been collected means stock was
      // already reserved at manual order creation time — skip the inventory
      // mutation and only advance the statuses to avoid a double-reservation.
      const stockAlreadyReserved =
        event === 'IN_TRANSIT' && PRE_TRANSIT_STATUSES.has(order.status);

      if (!stockAlreadyReserved) {
        for (const item of order.items) {
          await tx.variant.update({
            where: { id: item.variantId },
            data: {
              stockPhysical: { increment: deltaSign.physical * item.quantity },
              stockReserved: { increment: deltaSign.reserved * item.quantity },
              stockAvailable: { increment: deltaSign.available * item.quantity },
            },
          });

          stockDeltas.push({
            variantId: item.variantId,
            quantity: item.quantity,
            delta: deltaSign,
          });
        }
      }

      if (newOrderStatus) {
        await tx.order.update({ where: { id: orderId }, data: { status: newOrderStatus } });
      }
    }

    // Immutable audit record — always written, even for ignored events
    await tx.webhookEvent.create({
      data: {
        courier,
        eventType: event,
        payload: payload as never,
        tenantId,
        shipmentId,
        stockDelta: stockDeltas.length > 0 ? (stockDeltas as never) : undefined,
      },
    });

    return changed;
  }
}
