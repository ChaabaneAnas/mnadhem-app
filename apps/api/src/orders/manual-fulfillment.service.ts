import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { OrderStatus, Prisma, type CourierAccount } from '@mnadhem/database';
import { PrismaService } from '../prisma/prisma.service';
import {
  InventoryStateMachineService,
  type LockedOrder,
} from '../webhooks/inventory-state-machine.service';
import { labelInProgress } from './label-claim';
import type { SetOrderStatusDto, ShipOrdersDto } from './dto/manual-fulfillment.dto';
import type { FulfillmentResult } from './order-fulfillment.service';

type Tx = Prisma.TransactionClient;

const SHIPPABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  OrderStatus.PENDING_FULFILLMENT,
  OrderStatus.READY_FOR_SHIPMENT,
  OrderStatus.PICKUP_REQUESTED,
]);

/**
 * Moves orders by hand. This is the whole flow for a carrier without an API, and
 * the fallback for one whose API is down.
 *
 * Stock and status changes go through `applyEvent`, exactly as a webhook's do.
 */
@Injectable()
export class ManualFulfillmentService {
  private readonly logger = new Logger(ManualFulfillmentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stateMachine: InventoryStateMachineService,
  ) {}

  async ship(
    dto: ShipOrdersDto,
    storeIds: string[],
    workspaceId: string,
    userId: string,
  ): Promise<FulfillmentResult> {
    // Checked once, up front: a carrier that cannot be used fails the whole action
    // rather than reporting every order as individually skipped.
    const carrier = dto.courierAccountId
      ? await this.usableCarrier(dto.courierAccountId, workspaceId)
      : null;
    const numbers = new Map(dto.orders.map((o) => [o.orderId, o.trackingNumber?.trim() || null]));

    return this.forEachOrder([...numbers.keys()], storeIds, async (order, tx) => {
      if (labelInProgress(order)) return 'LABEL_IN_PROGRESS';
      if (!SHIPPABLE_STATUSES.has(order.status)) return 'ORDER_NOT_SHIPPABLE';

      let { shipment } = order;
      if (!shipment) {
        if (!carrier) return 'CARRIER_REQUIRED';
        shipment = await tx.shipment.create({
          data: {
            orderId: order.id,
            tenantId: order.tenantId,
            trackingNumber: numbers.get(order.id),
            courier: carrier.courier,
            courierAccountId: carrier.id,
          },
        });
      }

      const changed = await this.stateMachine.applyEvent(
        {
          shipmentId: shipment.id,
          orderId: order.id,
          tenantId: order.tenantId,
          event: 'IN_TRANSIT',
          courier: shipment.courier,
          payload: { source: 'manual', userId },
        },
        tx,
      );
      return changed ? null : 'ORDER_NOT_SHIPPABLE';
    });
  }

  async setStatus(
    dto: SetOrderStatusDto,
    storeIds: string[],
    userId: string,
  ): Promise<FulfillmentResult> {
    return this.forEachOrder([...new Set(dto.orderIds)], storeIds, async (order, tx) => {
      if (order.status !== OrderStatus.PROCESSING || !order.shipment) return 'ORDER_NOT_IN_TRANSIT';

      const changed = await this.stateMachine.applyEvent(
        {
          shipmentId: order.shipment.id,
          orderId: order.id,
          tenantId: order.tenantId,
          event: dto.event,
          courier: order.shipment.courier,
          payload: { source: 'manual', userId },
        },
        tx,
      );
      return changed ? null : 'ORDER_NOT_IN_TRANSIT';
    });
  }

  /** The workspace's carriers serve all its stores. */
  private async usableCarrier(id: string, workspaceId: string): Promise<CourierAccount> {
    const carrier = await this.prisma.courierAccount.findFirst({ where: { id, workspaceId } });
    if (!carrier)
      throw new BadRequestException({ code: 'CARRIER_NOT_FOUND', message: 'Carrier not found' });
    if (!carrier.enabled)
      throw new BadRequestException({
        code: 'COURIER_DISABLED',
        message: 'This carrier is turned off. Enable it in Settings first.',
      });
    return carrier;
  }

  /**
   * Runs `work` on each order in its own transaction, so one failure leaves the
   * others done. `work` returns why it skipped the order, or null on success.
   */
  private async forEachOrder(
    orderIds: string[],
    storeIds: string[],
    work: (order: LockedOrder, tx: Tx) => Promise<string | null>,
  ): Promise<FulfillmentResult> {
    const result: FulfillmentResult = { succeeded: 0, skipped: [] };

    for (const orderId of orderIds) {
      let reference = '—';
      let reason: string | null;
      try {
        reason = await this.prisma.$transaction(async (tx) => {
          const order = await this.stateMachine.lockOrder(orderId, storeIds, tx);
          if (!order) return 'ORDER_NOT_FOUND';
          reference = order.reference;
          return work(order, tx);
        });
      } catch (err) {
        // The order is locked and has no shipment, so the only unique value that
        // can clash is the tracking number.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          reason = 'TRACKING_NUMBER_TAKEN';
        } else {
          this.logger.error(
            `Order ${orderId} could not be updated: ${err instanceof Error ? err.message : 'unknown'}`,
          );
          reason = 'ORDER_UPDATE_FAILED';
        }
      }

      if (reason === null) result.succeeded += 1;
      else result.skipped.push({ orderId, reference, reason });
    }

    return result;
  }
}
