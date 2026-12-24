'use server';

import { revalidatePath } from 'next/cache';
import { apiRequest } from '@/lib/api';
import { ORDERS_PAGE, type OrderStatus } from '@/lib/order-status';
import type { Order } from './_components/types';

export interface CreateOrderPayload {
  reference: string;
  customerName: string;
  customerPhone: string;
  wilaya: string;
  commune?: string;
  address?: string;
  codAmount: number;
  items: { variantId: string; quantity: number }[];
  /** Required under "All stores": the store of the items. */
  storeId?: string;
}

/** A page of finished orders, newest first, continuing after `cursor`. */
export async function loadFinishedOrders(
  status: OrderStatus | null,
  storeId: string | null,
  cursor: string | null,
): Promise<Order[]> {
  const params = new URLSearchParams({ view: 'finished', limit: String(ORDERS_PAGE) });
  if (status) params.set('status', status);
  if (storeId) params.set('storeId', storeId);
  if (cursor) params.set('cursor', cursor);
  return apiRequest<Order[]>(`/orders?${params}`);
}

export async function createManualOrder(data: CreateOrderPayload) {
  await apiRequest('/orders/manual', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  revalidatePath('/orders');
}

/** Delivery areas to suggest in a governorate. Empty when no carrier in use needs an exact one. */
export async function loadAreas(governorate: string): Promise<string[]> {
  return apiRequest<string[]>(`/couriers/areas?${new URLSearchParams({ governorate })}`);
}

/** Only while the order has no label. */
export async function updateOrderAddress(
  id: string,
  data: { customerPhone: string; wilaya: string; commune: string; address: string },
) {
  await apiRequest(`/orders/${id}/address`, { method: 'PATCH', body: JSON.stringify(data) });
  revalidatePath('/orders');
}

export async function cancelOrder(id: string) {
  await apiRequest(`/orders/${id}/cancel`, { method: 'PATCH' });
  revalidatePath('/orders');
}

// ── Fulfillment ─────────────────────────────────────────────────────────────

export interface SkippedOrder {
  orderId: string;
  reference: string;
  /** Stable backend code; translated client-side via the `errors` namespace. */
  reason: string;
}

/**
 * Every fulfillment action reports what it could not do rather than failing
 * whole. The caller must surface `skipped` — spec section 4.D requires telling
 * the merchant which orders were left behind and why.
 */
export interface FulfillmentResult {
  succeeded: number;
  skipped: SkippedOrder[];
}

export interface PrintLabelsResult extends FulfillmentResult {
  pdfBase64: string | null;
  /** Labels the carrier only serves as a page to open and print. */
  labelLinks: LabelLink[];
}

export interface LabelLink {
  orderId: string;
  reference: string;
  url: string;
}

/** `courierAccountId` is needed only when several automatic carriers are turned on. */
export async function generateAwbs(orderIds: string[], courierAccountId?: string): Promise<FulfillmentResult> {
  const result = await apiRequest<FulfillmentResult>('/orders/awb', {
    method: 'POST',
    body: JSON.stringify({ orderIds, courierAccountId }),
  });
  revalidatePath('/orders');
  return result;
}

export async function requestPickups(orderIds: string[]): Promise<FulfillmentResult> {
  const result = await apiRequest<FulfillmentResult>('/orders/pickup', {
    method: 'POST',
    body: JSON.stringify({ orderIds }),
  });
  revalidatePath('/orders');
  return result;
}

/** Records parcels handed to a carrier. Orders with a label ignore both carrier and number. */
export async function shipOrders(data: {
  courierAccountId?: string;
  orders: { orderId: string; trackingNumber?: string }[];
}): Promise<FulfillmentResult> {
  const result = await apiRequest<FulfillmentResult>('/orders/ship', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  revalidatePath('/orders');
  return result;
}

export async function setOrderStatus(
  orderIds: string[],
  event: 'DELIVERED' | 'RETURNED',
): Promise<FulfillmentResult> {
  const result = await apiRequest<FulfillmentResult>('/orders/status', {
    method: 'POST',
    body: JSON.stringify({ orderIds, event }),
  });
  revalidatePath('/orders');
  return result;
}

/**
 * Returns the merged label PDF base64-encoded rather than as a stream: a server
 * action's return value is serialized, so binary cannot be forwarded. The client
 * turns it back into a Blob to hand the browser a download.
 *
 * No `revalidatePath` — printing changes nothing.
 */
export async function printLabels(orderIds: string[]): Promise<PrintLabelsResult> {
  return apiRequest<PrintLabelsResult>('/orders/labels/print', {
    method: 'POST',
    body: JSON.stringify({ orderIds }),
  });
}

/** Reads the carriers' state for this store's open parcels now, rather than at the next half-hourly poll. */
export async function syncStatuses(): Promise<{ checked: number; updated: number; failed: number }> {
  const result = await apiRequest<{ checked: number; updated: number; failed: number }>(
    '/orders/sync-status',
    { method: 'POST' },
  );
  revalidatePath('/orders');
  return result;
}
