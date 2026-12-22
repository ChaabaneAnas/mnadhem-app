import { Injectable, NotFoundException } from '@nestjs/common';
import { monthStart, PaymentStatus, StaffRole, subscriptionState, type LivePriceList, type Plan, type Prisma, type SubscriptionState } from '@mnadhem/database';
import { PrismaService } from '../prisma/prisma.service';
import { audit } from './audit';
import { PAYMENT_SELECT } from './billing.service';
import { PricingService } from './pricing.service';
import type {
  ChangePlanDto,
  CustomPriceDto,
  ExtendDaysDto,
  ListAuditQueryDto,
  ListSubscriptionsQueryDto,
  SubscriptionView,
} from './billing.dto';

const DAY = 86_400_000;
const PAGE = 50;

/** Where a customer stands: TRIAL until a first payment, then by date. */
export type Lifecycle = 'TRIAL' | SubscriptionState;
const lifecycleOf = (state: SubscriptionState, hasPaid: boolean): Lifecycle =>
  !hasPaid && state !== 'READ_ONLY' ? 'TRIAL' : state;

export interface SubscriptionRow {
  id: string;
  name: string;
  slug: string;
  kind: string;
  plan: Plan;
  planName: string;
  paidUntil: Date;
  createdAt: Date;
  phone: string | null;
  stores: number;
  lifecycle: Lifecycle;
  pendingPayment: boolean;
  ordersThisMonth: number;
  ordersAllowed: number | null;
  lifetimeMillimes: number;
  lastMethod: string | null;
  customMonthlyMillimes: number | null;
  /** The latest confirmed payment spread over its months: this customer's share of monthly revenue. */
  monthlyMillimes: number;
}

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
  ) {}

  /**
   * Every workspace with its billing figures, worked out in memory.
   * shortcut: loads all workspaces per call; fine to a few thousand, move the filters into SQL past ~20k.
   */
  private async rows(list: LivePriceList): Promise<SubscriptionRow[]> {
    const now = new Date();
    const [workspaces, stores, paid, latest, pending, orders] = await Promise.all([
      this.prisma.workspace.findMany({
        select: { id: true, name: true, slug: true, kind: true, plan: true, paidUntil: true, createdAt: true, pickupPhone: true, customMonthlyMillimes: true },
      }),
      this.prisma.tenant.findMany({ select: { id: true, workspaceId: true } }),
      this.prisma.subscriptionPayment.groupBy({
        by: ['workspaceId'],
        where: { status: PaymentStatus.CONFIRMED },
        _sum: { amountMillimes: true },
      }),
      this.prisma.subscriptionPayment.findMany({
        where: { status: PaymentStatus.CONFIRMED },
        orderBy: [{ workspaceId: 'asc' }, { confirmedAt: 'desc' }],
        distinct: ['workspaceId'],
        select: { workspaceId: true, method: true, amountMillimes: true, months: true },
      }),
      this.prisma.subscriptionPayment.findMany({ where: { status: PaymentStatus.PENDING }, select: { workspaceId: true } }),
      this.prisma.order.groupBy({
        by: ['tenantId'],
        where: { deletedAt: null, createdAt: { gte: monthStart(now) } },
        _count: { _all: true },
      }),
    ]);

    const storeWs = new Map(stores.map((s) => [s.id, s.workspaceId]));
    const storeCount = new Map<string, number>();
    for (const s of stores) storeCount.set(s.workspaceId, (storeCount.get(s.workspaceId) ?? 0) + 1);
    const orderCount = new Map<string, number>();
    for (const o of orders) {
      const ws = storeWs.get(o.tenantId);
      if (ws) orderCount.set(ws, (orderCount.get(ws) ?? 0) + o._count._all);
    }
    const paidBy = new Map(paid.map((p) => [p.workspaceId, p._sum.amountMillimes ?? 0]));
    const latestBy = new Map(latest.map((p) => [p.workspaceId, p]));
    const pendingSet = new Set(pending.map((p) => p.workspaceId));
    const plan = (p: Plan) => list.plans.find((x) => x.plan === p);

    return workspaces.map((w) => {
      const last = latestBy.get(w.id);
      return {
        id: w.id,
        name: w.name,
        slug: w.slug,
        kind: w.kind,
        plan: w.plan,
        planName: plan(w.plan)?.name ?? w.plan,
        paidUntil: w.paidUntil,
        createdAt: w.createdAt,
        phone: w.pickupPhone,
        stores: storeCount.get(w.id) ?? 0,
        lifecycle: lifecycleOf(subscriptionState(w.paidUntil, list, now), Boolean(last)),
        pendingPayment: pendingSet.has(w.id),
        ordersThisMonth: orderCount.get(w.id) ?? 0,
        ordersAllowed: plan(w.plan)?.orders ?? null,
        lifetimeMillimes: paidBy.get(w.id) ?? 0,
        lastMethod: last?.method ?? null,
        customMonthlyMillimes: w.customMonthlyMillimes,
        monthlyMillimes: last && w.paidUntil > now ? Math.round(last.amountMillimes / last.months) : 0,
      };
    });
  }

  async overview() {
    const list = await this.pricing.live();
    const now = new Date();
    const from = monthStart(now);
    const [rows, collected, byMethod, actions] = await Promise.all([
      this.rows(list),
      this.prisma.subscriptionPayment.aggregate({
        where: { status: PaymentStatus.CONFIRMED, confirmedAt: { gte: from } },
        _sum: { amountMillimes: true },
        _count: { _all: true },
      }),
      this.prisma.subscriptionPayment.groupBy({
        by: ['method'],
        where: { status: PaymentStatus.CONFIRMED, confirmedAt: { gte: from } },
        _sum: { amountMillimes: true },
      }),
      this.prisma.adminAction.findMany({ orderBy: { createdAt: 'desc' }, take: 8, include: { workspace: { select: { name: true } } } }),
    ]);
    const count = (l: Lifecycle) => rows.filter((r) => r.lifecycle === l).length;
    // Conversion counts only workspaces whose trial is over, so new ones don't drag it down.
    const pastTrial = rows.filter((r) => r.createdAt.getTime() < now.getTime() - list.trialDays * DAY);
    const converted = pastTrial.filter((r) => r.lifetimeMillimes > 0).length;

    return {
      collectedMillimes: collected._sum.amountMillimes ?? 0,
      collectedCount: collected._count._all,
      monthlyMillimes: rows.reduce((s, r) => s + r.monthlyMillimes, 0),
      paying: rows.filter((r) => r.lifetimeMillimes > 0 && r.lifecycle !== 'READ_ONLY').length,
      trial: count('TRIAL'),
      ending: count('ENDING') + count('GRACE'),
      readOnly: count('READ_ONLY'),
      trialConversion: pastTrial.length ? converted / pastTrial.length : null,
      byMethod: byMethod.map((m) => ({ method: m.method, amountMillimes: m._sum.amountMillimes ?? 0 })),
      endingSoon: rows
        .filter((r) => r.lifecycle === 'ENDING' || r.lifecycle === 'GRACE' || (r.lifecycle === 'TRIAL' && r.paidUntil.getTime() - now.getTime() < list.warnDays * DAY))
        .sort((a, b) => a.paidUntil.getTime() - b.paidUntil.getTime())
        .slice(0, 8),
      recentActions: actions,
    };
  }

  async subscriptions(query: ListSubscriptionsQueryDto) {
    const list = await this.pricing.live();
    const q = query.q?.toLowerCase();
    const digits = q?.replace(/\D/g, '') ?? '';
    const inView: Record<SubscriptionView, (r: SubscriptionRow) => boolean> = {
      all: () => true,
      paying: (r) => r.lifetimeMillimes > 0 && r.lifecycle !== 'READ_ONLY',
      trial: (r) => r.lifecycle === 'TRIAL',
      ending: (r) => r.lifecycle === 'ENDING',
      grace: (r) => r.lifecycle === 'GRACE',
      readonly: (r) => r.lifecycle === 'READ_ONLY',
      overlimit: (r) => r.ordersAllowed !== null && r.ordersThisMonth > r.ordersAllowed,
    };
    const rows = await this.rows(list);
    const counts = Object.fromEntries(Object.entries(inView).map(([v, f]) => [v, rows.filter(f).length]));
    const matching = rows
      .filter(inView[query.view ?? 'all'])
      .filter((r) => !query.plan || r.plan === query.plan)
      .filter((r) => !query.kind || r.kind === query.kind)
      .filter(
        (r) =>
          !q ||
          r.name.toLowerCase().includes(q) ||
          r.slug.includes(q) ||
          (digits.length >= 3 && (r.phone ?? '').replace(/\D/g, '').includes(digits)),
      )
      .sort((a, b) => a.paidUntil.getTime() - b.paidUntil.getTime());
    const page = query.page ?? 1;
    return {
      counts,
      total: matching.length,
      page,
      pageSize: PAGE,
      rows: query.all ? matching : matching.slice((page - 1) * PAGE, page * PAGE),
    };
  }

  async workspace(id: string) {
    const list = await this.pricing.live();
    const ws = await this.prisma.workspace.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        slug: true,
        kind: true,
        plan: true,
        paidUntil: true,
        createdAt: true,
        pickupPhone: true,
        pickupEmail: true,
        customMonthlyMillimes: true,
        adminNote: true,
        stores: { select: { id: true, name: true, slug: true, archivedAt: true } },
        staff: { where: { role: StaffRole.OWNER }, select: { user: { select: { name: true, email: true } } } },
        payments: { orderBy: { createdAt: 'desc' }, select: PAYMENT_SELECT },
        adminActions: { orderBy: { createdAt: 'desc' }, take: 50 },
      },
    });
    if (!ws) throw new NotFoundException({ code: 'WORKSPACE_NOT_FOUND', message: 'Workspace not found' });
    const ordersThisMonth = await this.prisma.order.count({
      where: { tenant: { workspaceId: id }, deletedAt: null, createdAt: { gte: monthStart() } },
    });
    const paid = ws.payments.filter((p) => p.status === PaymentStatus.CONFIRMED);
    return {
      ...ws,
      owners: ws.staff.map((s) => s.user),
      staff: undefined,
      planName: list.plans.find((p) => p.plan === ws.plan)?.name ?? ws.plan,
      lifecycle: lifecycleOf(subscriptionState(ws.paidUntil, list), paid.length > 0),
      ordersThisMonth,
      ordersAllowed: list.plans.find((p) => p.plan === ws.plan)?.orders ?? null,
      lifetimeMillimes: paid.reduce((s, p) => s + p.amountMillimes, 0),
    };
  }

  /**
   * Free days: a goodwill gesture, a late transfer, a longer trial. Counted from
   * today if it has run out. Negative days take back time given by mistake.
   */
  extendDays(id: string, dto: ExtendDaysDto, actorId: string) {
    return this.change(id, async (tx, before) => {
      await tx.$executeRaw`
        UPDATE "Workspace"
        SET "paidUntil" = CASE WHEN ${dto.days}::int < 0 THEN "paidUntil" ELSE GREATEST("paidUntil", timezone('UTC', now())) END
              + make_interval(days => ${dto.days}::int),
            "updatedAt" = timezone('UTC', now())
        WHERE "id" = ${id}`;
      const after = await tx.workspace.findUniqueOrThrow({ where: { id }, select: { paidUntil: true } });
      await audit(tx, {
        actorId,
        action: 'DAYS_EXTENDED',
        workspaceId: id,
        reason: dto.reason,
        detail: { days: dto.days, from: before.paidUntil, to: after.paidUntil },
      });
    });
  }

  /** Moves the plan without a payment; paid time stays as it is, an agreed price ends with the old plan. */
  changePlan(id: string, dto: ChangePlanDto, actorId: string) {
    return this.change(id, async (tx, before) => {
      await tx.workspace.update({ where: { id }, data: { plan: dto.plan, ...(dto.plan !== before.plan && { customMonthlyMillimes: null }) } });
      await audit(tx, { actorId, action: 'PLAN_CHANGED', workspaceId: id, reason: dto.reason, detail: { from: before.plan, to: dto.plan } });
    });
  }

  /** A per-month price agreed with this customer for the plan it is on, used for its next payments. */
  setCustomPrice(id: string, dto: CustomPriceDto, actorId: string) {
    return this.change(id, async (tx, before) => {
      await tx.workspace.update({ where: { id }, data: { customMonthlyMillimes: dto.monthlyMillimes } });
      await audit(tx, {
        actorId,
        action: 'CUSTOM_PRICE_SET',
        workspaceId: id,
        reason: dto.reason,
        detail: { from: before.customMonthlyMillimes, to: dto.monthlyMillimes },
      });
    });
  }

  saveNote(id: string, note: string, actorId: string) {
    return this.change(id, async (tx) => {
      await tx.workspace.update({ where: { id }, data: { adminNote: note.trim() || null } });
      await audit(tx, { actorId, action: 'NOTE_SAVED', workspaceId: id });
    });
  }

  pendingCount() {
    return this.prisma.subscriptionPayment.count({ where: { status: 'PENDING' } });
  }

  async auditLog(query: ListAuditQueryDto) {
    const rows = await this.prisma.adminAction.findMany({
      where: {
        workspaceId: query.workspaceId,
        action: query.action,
        createdAt: query.before ? { lt: new Date(query.before) } : undefined,
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { workspace: { select: { id: true, name: true } } },
    });
    const actors = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.actorId))] } },
      select: { id: true, name: true, email: true },
    });
    return rows.map((r) => ({ ...r, actor: actors.find((a) => a.id === r.actorId) ?? null }));
  }

  /** Runs one admin change and its audit entry together, then returns the fresh workspace view. */
  private async change(
    id: string,
    apply: (
      tx: Prisma.TransactionClient,
      before: { paidUntil: Date; plan: Plan; customMonthlyMillimes: number | null },
    ) => Promise<void>,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.workspace.findUnique({
        where: { id },
        select: { paidUntil: true, plan: true, customMonthlyMillimes: true },
      });
      if (!before) throw new NotFoundException({ code: 'WORKSPACE_NOT_FOUND', message: 'Workspace not found' });
      await apply(tx, before);
    });
    return this.workspace(id);
  }
}
