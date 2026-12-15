'use server';

import { revalidatePath } from 'next/cache';
import { auth, unstable_update } from '@/auth';
import { apiRequest } from '@/lib/api';
import type { Carrier } from '@/lib/carriers';

/**
 * Replaces the client-side `fetch('/api/settings/tenant')` hop this page used
 * to make. Every other page in the app talks to the API through a server
 * action, and going through one means backend error codes reach the client
 * intact instead of being flattened into a 500.
 */

/** Secrets are represented by a boolean; the API never returns their values. */
export interface AramexAccountView {
  /** Null before anything has been saved. */
  id: string | null;
  enabled: boolean;
  testMode: boolean;

  username: string | null;
  hasPassword: boolean;
  accountNumber: string | null;
  hasAccountPin: boolean;
  accountEntity: string | null;
  accountCountryCode: string | null;
  version: string;

  productGroup: string;
  productType: string;
  codCurrency: string;

  shipperCompany: string | null;
  shipperContactName: string | null;
  shipperPhone: string | null;
  shipperCellPhone: string | null;
  shipperEmail: string | null;
  shipperLine1: string | null;
  shipperCity: string | null;
  shipperStateCode: string | null;
  shipperPostCode: string | null;
  shipperCountryCode: string | null;

  hasWebhookSecret: boolean;
  webhookPath: string;

  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
}

/** Omitted secrets keep their stored value — the form never receives them. */
export type AramexAccountInput = Partial<
  Omit<
    AramexAccountView,
    | 'id'
    | 'hasPassword'
    | 'hasAccountPin'
    | 'hasWebhookSecret'
    | 'webhookPath'
    | 'lastTestedAt'
    | 'lastTestOk'
    | 'lastTestError'
  >
> & {
  password?: string;
  accountPin?: string;
  webhookSecret?: string;
};

export async function getAramexAccount(): Promise<AramexAccountView> {
  return apiRequest<AramexAccountView>('/couriers/aramex');
}

export async function saveAramexAccount(
  data: AramexAccountInput,
): Promise<AramexAccountView> {
  const result = await apiRequest<AramexAccountView>('/couriers/aramex', {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  revalidatePath('/settings');
  return result;
}

/** Runs a real authenticated call against Aramex and records the outcome. */
export async function testAramexAccount(): Promise<AramexAccountView> {
  const result = await apiRequest<AramexAccountView>('/couriers/aramex/test', {
    method: 'POST',
  });
  revalidatePath('/settings');
  return result;
}

// ── Colissimo ───────────────────────────────────────────────────────────────

/** The two tokens are represented by booleans; the API never returns them. */
export interface ColissimoAccountView {
  id: string | null;
  enabled: boolean;
  hasAddToken: boolean;
  hasTrackingToken: boolean;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
}

export async function getColissimoAccount(): Promise<ColissimoAccountView> {
  return apiRequest<ColissimoAccountView>('/couriers/colissimo');
}

/** Omitted tokens keep their stored value. */
export async function saveColissimoAccount(data: {
  enabled?: boolean;
  addToken?: string;
  trackingToken?: string;
}): Promise<ColissimoAccountView> {
  const result = await apiRequest<ColissimoAccountView>('/couriers/colissimo', {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  revalidatePath('/settings');
  return result;
}

/** Checks the tracking token against Colissimo and records the outcome. */
export async function testColissimoAccount(): Promise<ColissimoAccountView> {
  const result = await apiRequest<ColissimoAccountView>('/couriers/colissimo/test', {
    method: 'POST',
  });
  revalidatePath('/settings');
  return result;
}

// ── Carriers ────────────────────────────────────────────────────────────────

export async function getCarriers(): Promise<Carrier[]> {
  return apiRequest<Carrier[]>('/couriers');
}

export async function createManualCarrier(data: {
  name: string;
  trackingUrlTemplate: string;
}): Promise<void> {
  await apiRequest('/couriers/manual', { method: 'POST', body: JSON.stringify(data) });
  revalidatePath('/settings');
}

export async function updateManualCarrier(
  id: string,
  data: { name: string; trackingUrlTemplate: string; enabled: boolean },
): Promise<void> {
  await apiRequest(`/couriers/manual/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
  revalidatePath('/settings');
}

// ── Store details ───────────────────────────────────────────────────────────

/**
 * The workspace's name and identifier, so the form shows them instead of
 * blanks. For a solo merchant these are the store's: the two are kept equal.
 */
export async function getStore(): Promise<{ name: string; slug: string; kind: 'MERCHANT' | 'FULFILLMENT' }> {
  const { name, slug, kind } = await apiRequest<{ name: string; slug: string; kind: 'MERCHANT' | 'FULFILLMENT' }>(
    '/workspace',
  );
  return { name, slug, kind };
}

export async function updateStore(data: { name?: string; slug?: string }): Promise<void> {
  await apiRequest('/workspace', { method: 'PATCH', body: JSON.stringify(data) });
  await refreshSessionNames();
  revalidatePath('/settings');
}

/** Re-reads the names the sidebar shows, after a rename. */
async function refreshSessionNames() {
  const session = await auth();
  const workspaceId = session?.user?.activeWorkspaceId;
  if (workspaceId)
    await unstable_update({ scope: { workspaceId, storeId: session.user.activeStoreId } } as never);
}

// ── Office stores ───────────────────────────────────────────────────────────

export interface StoreRow {
  id: string;
  name: string;
  slug: string;
  archivedAt: string | null;
}

export async function getStores(): Promise<StoreRow[]> {
  return apiRequest<StoreRow[]>('/stores');
}

export async function createStore(data: { name: string; slug: string }): Promise<void> {
  await apiRequest('/stores', { method: 'POST', body: JSON.stringify(data) });
  // The switcher in the sidebar lists stores.
  revalidatePath('/', 'layout');
}

export async function setStoreArchived(id: string, archived: boolean): Promise<void> {
  await apiRequest(`/stores/${id}`, { method: 'PATCH', body: JSON.stringify({ archived }) });
  revalidatePath('/', 'layout');
}

// ── Team ────────────────────────────────────────────────────────────────────

export type StaffRole = 'OWNER' | 'ADMIN' | 'STAFF';

export interface TeamView {
  members: { id: string; userId: string; name: string | null; email: string; role: StaffRole; joinedAt: string }[];
  invites: { id: string; role: StaffRole; expiresAt: string; createdAt: string }[];
}

export async function getTeam(): Promise<TeamView & { me: { userId: string; role: StaffRole | null } }> {
  const [team, session] = await Promise.all([apiRequest<TeamView>('/team'), auth()]);
  const userId = session?.user?.id ?? '';
  return { ...team, me: { userId, role: team.members.find((m) => m.userId === userId)?.role ?? null } };
}

/** The token comes back this once; the page turns it into a link to copy. */
export async function createInvite(role: StaffRole): Promise<{ token: string; expiresAt: string }> {
  const { token, expiresAt } = await apiRequest<{ token: string; expiresAt: string }>('/team/invites', {
    method: 'POST',
    body: JSON.stringify({ role }),
  });
  revalidatePath('/settings/team');
  return { token, expiresAt };
}

export async function revokeInvite(id: string): Promise<void> {
  await apiRequest(`/team/invites/${id}`, { method: 'DELETE' });
  revalidatePath('/settings/team');
}

export async function changeMemberRole(id: string, role: StaffRole): Promise<void> {
  await apiRequest(`/team/members/${id}`, { method: 'PATCH', body: JSON.stringify({ role }) });
  revalidatePath('/settings/team');
}

export async function removeMember(id: string): Promise<void> {
  await apiRequest(`/team/members/${id}`, { method: 'DELETE' });
  revalidatePath('/settings/team');
}
