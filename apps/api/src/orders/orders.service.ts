import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus, Prisma } from '@mnadhem/database';
import { PrismaService } from '../prisma/prisma.service';
import { labelUrlFor, pickupUrlFor, trackingUrlFor } from '../couriers/carrier-catalog';
import { InventoryStateMachineService, type LockedOrder } from '../webhooks/inventory-state-machine.service';
import type { CreateOrderDto } from './dto/create-order.dto';
import type { EditOrderDto } from './dto/edit-order.dto';
import { labelInProgress } from './label-claim';
import type { ListOrdersQueryDto } from './dto/list-orders.dto';

/**
 * Statuses in which a manual order's stock is still held as reserved — it was
 * reserved at creation and is only consumed or released by a courier webhook.
 * Generating an AWB and requesting a pickup move an order between these without
 * touching inventory, so anything that unwinds an order must cover all three.
 */
/** Still being worked on; the rest are finished and only ever grow. */
const ACTIVE_STATUSES: OrderStatus[] = [
  OrderStatus.PENDING_FULFILLMENT,
  OrderStatus.READY_FOR_SHIPMENT,
  OrderStatus.PICKUP_REQUESTED,
  OrderStatus.PROCESSING,
];
const FINISHED_STATUSES: OrderStatus[] = [OrderStatus.DELIVERED, OrderStatus.RETURNED, OrderStatus.CANCELLED];
const DEFAULT_PAGE = 50;

/** One customer's orders in one store, and how they ended. */
export interface CustomerHistory {
  orders: number;
  delivered: number;
  returned: number;
}

const STOCK_RESERVED_STATUSES: ReadonlySet<OrderStatus> = new Set([
  OrderStatus.PENDING_FULFILLMENT,
  OrderStatus.READY_FOR_SHIPMENT,
  OrderStatus.PICKUP_REQUESTED,
]);

/** Cancellable while the parcel is still in the merchant's hands. */
const CANCELLABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  OrderStatus.PENDING_FULFILLMENT,
  OrderStatus.READY_FOR_SHIPMENT,
]);

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stateMachine: InventoryStateMachineService,
  ) {}

  async create(dto: CreateOrderDto, tenantId: string) {
    const existing = await this.prisma.order.findUnique({
      where: { tenantId_reference: { tenantId, reference: dto.reference } },
    });
    if (existing)
      throw new ConflictException({
        code: 'ORDER_REFERENCE_TAKEN',
        message: `Order reference "${dto.reference}" already exists`,
      });

    const variantIds = dto.items.map((i) => i.variantId);
    const variants = await this.prisma.variant.findMany({
      where: { id: { in: variantIds }, product: { tenantId } },
    });

    if (variants.length !== variantIds.length) {
      throw new BadRequestException({
        code: 'INVALID_VARIANTS',
        message: 'One or more variant IDs are invalid or do not belong to this tenant',
      });
    }

    const variantMap = new Map(variants.map((v) => [v.id, v]));
    const { items, storeId: _store, ...orderData } = dto;

    return this.prisma.order.create({
      data: {
        ...orderData,
        tenantId,
        items: {
          create: items.map((item) => ({
            variantId: item.variantId,
            quantity: item.quantity,
            unitPrice: variantMap.get(item.variantId)!.price,
          })),
        },
      },
      include: { items: { include: { variant: true } }, shipment: true },
    });
  }

  /**
   * Creates an order and immediately reserves stock in one atomic transaction.
   * This is the primary order-creation path for User B (social/manual merchants).
   */
  async createManual(dto: CreateOrderDto, tenantId: string) {
    const existing = await this.prisma.order.findUnique({
      where: { tenantId_reference: { tenantId, reference: dto.reference } },
    });
    if (existing)
      throw new ConflictException({
        code: 'ORDER_REFERENCE_TAKEN',
        message: `Order reference "${dto.reference}" already exists`,
      });

    const variantIds = dto.items.map((i) => i.variantId);
    const variants = await this.prisma.variant.findMany({
      where: { id: { in: variantIds }, product: { tenantId }, deletedAt: null },
    });

    if (variants.length !== variantIds.length) {
      throw new BadRequestException({
        code: 'INVALID_VARIANTS',
        message: 'One or more variant IDs are invalid or do not belong to this tenant',
      });
    }

    const variantMap = new Map(variants.map((v) => [v.id, v]));
    const { items, storeId: _store, ...orderData } = dto;

    return this.prisma.$transaction(async (tx) => {
      await this.stateMachine.changeReservation(
        items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
        tenantId,
        tx,
      );

      return tx.order.create({
        data: {
          ...orderData,
          tenantId,
          status: OrderStatus.PENDING_FULFILLMENT,
          items: {
            create: items.map((item) => ({
              variantId: item.variantId,
              quantity: item.quantity,
              unitPrice: variantMap.get(item.variantId)!.price,
            })),
          },
        },
        include: { items: { include: { variant: true } }, shipment: true },
      });
    });
  }

  /**
   * The active queue whole, or a page of newest-first orders after `cursor`.
   * A status outside the view, or a store outside the session, matches nothing.
   */
  async findAll(storeIds: string[], query: ListOrdersQueryDto = {}) {
    const view = query.view ?? 'all';
    const statuses =
      view === 'active' ? ACTIVE_STATUSES : view === 'finished' ? FINISHED_STATUSES : undefined;
    const stores = query.storeId ? storeIds.filter((id) => id === query.storeId) : storeIds;
    const terms = (query.q ?? '').split(/[\s-]+/).filter(Boolean);
    // Each word on its own, so "ORD-0006" finds ORD-20261214-0006.
    const termFilters: Prisma.OrderWhereInput[] = terms.map((term) => ({
      OR: [
        { reference: { contains: term, mode: 'insensitive' as const } },
        { customerName: { contains: term, mode: 'insensitive' as const } },
        { customerPhone: { contains: term } },
        { shipment: { trackingNumber: { contains: term, mode: 'insensitive' as const } } },
        // Part of a phone ("20000"), whatever spacing it was saved with. From 5
        // digits: a reference ends in 4 ("ORD-0006"), which should not match phones.
        ...(/^\d{5,}$/.test(term) ? [{ customerPhoneKey: { contains: term } }] : []),
      ],
    }));
    const phoneDigits = (query.q ?? '').replace(/[\s\-+().]/g, '');
    const isPhone = /^\d{8,}$/.test(phoneDigits);
    const where: Prisma.OrderWhereInput = {
      tenantId: { in: stores },
      deletedAt: null,
      ...(query.wilaya && { wilaya: query.wilaya }),
      status: query.status
        ? statuses && !statuses.includes(query.status)
          ? { in: [] }
          : query.status
        : statuses && { in: statuses },
      // A whole phone number in any spacing ("20000006", "+216 20 000 006") is
      // matched as one, on the digits-only key every order keeps: split into
      // words, "006" would also match every reference ending in 006x. Long
      // digit runs can also be a tracking number or a reference.
      ...(isPhone
        ? {
            OR: [
              { customerPhoneKey: { contains: phoneDigits.slice(-8) } },
              { reference: { contains: phoneDigits } },
              { shipment: { trackingNumber: { contains: phoneDigits, mode: 'insensitive' as const } } },
            ],
          }
        : terms.length > 0 && { AND: termFilters }),
    };
    // The active queue is bounded by the work in hand; search and history are not.
    const paged = view !== 'active' || terms.length > 0;

    const orders = await this.prisma.order.findMany({
      where,
      include: {
        tenant: { select: { id: true, name: true } },
        // What to say on the confirmation call and what to pack.
        items: {
          select: {
            quantity: true,
            variantId: true,
            unitPrice: true,
            variant: { select: { name: true, sku: true, product: { select: { name: true } } } },
          },
        },
        shipment: {
          select: {
            trackingNumber: true,
            status: true,
            courier: true,
            // Set only when a carrier issued a label, so null means nothing to print.
            awbGeneratedAt: true,
            courierAccount: { select: { name: true, courier: true, trackingUrlTemplate: true } },
          },
        },
      },
      // id breaks ties, so a page boundary never skips or repeats an order.
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...(paged && {
        take: query.limit ?? DEFAULT_PAGE,
        ...(query.cursor && { cursor: { id: query.cursor }, skip: 1 }),
      }),
    });
    const withHistory = await this.withCustomerHistory(orders);
    return withHistory.map((order) => ({
      ...order,
      shipment: order.shipment && {
        ...order.shipment,
        pickupUrl: pickupUrlFor(order.shipment.courier),
        labelUrl: labelUrlFor(order.shipment.courier),
        trackingUrl: trackingUrlFor(order.shipment),
      },
    }));
  }

  /**
   * Adds each order's customer history: every order with the same phone in the
   * same store, this one included. One grouped query for the whole page.
   * A store office's clients are separate businesses, so stores never mix.
   */
  private async withCustomerHistory<T extends { tenantId: string; customerPhoneKey: string }>(
    orders: T[],
  ): Promise<(T & { customer: CustomerHistory })[]> {
    const keys = [...new Set(orders.map((o) => o.customerPhoneKey).filter(Boolean))];
    const rows = keys.length
      ? await this.prisma.order.groupBy({
          by: ['tenantId', 'customerPhoneKey', 'status'],
          where: {
            tenantId: { in: [...new Set(orders.map((o) => o.tenantId))] },
            customerPhoneKey: { in: keys },
            deletedAt: null,
          },
          _count: { _all: true },
        })
      : [];
    const history = new Map<string, CustomerHistory>();
    for (const row of rows) {
      const key = `${row.tenantId}|${row.customerPhoneKey}`;
      const h = history.get(key) ?? { orders: 0, delivered: 0, returned: 0 };
      h.orders += row._count._all;
      if (row.status === OrderStatus.DELIVERED) h.delivered += row._count._all;
      if (row.status === OrderStatus.RETURNED) h.returned += row._count._all;
      history.set(key, h);
    }
    return orders.map((order) => ({
      ...order,
      // A phone with no digits matches nobody: the order stands alone.
      customer: history.get(`${order.tenantId}|${order.customerPhoneKey}`) ?? {
        orders: 1,
        delivered: 0,
        returned: 0,
      },
    }));
  }

  /** Orders per store and status: the tab counts, without loading the orders. */
  async counts(storeIds: string[]) {
    const rows = await this.prisma.order.groupBy({
      by: ['tenantId', 'status'],
      where: { tenantId: { in: storeIds }, deletedAt: null },
      _count: { _all: true },
    });
    return rows.map((r) => ({ storeId: r.tenantId, status: r.status, count: r._count._all }));
  }

  async findOne(id: string, storeIds: string[]) {
    const order = await this.prisma.order.findFirst({
      where: { id, tenantId: { in: storeIds }, deletedAt: null },
      include: {
        tenant: { select: { id: true, name: true } },
        items: { include: { variant: { include: { product: { select: { name: true } } } } } },
        shipment: {
          omit: { labelPdf: true },
          include: {
            courierAccount: { select: { name: true, courier: true, trackingUrlTemplate: true } },
            webhookEvents: { orderBy: { processedAt: 'asc' } },
          },
        },
        statusEvents: { select: { from: true, to: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!order)
      throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found' });

    const [[withHistory], otherOrders] = await Promise.all([
      this.withCustomerHistory([order]),
      order.customerPhoneKey
        ? this.prisma.order.findMany({
            where: {
              tenantId: order.tenantId,
              customerPhoneKey: order.customerPhoneKey,
              deletedAt: null,
              id: { not: order.id },
            },
            select: { id: true, reference: true, status: true, codAmount: true, createdAt: true },
            orderBy: { createdAt: 'desc' },
            take: 20,
          })
        : [],
    ]);
    return {
      ...withHistory!,
      shipment: order.shipment && { ...order.shipment, trackingUrl: trackingUrlFor(order.shipment) },
      otherOrders,
    };
  }

  /**
   * Edits an order that has no label yet: afterwards the carrier holds the old
   * details and amount. Lines already on the order keep the price they were sold
   * at, and the amount to collect only follows when the products change.
   */
  async edit(id: string, dto: EditOrderDto, storeIds: string[]) {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.stateMachine.lockOrder(id, storeIds, tx);
      if (!order)
        throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found' });
      this.refuseDuringLabel(order);
      if (order.status !== OrderStatus.PENDING_FULFILLMENT) {
        throw new BadRequestException({
          code: 'ORDER_NOT_EDITABLE',
          message: 'An order can only be edited before it has a label or is shipped.',
        });
      }
      if (order.updatedAt.getTime() !== new Date(dto.updatedAt).getTime()) {
        throw new ConflictException({
          code: 'ORDER_CHANGED',
          message: 'This order was changed since it was opened.',
        });
      }

      const { items, updatedAt: _version, ...details } = dto;
      const codAmount = await this.replaceItems(order, items, tx);
      return tx.order.update({
        where: { id },
        data: {
          ...details,
          commune: dto.commune || null,
          address: dto.address || null,
          codAmount,
          // An expired label request must not put its label on the edited order.
          labelStartedAt: null,
        },
      });
    });
  }

  private refuseDuringLabel(order: LockedOrder): void {
    if (labelInProgress(order))
      throw new ConflictException({
        code: 'LABEL_IN_PROGRESS',
        message: 'A label is being created for this order. Try again in a moment.',
      });
  }

  /** Swaps an order's lines and moves the stock they hold. Returns the amount to collect. */
  private async replaceItems(order: LockedOrder, items: EditOrderDto['items'], tx: Prisma.TransactionClient) {
    const before = new Map(order.items.map((item) => [item.variantId, item]));
    const kept = new Set(items.map((item) => item.variantId));
    if (kept.size !== items.length) {
      throw new BadRequestException({ code: 'INVALID_VARIANTS', message: 'A variant is listed twice' });
    }

    const changes = [
      ...items.map(({ variantId, quantity }) => ({
        variantId,
        quantity: quantity - (before.get(variantId)?.quantity ?? 0),
      })),
      ...order.items
        .filter((item) => !kept.has(item.variantId))
        .map(({ variantId, quantity }) => ({ variantId, quantity: -quantity })),
    ].filter((change) => change.quantity !== 0);
    if (changes.length === 0) return order.codAmount;

    await this.stateMachine.changeReservation(changes, order.tenantId, tx);

    const added = await tx.variant.findMany({
      where: { id: { in: [...kept].filter((variantId) => !before.has(variantId)) } },
      select: { id: true, price: true },
    });
    const todaysPrice = new Map(added.map((variant) => [variant.id, variant.price]));
    const lines = items.map(({ variantId, quantity }) => ({
      orderId: order.id,
      variantId,
      quantity,
      unitPrice: before.get(variantId)?.unitPrice ?? todaysPrice.get(variantId)!,
    }));
    await tx.orderItem.deleteMany({ where: { orderId: order.id } });
    await tx.orderItem.createMany({ data: lines });
    return lines.reduce((sum, line) => sum.plus(line.unitPrice.times(line.quantity)), new Prisma.Decimal(0));
  }

  /**
   * Cancels an order and releases its stock reservation atomically.
   *
   * Allowed up to the point a pickup is requested. A label having been printed
   * is not a reason to refuse — merchants void packed parcels routinely — but
   * once the courier has been asked to collect, cancelling here would leave them
   * turning up for a parcel the merchant believes is voided. That has to be
   * settled with the courier, not in this app.
   */
  async cancel(id: string, storeIds: string[]) {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.stateMachine.lockOrder(id, storeIds, tx);
      if (!order)
        throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found' });
      this.refuseDuringLabel(order);
      if (!CANCELLABLE_STATUSES.has(order.status)) {
        throw new BadRequestException({
          code: 'ORDER_NOT_CANCELLABLE',
          message:
            'Only orders that have not been collected yet can be cancelled. Once a pickup is ' +
            'requested, cancel with the courier directly.',
        });
      }

      await this.stateMachine.releaseOrderReservation(id, order.tenantId, tx);
      return tx.order.update({
        where: { id },
        data: { status: OrderStatus.CANCELLED },
      });
    });
  }

  /**
   * Soft-deletes an order. If its stock is still reserved — true for every
   * pre-transit status, not just PENDING_FULFILLMENT — the reservation is
   * released in the same transaction before archiving the record. Missing the
   * two fulfillment states here would strand the reserved units permanently.
   *
   * Refused while the parcel is with the courier: a deleted order ignores later
   * events, so its units would stay reserved for good.
   */
  async remove(id: string, storeIds: string[]) {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.stateMachine.lockOrder(id, storeIds, tx);
      if (!order)
        throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found' });
      this.refuseDuringLabel(order);
      if (order.status === OrderStatus.PROCESSING) {
        throw new BadRequestException({
          code: 'ORDER_IN_TRANSIT',
          message: 'This order is with the courier. Mark it delivered or returned first.',
        });
      }

      if (STOCK_RESERVED_STATUSES.has(order.status)) {
        await this.stateMachine.releaseOrderReservation(id, order.tenantId, tx);
      }
      return tx.order.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
    });
  }
}
