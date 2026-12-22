import { OrderStatus, ShipmentStatus } from '@mnadhem/database';
import type { PrismaService } from '../prisma/prisma.service';

export const LOW_STOCK_THRESHOLD = 5;

/** Returns a Date at 00:00:00 local time for the given date. */
export function startOfDay(d: Date): Date {
  const copy = new Date(d);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

export interface TenantMetrics {
  ordersToday: number;
  ordersYesterday: number;
  ordersTrendPct: number;
  /// COD value of orders still with a courier. The customer has not paid anyone
  /// yet, so this is goods at delivery risk.
  cashInTransit: number;
  /// Cash the courier already collected on delivery but has not remitted to the
  /// merchant. Money the merchant has earned but cannot spend.
  awaitingRemittance: number;
  inTransitCount: number;
  lowStockCount: number;
  ordersToPack: number;
}

/**
 * Point-in-time KPIs shared by the live dashboard summary and the daily snapshot
 * job. Both used to compute these independently, which is how `floatingCapital`
 * ended up meaning two slightly different things; keeping one implementation
 * stops them drifting again.
 */
export async function computeTenantMetrics(
  prisma: PrismaService,
  storeIds: string[],
): Promise<TenantMetrics> {
  const tenantId = { in: storeIds };
  const today = startOfDay(new Date());
  const yesterday = startOfDay(new Date(Date.now() - 86_400_000));

  // Counted and summed in the database: the order history only grows, so
  // loading it to count in JS got slower every day.
  const [byStatus, ordersToday, ordersYesterday, lowStockCount, unremitted] = await Promise.all([
    prisma.order.groupBy({
      by: ['status'],
      where: {
        tenantId,
        deletedAt: null,
        status: { in: [OrderStatus.PROCESSING, OrderStatus.PENDING_FULFILLMENT] },
      },
      _count: { _all: true },
      _sum: { codAmount: true },
    }),
    prisma.order.count({ where: { tenantId, deletedAt: null, createdAt: { gte: today } } }),
    prisma.order.count({
      where: { tenantId, deletedAt: null, createdAt: { gte: yesterday, lt: today } },
    }),
    prisma.variant.count({
      where: {
        deletedAt: null,
        stockAvailable: { lte: LOW_STOCK_THRESHOLD },
        product: { tenantId, deletedAt: null },
      },
    }),
    prisma.shipment.aggregate({
      _sum: { collectedCash: true },
      where: {
        status: ShipmentStatus.DELIVERED,
        remittedAt: null,
        tenantId,
        order: { deletedAt: null },
      },
    }),
  ]);

  const ordersTrendPct =
    ordersYesterday === 0
      ? ordersToday > 0
        ? 100
        : 0
      : Math.round(((ordersToday - ordersYesterday) / ordersYesterday) * 100);

  const inTransit = byStatus.find((g) => g.status === OrderStatus.PROCESSING);
  const toPack = byStatus.find((g) => g.status === OrderStatus.PENDING_FULFILLMENT);

  return {
    ordersToday,
    ordersYesterday,
    ordersTrendPct,
    cashInTransit: Number(inTransit?._sum.codAmount ?? 0),
    awaitingRemittance: Number(unremitted._sum.collectedCash ?? 0),
    inTransitCount: inTransit?._count._all ?? 0,
    ordersToPack: toPack?._count._all ?? 0,
    lowStockCount,
  };
}
