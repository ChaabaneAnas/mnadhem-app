import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OrderStatus, ShipmentStatus } from '@mnadhem/database';
import { LOW_STOCK_THRESHOLD, computeTenantMetrics, startOfDay } from './stats-metrics';

/** Formats a Date as a YYYY-MM-DD key in local time. */
function dayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

@Injectable()
export class StatsService {
  constructor(private readonly prisma: PrismaService) {}

  /** The three numbers the navigation shows: orders to prepare, low-stock variants, delivered parcels the carrier owes. */
  async navCounts(storeIds: string[]) {
    const tenantId = { in: storeIds };
    const [toDo, lowStock, unpaid] = await Promise.all([
      this.prisma.order.count({ where: { tenantId, deletedAt: null, status: OrderStatus.PENDING_FULFILLMENT } }),
      this.prisma.variant.count({
        where: { deletedAt: null, stockAvailable: { lte: LOW_STOCK_THRESHOLD }, product: { tenantId, deletedAt: null } },
      }),
      this.prisma.shipment.count({
        where: { status: ShipmentStatus.DELIVERED, remittedAt: null, tenantId, order: { deletedAt: null } },
      }),
    ]);
    return { toDo, lowStock, unpaid };
  }

  /** Current operational KPIs plus the day-over-day order trend. */
  summary(storeIds: string[]) {
    return computeTenantMetrics(this.prisma, storeIds);
  }

  /**
   * Daily order volume + COD value for the last `days` days, derived live
   * from Order.createdAt. Zero-days are filled so the series is continuous.
   */
  async timeseries(storeIds: string[], days: number) {
    const span = Math.min(Math.max(days, 1), 90);
    const since = startOfDay(new Date(Date.now() - (span - 1) * 86_400_000));

    const orders = await this.prisma.order.findMany({
      where: { tenantId: { in: storeIds }, deletedAt: null, createdAt: { gte: since } },
      select: { codAmount: true, createdAt: true },
    });

    const buckets = new Map<string, { orders: number; cod: number }>();
    for (let i = 0; i < span; i++) {
      const d = startOfDay(new Date(since.getTime() + i * 86_400_000));
      buckets.set(dayKey(d), { orders: 0, cod: 0 });
    }

    for (const o of orders) {
      const key = dayKey(startOfDay(o.createdAt));
      const bucket = buckets.get(key);
      if (bucket) {
        bucket.orders += 1;
        bucket.cod += Number(o.codAmount);
      }
    }

    return Array.from(buckets.entries()).map(([date, v]) => ({
      date,
      orders: v.orders,
      cod: v.cod,
    }));
  }

  /**
   * Historical snapshot metrics (cash in transit, awaiting remittance, low-stock
   * count) over the last `days` days. Sourced from MetricSnapshot — empty until
   * the daily snapshot job has recorded rows. Several stores' rows for one day
   * are summed.
   */
  async snapshots(storeIds: string[], days: number) {
    const span = Math.min(Math.max(days, 1), 90);
    const since = startOfDay(new Date(Date.now() - (span - 1) * 86_400_000));

    const rows = await this.prisma.metricSnapshot.findMany({
      where: { tenantId: { in: storeIds }, date: { gte: since } },
      orderBy: { date: 'asc' },
      select: {
        date: true,
        cashInTransit: true,
        awaitingRemittance: true,
        lowStockCount: true,
        ordersToPack: true,
      },
    });

    const byDay = new Map<string, { date: string; cashInTransit: number; awaitingRemittance: number; lowStockCount: number; ordersToPack: number }>();
    for (const r of rows) {
      const date = dayKey(r.date);
      const day = byDay.get(date) ?? { date, cashInTransit: 0, awaitingRemittance: 0, lowStockCount: 0, ordersToPack: 0 };
      day.cashInTransit += Number(r.cashInTransit);
      day.awaitingRemittance += Number(r.awaitingRemittance);
      day.lowStockCount += r.lowStockCount;
      day.ordersToPack += r.ordersToPack;
      byDay.set(date, day);
    }
    return [...byDay.values()];
  }
}
