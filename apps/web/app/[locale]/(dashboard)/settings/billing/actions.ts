'use server';

import { revalidatePath } from 'next/cache';
import { apiRequest } from '@/lib/api';

export type Plan = 'STARTER' | 'PRO' | 'UNLIMITED';
export type SubscriptionState = 'ACTIVE' | 'ENDING' | 'GRACE' | 'READ_ONLY';

export interface SubscriptionPayment {
  id: string;
  plan: Plan;
  months: number;
  amountMillimes: number;
  method: 'CASH' | 'BANK_TRANSFER' | 'D17';
  reference: string | null;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED';
  confirmedAt: string | null;
  createdAt: string;
}

export interface PlanPrice {
  plan: Plan;
  name: string;
  orders: number | null;
  periods: { months: number; discount: number; amountMillimes: number }[];
}

export interface Billing {
  plan: Plan;
  planName: string;
  /** Paid time is left, so `prices` holds the current plan only. */
  planLocked: boolean;
  paidUntil: string;
  state: SubscriptionState;
  daysLeft: number;
  ordersThisMonth: number;
  ordersAllowed: number | null;
  payments: SubscriptionPayment[];
  prices: PlanPrice[];
  payTo: { rib: string | null; d17: string | null };
}

/** The merchant says they paid by transfer or D17; it waits for review. */
export async function declarePayment(input: {
  plan: Plan;
  months: number;
  method: 'BANK_TRANSFER' | 'D17';
  reference: string;
  /** The total on screen; refused if the price has changed since. */
  amountMillimes: number;
}): Promise<void> {
  await apiRequest('/billing/payments', { method: 'POST', body: JSON.stringify(input) });
  revalidatePath('/settings/billing');
}
