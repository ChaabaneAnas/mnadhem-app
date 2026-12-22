// Shapes the admin API returns. Dates arrive as ISO strings.
export type Plan = 'STARTER' | 'PRO' | 'UNLIMITED';
export type Method = 'CASH' | 'BANK_TRANSFER' | 'D17';
export type Lifecycle = 'TRIAL' | 'ACTIVE' | 'ENDING' | 'GRACE' | 'READ_ONLY';
export const PLANS: Plan[] = ['STARTER', 'PRO', 'UNLIMITED'];
export const VIEWS = ['all', 'paying', 'trial', 'ending', 'grace', 'readonly', 'overlimit'] as const;

export interface Payment {
  id: string;
  plan: Plan;
  months: number;
  amountMillimes: number;
  method: Method;
  reference: string | null;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED';
  confirmedAt: string | null;
  createdAt: string;
}

export interface QueuePayment extends Payment {
  declaredBy: { name: string | null; email: string } | null;
  paidUntilAfter: string;
  workspace: {
    id: string;
    name: string;
    slug: string;
    kind: 'MERCHANT' | 'FULFILLMENT';
    plan: Plan;
    paidUntil: string;
    pickupPhone: string | null;
    createdAt: string;
    stores: number;
    ordersThisMonth: number;
    ordersAllowed: number | null;
    newPlanOrdersAllowed: number | null;
  };
  history: Payment[];
}

export interface SubscriptionRow {
  id: string;
  name: string;
  slug: string;
  kind: 'MERCHANT' | 'FULFILLMENT';
  plan: Plan;
  planName: string;
  paidUntil: string;
  createdAt: string;
  phone: string | null;
  stores: number;
  lifecycle: Lifecycle;
  pendingPayment: boolean;
  ordersThisMonth: number;
  ordersAllowed: number | null;
  lifetimeMillimes: number;
  lastMethod: Method | null;
  customMonthlyMillimes: number | null;
  monthlyMillimes: number;
}

export interface SubscriptionsPage {
  counts: Record<string, number>;
  total: number;
  page: number;
  pageSize: number;
  rows: SubscriptionRow[];
}

export interface AdminAction {
  id: string;
  actorId: string;
  action: string;
  workspaceId: string | null;
  reason: string | null;
  detail: Record<string, unknown> | null;
  createdAt: string;
  workspace?: { id?: string; name: string } | null;
  actor?: { name: string | null; email: string } | null;
}

export interface WorkspaceDetail {
  id: string;
  name: string;
  slug: string;
  kind: 'MERCHANT' | 'FULFILLMENT';
  plan: Plan;
  planName: string;
  paidUntil: string;
  createdAt: string;
  pickupPhone: string | null;
  pickupEmail: string | null;
  customMonthlyMillimes: number | null;
  adminNote: string | null;
  stores: { id: string; name: string; slug: string; archivedAt: string | null }[];
  owners: { name: string | null; email: string }[];
  payments: Payment[];
  adminActions: AdminAction[];
  lifecycle: Lifecycle;
  ordersThisMonth: number;
  ordersAllowed: number | null;
  lifetimeMillimes: number;
}

export interface Overview {
  collectedMillimes: number;
  collectedCount: number;
  monthlyMillimes: number;
  paying: number;
  trial: number;
  ending: number;
  readOnly: number;
  trialConversion: number | null;
  byMethod: { method: Method; amountMillimes: number }[];
  endingSoon: SubscriptionRow[];
  recentActions: AdminAction[];
}

export interface PlanPrice {
  plan: Plan;
  name: string;
  monthlyMillimes: number;
  orders: number | null;
  visible: boolean;
}
export interface PeriodOption {
  months: number;
  discountPct: number;
  offered: boolean;
}
export interface PriceListVersion {
  id: string;
  version: number;
  effectiveFrom: string | null;
  plans: PlanPrice[];
  periods: PeriodOption[];
  trialDays: number;
  graceDays: number;
  warnDays: number;
  createdAt: string;
  updatedAt: string;
  payments: number;
  status: 'DRAFT' | 'LIVE' | 'SCHEDULED' | 'PAST';
}
export type PriceListDraft = Pick<PriceListVersion, 'plans' | 'periods' | 'trialDays' | 'graceDays' | 'warnDays'>;

/** Same rounding as the API: whole dinars. */
export function quote(monthlyMillimes: number, months: number, discountPct: number): number {
  return Math.round((monthlyMillimes * months * (100 - discountPct)) / 100 / 1000) * 1000;
}

export const tnd = (millimes: number) => millimes / 1000;
