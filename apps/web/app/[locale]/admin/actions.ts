'use server';

import { revalidatePath } from 'next/cache';
import { adminRequest } from '@/lib/api';
import type { Plan, PriceListDraft, SubscriptionsPage, WorkspaceDetail } from './_lib';

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const id = encodeURIComponent;

export async function reviewPayment(paymentId: string, decision: 'confirm' | 'reject', reason?: string): Promise<void> {
  await adminRequest(`/admin/payments/${id(paymentId)}/${decision}`, json('POST', decision === 'reject' ? { reason } : undefined));
  revalidatePath('/admin', 'layout');
}

export async function recordCash(workspaceId: string, input: { plan: Plan; months: number; reference?: string }): Promise<WorkspaceDetail> {
  const result = await adminRequest<WorkspaceDetail>(`/admin/workspaces/${id(workspaceId)}/payments`, json('POST', input));
  revalidatePath('/admin', 'layout');
  return result;
}

type Change =
  | { kind: 'extend'; days: number; reason: string }
  | { kind: 'plan'; plan: Plan; reason: string }
  | { kind: 'custom-price'; monthlyMillimes: number | null; reason: string };

/** A change without a payment; the API records it, with its reason, in the audit log. */
export async function changeWorkspace(workspaceId: string, change: Change): Promise<WorkspaceDetail> {
  const { kind, ...body } = change;
  const result = await adminRequest<WorkspaceDetail>(`/admin/workspaces/${id(workspaceId)}/${kind}`, json('POST', body));
  revalidatePath('/admin', 'layout');
  return result;
}

export async function saveNote(workspaceId: string, note: string): Promise<WorkspaceDetail> {
  return adminRequest<WorkspaceDetail>(`/admin/workspaces/${id(workspaceId)}/note`, json('PUT', { note }));
}

export async function exportSubscriptions(query: string): Promise<SubscriptionsPage> {
  return adminRequest<SubscriptionsPage>(`/admin/subscriptions?${query}${query ? '&' : ''}all=1`);
}

export async function saveDraft(draft: PriceListDraft): Promise<void> {
  await adminRequest('/admin/pricing/draft', json('PUT', draft));
  revalidatePath('/admin/pricing');
}

export async function discardDraft(): Promise<void> {
  await adminRequest('/admin/pricing/draft', json('DELETE'));
  revalidatePath('/admin/pricing');
}

export async function scheduleDraft(effectiveFrom: string, reason?: string): Promise<void> {
  await adminRequest('/admin/pricing/draft/schedule', json('POST', { effectiveFrom, reason }));
  revalidatePath('/admin', 'layout');
}

export async function unschedule(versionId: string): Promise<void> {
  await adminRequest(`/admin/pricing/${id(versionId)}/unschedule`, json('POST'));
  revalidatePath('/admin/pricing');
}
