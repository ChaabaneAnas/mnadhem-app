import type { Plan, Prisma, PrismaClient } from '../generated/prisma';

type Db = PrismaClient | Prisma.TransactionClient;

/** One plan in a price list. `orders` null: no monthly limit. */
export interface PlanPrice {
  plan: Plan;
  name: string;
  monthlyMillimes: number;
  orders: number | null;
  /** Hidden plans cannot be chosen by merchants; an admin can still record one. */
  visible: boolean;
}

export interface PeriodOption {
  months: number;
  discountPct: number;
  offered: boolean;
}

export interface SubscriptionRules {
  trialDays: number;
  graceDays: number;
  warnDays: number;
}

export interface LivePriceList extends SubscriptionRules {
  id: string;
  version: number;
  effectiveFrom: Date | null;
  plans: PlanPrice[];
  periods: PeriodOption[];
}

/** Used only if the database has no live price list (the migration seeds one). */
export const DEFAULT_RULES: SubscriptionRules = { trialDays: 14, graceDays: 7, warnDays: 7 };

const DAY = 86_400_000;

/**
 * The price list in force at `at`: the latest version whose start date has
 * passed. A draft (no start date) and versions scheduled later never count.
 */
export async function livePriceList(db: Db, at = new Date()): Promise<LivePriceList | null> {
  const row = await db.priceList.findFirst({
    where: { effectiveFrom: { lte: at } },
    orderBy: { effectiveFrom: 'desc' },
  });
  return row && toPriceList(row);
}

export function toPriceList(row: {
  id: string;
  version: number;
  effectiveFrom: Date | null;
  plans: Prisma.JsonValue;
  periods: Prisma.JsonValue;
  trialDays: number;
  graceDays: number;
  warnDays: number;
}): LivePriceList {
  return {
    id: row.id,
    version: row.version,
    effectiveFrom: row.effectiveFrom,
    plans: row.plans as unknown as PlanPrice[],
    periods: (row.periods as unknown as PeriodOption[]).slice().sort((a, b) => a.months - b.months),
    trialDays: row.trialDays,
    graceDays: row.graceDays,
    warnDays: row.warnDays,
  };
}

/**
 * What `months` of `plan` costs, in millimes, rounded to whole dinars.
 * A price agreed with the workspace replaces the list's, for the plan it is on only.
 * A period the list does not have is charged at the monthly price with no discount.
 */
export function quoteMillimes(list: LivePriceList, plan: Plan, months: number, workspace: { plan: Plan; customMonthlyMillimes: number | null }): number {
  const monthly = (plan === workspace.plan ? workspace.customMonthlyMillimes : null) ?? list.plans.find((p) => p.plan === plan)?.monthlyMillimes;
  if (monthly === undefined) throw new RangeError(`No ${plan} in price list v${list.version}`);
  const discount = list.periods.find((p) => p.months === months)?.discountPct ?? 0;
  return Math.round((monthly * months * (100 - discount)) / 100 / 1000) * 1000;
}

/**
 * Where a prepaid subscription stands. Shared by the API (which locks writes
 * at READ_ONLY) and the web (which shows the banners), so the two never disagree.
 */
export type SubscriptionState = 'ACTIVE' | 'ENDING' | 'GRACE' | 'READ_ONLY';

export function subscriptionState(
  paidUntil: Date,
  rules: Pick<SubscriptionRules, 'graceDays' | 'warnDays'> = DEFAULT_RULES,
  now = new Date(),
): SubscriptionState {
  const left = paidUntil.getTime() - now.getTime();
  if (left > rules.warnDays * DAY) return 'ACTIVE';
  if (left > 0) return 'ENDING';
  if (left > -rules.graceDays * DAY) return 'GRACE';
  return 'READ_ONLY';
}

/** When a workspace created now stops being free: the live trial length from today. */
export async function trialEnd(db: Db, now = new Date()): Promise<Date> {
  const days = (await livePriceList(db, now))?.trialDays ?? DEFAULT_RULES.trialDays;
  return new Date(now.getTime() + days * DAY);
}

/** Same as Postgres make_interval(months => n): 31 January plus one month is the last day of February. */
export function addMonths(date: Date, months: number): Date {
  const d = new Date(date);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  if (d.getUTCDate() !== day) d.setUTCDate(0);
  return d;
}

/** Tunisia is an hour ahead of UTC all year. */
const TUNIS_OFFSET = 3_600_000;

/** When the current month began in Tunisia. */
export function monthStart(now = new Date()): Date {
  const tunis = new Date(now.getTime() + TUNIS_OFFSET);
  return new Date(Date.UTC(tunis.getUTCFullYear(), tunis.getUTCMonth(), 1) - TUNIS_OFFSET);
}
