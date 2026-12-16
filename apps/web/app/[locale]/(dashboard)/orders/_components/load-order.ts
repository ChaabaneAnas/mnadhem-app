import { apiRequest } from '@/lib/api';
import type { OrderDetail } from './types';

/** One order's details, or the API's error code (ORDER_NOT_FOUND for a stale link). */
export async function loadOrder(id: string): Promise<OrderDetail | { error: string }> {
  try {
    return await apiRequest<OrderDetail>(`/orders/${encodeURIComponent(id)}`);
  } catch (err) {
    return { error: (err as { digest?: string }).digest ?? 'unknown' };
  }
}
