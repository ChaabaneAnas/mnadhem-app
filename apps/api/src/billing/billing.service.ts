import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  addMonths,
  monthStart,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  StaffRole,
  quoteMillimes,
  subscriptionState,
  type LivePriceList,
  type Plan,
} from '@mnadhem/database';
import { PrismaService } from '../prisma/prisma.service';
import type { RequestScope } from '../common/scope';
import type { DeclarePaymentDto, RecordCashDto } from './billing.dto';
import { PricingService } from './pricing.service';
import { audit } from './audit';

const DAY = 86_400_000;

export const PAYMENT_SELECT = {
  id: true,
  plan: true,
  months: true,
  amountMillimes: true,
  method: true,
  reference: true,
  status: true,
  confirmedAt: true,
  createdAt: true,
} satisfies Prisma.SubscriptionPaymentSelect;

/** The plans a merchant can buy now. While paid time is left that is their own, even if it has been hidden since. */
const offeredPlans = (list: LivePriceList, current: Plan, planLocked: boolean) =>
  list.plans.filter((p) => (planLocked ? p.plan === current : p.visible));

@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
  ) {}

  /** Everything the billing page shows: where the subscription stands, what renewing costs, and past payments. */
  async get(scope: RequestScope) {
    const [list, workspace, ordersThisMonth, payments] = await Promise.all([
      this.pricing.live(),
      this.prisma.workspace.findUniqueOrThrow({
        where: { id: scope.workspaceId },
        select: { id: true, plan: true, paidUntil: true, customMonthlyMillimes: true },
      }),
      this.prisma.order.count({
        where: { tenant: { workspaceId: scope.workspaceId }, deletedAt: null, createdAt: { gte: monthStart() } },
      }),
      this.prisma.subscriptionPayment.findMany({
        where: { workspaceId: scope.workspaceId },
        orderBy: { createdAt: 'desc' },
        take: 24,
        select: PAYMENT_SELECT,
      }),
    ]);
    const planLocked = await this.planLocked(this.prisma, workspace, list);
    const periods = list.periods.filter((p) => p.offered);

    return {
      plan: workspace.plan,
      planName: list.plans.find((p) => p.plan === workspace.plan)?.name ?? workspace.plan,
      paidUntil: workspace.paidUntil,
      state: subscriptionState(workspace.paidUntil, list),
      daysLeft: Math.ceil((workspace.paidUntil.getTime() - Date.now()) / DAY),
      ordersThisMonth,
      ordersAllowed: list.plans.find((p) => p.plan === workspace.plan)?.orders ?? null,
      payments,
      planLocked,
      prices: offeredPlans(list, workspace.plan, planLocked).map((p) => ({
        plan: p.plan,
        name: p.name,
        orders: p.orders,
        periods: periods.map((period) => ({
          months: period.months,
          discount: period.discountPct / 100,
          amountMillimes: quoteMillimes(list, p.plan, period.months, workspace),
        })),
      })),
      payTo: {
        rib: process.env['BILLING_RIB'] ?? null,
        d17: process.env['BILLING_D17_NUMBER'] ?? null,
      },
    };
  }

  /**
   * The merchant says they paid by transfer or D17. Nothing changes until an
   * admin confirms it. The price is fixed now, from today's list, and must be
   * the one the merchant saw: they may have paid it already.
   */
  async declare(scope: RequestScope, dto: DeclarePaymentDto) {
    if (scope.role !== StaffRole.OWNER && scope.role !== StaffRole.ADMIN)
      throw new ForbiddenException({ code: 'INSUFFICIENT_PERMISSIONS', message: 'Insufficient permissions' });
    const list = await this.pricing.live();
    if (!list.periods.some((p) => p.months === dto.months && p.offered))
      throw new BadRequestException({ code: 'PERIOD_INVALID', message: 'This period is not offered.' });
    const workspace = await this.prisma.workspace.findUniqueOrThrow({
      where: { id: scope.workspaceId },
      select: { id: true, plan: true, paidUntil: true, customMonthlyMillimes: true },
    });
    await this.checkPlanChange(this.prisma, workspace, dto.plan, list);
    const planLocked = await this.planLocked(this.prisma, workspace, list);
    if (!offeredPlans(list, workspace.plan, planLocked).some((p) => p.plan === dto.plan))
      throw new BadRequestException({ code: 'PLAN_UNAVAILABLE', message: 'This plan is not offered.' });
    const amountMillimes = quoteMillimes(list, dto.plan, dto.months, workspace);
    if (dto.amountMillimes !== amountMillimes)
      throw new ConflictException({ code: 'PRICE_CHANGED', message: 'The price changed since the page was opened.' });
    try {
      return await this.prisma.subscriptionPayment.create({
        data: {
          workspaceId: scope.workspaceId,
          plan: dto.plan,
          months: dto.months,
          amountMillimes,
          priceListId: list.id,
          method: dto.method,
          reference: dto.reference,
          declaredById: scope.userId,
        },
        select: PAYMENT_SELECT,
      });
    } catch (err) {
      // The partial unique index allows one PENDING payment per workspace.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw new ConflictException({ code: 'PAYMENT_ALREADY_PENDING', message: 'A payment is already waiting for review.' });
      throw err;
    }
  }

  // ── Platform admin ────────────────────────────────────────────────────────

  async listPayments(status: PaymentStatus = PaymentStatus.PENDING) {
    const [list, rows] = await Promise.all([
      this.pricing.live(),
      this.prisma.subscriptionPayment.findMany({
        where: { status },
        orderBy: { createdAt: status === PaymentStatus.PENDING ? 'asc' : 'desc' },
        take: 200,
        select: {
          ...PAYMENT_SELECT,
          declaredById: true,
          workspace: {
            select: {
              id: true,
              name: true,
              slug: true,
              kind: true,
              plan: true,
              paidUntil: true,
              pickupPhone: true,
              createdAt: true,
              stores: { select: { id: true } },
            },
          },
        },
      }),
    ]);
    const ids = [...new Set(rows.map((r) => r.workspace.id))];
    const userIds = [...new Set(rows.map((r) => r.declaredById))];
    const [orders, users, history] = await Promise.all([
      this.prisma.order.groupBy({
        by: ['tenantId'],
        where: { tenant: { workspaceId: { in: ids } }, deletedAt: null, createdAt: { gte: monthStart() } },
        _count: { _all: true },
      }),
      this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } }),
      this.prisma.subscriptionPayment.findMany({
        where: { workspaceId: { in: ids }, status: { not: PaymentStatus.PENDING } },
        orderBy: { createdAt: 'desc' },
        take: 500,
        select: { ...PAYMENT_SELECT, workspaceId: true },
      }),
    ]);
    const storeToWs = new Map(rows.flatMap((r) => r.workspace.stores.map((s) => [s.id, r.workspace.id] as const)));
    const ordersByWs = new Map<string, number>();
    for (const o of orders) {
      const ws = storeToWs.get(o.tenantId);
      if (ws) ordersByWs.set(ws, (ordersByWs.get(ws) ?? 0) + o._count._all);
    }
    const allowance = (plan: Plan) => list.plans.find((p) => p.plan === plan)?.orders ?? null;

    return rows.map(({ workspace: { stores, ...workspace }, declaredById, ...payment }) => {
      return {
        ...payment,
        declaredBy: users.find((u) => u.id === declaredById) ?? null,
        paidUntilAfter: addMonths(new Date(Math.max(workspace.paidUntil.getTime(), Date.now())), payment.months),
        workspace: {
          ...workspace,
          stores: stores.length,
          ordersThisMonth: ordersByWs.get(workspace.id) ?? 0,
          ordersAllowed: allowance(workspace.plan),
          newPlanOrdersAllowed: allowance(payment.plan),
        },
        history: history.filter((h) => h.workspaceId === workspace.id).slice(0, 5),
      };
    });
  }

  /** Accepts a pending payment and extends the subscription, both or neither, and only once. */
  async confirm(paymentId: string, adminId: string) {
    const list = await this.pricing.live();
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.subscriptionPayment.updateMany({
        where: { id: paymentId, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.CONFIRMED, confirmedById: adminId, confirmedAt: new Date() },
      });
      if (claimed.count === 0) await this.notPending(tx, paymentId);
      const { workspace, ...payment } = await tx.subscriptionPayment.findUniqueOrThrow({
        where: { id: paymentId },
        include: { workspace: { select: { id: true, plan: true, paidUntil: true } } },
      });
      // Checked again: cash may have been recorded since this was declared.
      await this.checkPlanChange(tx, workspace, payment.plan, list, paymentId);
      await this.extend(tx, payment.workspaceId, payment.plan, payment.months);
      await audit(tx, {
        actorId: adminId,
        action: 'PAYMENT_CONFIRMED',
        workspaceId: payment.workspaceId,
        detail: { paymentId, plan: payment.plan, months: payment.months, amountMillimes: payment.amountMillimes, method: payment.method },
      });
      return tx.subscriptionPayment.findUniqueOrThrow({ where: { id: paymentId }, select: PAYMENT_SELECT });
    });
  }

  reject(paymentId: string, adminId: string, reason?: string) {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.subscriptionPayment.updateMany({
        where: { id: paymentId, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.REJECTED, confirmedById: adminId, confirmedAt: new Date() },
      });
      if (claimed.count === 0) await this.notPending(tx, paymentId);
      const payment = await tx.subscriptionPayment.findUniqueOrThrow({ where: { id: paymentId }, select: { ...PAYMENT_SELECT, workspaceId: true } });
      await audit(tx, {
        actorId: adminId,
        action: 'PAYMENT_REJECTED',
        workspaceId: payment.workspaceId,
        reason,
        detail: { paymentId, amountMillimes: payment.amountMillimes, reference: payment.reference },
      });
      const { workspaceId: _ws, ...view } = payment;
      return view;
    });
  }

  /** Cash handed over in person: priced from today's list, recorded and applied in one go. */
  async recordCash(workspaceId: string, dto: RecordCashDto, adminId: string): Promise<void> {
    const list = await this.pricing.live();
    await this.prisma.$transaction(async (tx) => {
      const workspace = await tx.workspace.findUnique({
        where: { id: workspaceId },
        select: { id: true, plan: true, paidUntil: true, customMonthlyMillimes: true },
      });
      if (!workspace) throw new NotFoundException({ code: 'WORKSPACE_NOT_FOUND', message: 'Workspace not found' });
      await this.checkPlanChange(tx, workspace, dto.plan, list);
      const amountMillimes = quoteMillimes(list, dto.plan, dto.months, workspace);
      const payment = await tx.subscriptionPayment.create({
        data: {
          workspaceId,
          plan: dto.plan,
          months: dto.months,
          amountMillimes,
          priceListId: list.id,
          method: PaymentMethod.CASH,
          reference: dto.reference || null,
          status: PaymentStatus.CONFIRMED,
          declaredById: adminId,
          confirmedById: adminId,
          confirmedAt: new Date(),
        },
        select: { id: true },
      });
      await this.extend(tx, workspaceId, dto.plan, dto.months);
      await audit(tx, {
        actorId: adminId,
        action: 'CASH_RECORDED',
        workspaceId,
        detail: { paymentId: payment.id, plan: dto.plan, months: dto.months, amountMillimes },
      });
    });
  }

  /**
   * A payment moves the whole subscription to its plan, time already paid
   * included. So while paid time is left, only the same plan can be bought; an
   * admin can change the plan first. Trials, and the last days, are open.
   */
  private async planLocked(
    db: Prisma.TransactionClient,
    workspace: { id: string; paidUntil: Date },
    list: LivePriceList,
    /** The payment being confirmed, which is not paid time yet. */
    exceptPaymentId?: string,
  ): Promise<boolean> {
    if (subscriptionState(workspace.paidUntil, list) !== 'ACTIVE') return false;
    const paid = await db.subscriptionPayment.count({
      where: { workspaceId: workspace.id, status: PaymentStatus.CONFIRMED, id: { not: exceptPaymentId } },
    });
    return paid > 0;
  }

  private async checkPlanChange(
    db: Prisma.TransactionClient,
    workspace: { id: string; plan: Plan; paidUntil: Date },
    plan: Plan,
    list: LivePriceList,
    exceptPaymentId?: string,
  ) {
    if (plan !== workspace.plan && (await this.planLocked(db, workspace, list, exceptPaymentId)))
      throw new ConflictException({ code: 'PLAN_CHANGE_TOO_EARLY', message: 'Paid time is left on the current plan.' });
  }

  /**
   * Paid time starts from today when the subscription has run out, else from
   * its end. One UPDATE, so two confirms at once both count. The columns hold
   * UTC without a zone, so now() is taken in UTC, whatever the server's zone.
   * An agreed price belongs to the plan it was agreed for, and ends with it.
   */
  private async extend(tx: Prisma.TransactionClient, workspaceId: string, plan: Plan, months: number) {
    await tx.$executeRaw`
      UPDATE "Workspace"
      SET "paidUntil" = GREATEST("paidUntil", timezone('UTC', now())) + make_interval(months => ${months}::int),
          "customMonthlyMillimes" = CASE WHEN "plan" = ${plan}::"Plan" THEN "customMonthlyMillimes" END,
          "plan" = ${plan}::"Plan",
          "updatedAt" = timezone('UTC', now())
      WHERE "id" = ${workspaceId}`;
  }

  private async notPending(db: Prisma.TransactionClient, paymentId: string): Promise<never> {
    const exists = await db.subscriptionPayment.findUnique({ where: { id: paymentId }, select: { id: true } });
    if (!exists) throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Payment not found' });
    throw new ConflictException({ code: 'PAYMENT_NOT_PENDING', message: 'This payment was already reviewed.' });
  }
}
