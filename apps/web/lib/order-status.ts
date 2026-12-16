export type OrderStatus =
  | 'PENDING_FULFILLMENT'
  | 'READY_FOR_SHIPMENT'
  | 'PICKUP_REQUESTED'
  | 'PROCESSING'
  | 'DELIVERED'
  | 'RETURNED'
  | 'CANCELLED';

/**
 * Pipeline order, used for the filter tabs and for sorting by status. Sorting
 * on the translated label would order rows differently in each language, and
 * alphabetically in none of them usefully — a merchant sorting by status wants
 * the fulfillment sequence.
 */
export const ORDER_STATUS_SEQUENCE: OrderStatus[] = [
  'PENDING_FULFILLMENT',
  'READY_FOR_SHIPMENT',
  'PICKUP_REQUESTED',
  'PROCESSING',
  'DELIVERED',
  'RETURNED',
  'CANCELLED',
];

/**
 * Still being worked on: loaded whole, so tabs, search and bulk selection over
 * them are instant. The finished ones only grow, so they load a page at a time.
 */
export const ACTIVE_ORDER_STATUSES: OrderStatus[] = ORDER_STATUS_SEQUENCE.slice(0, 4);
export const FINISHED_ORDER_STATUSES: OrderStatus[] = ORDER_STATUS_SEQUENCE.slice(4);
/** Finished orders per page, and the most search results shown. */
export const ORDERS_PAGE = 50;

/** Position in the pipeline, for comparators. */
export function orderStatusRank(status: OrderStatus): number {
  const index = ORDER_STATUS_SEQUENCE.indexOf(status);
  return index === -1 ? ORDER_STATUS_SEQUENCE.length : index;
}

/**
 * Tailwind badge classes per order status. Labels are translated at render
 * time via the `orderStatus` message namespace (e.g. `t('orderStatus.' + s)`).
 *
 * The two fulfillment stages read as "in the merchant's hands but progressing":
 * neutral slate for not-yet-started, blue while the parcel is packed and
 * waiting, then the existing amber once a courier is involved.
 */
export const ORDER_STATUS_CLASSES: Record<OrderStatus, string> = {
  PENDING_FULFILLMENT: 'bg-secondary text-muted-foreground border-border',
  READY_FOR_SHIPMENT:
    'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 border-blue-200 dark:border-blue-900/60',
  PICKUP_REQUESTED:
    'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-400 border-indigo-200 dark:border-indigo-900/60',
  PROCESSING:
    'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900/60',
  DELIVERED:
    'bg-green-50 dark:bg-green-950/40 text-green-800 dark:text-green-400 border-green-200 dark:border-green-900/60',
  RETURNED:
    'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 border-red-200 dark:border-red-900/60',
  CANCELLED: 'bg-muted text-muted-foreground border-border',
};

/** Returns the badge classes for a status, falling back to the pending style. */
export function orderStatusClasses(status: OrderStatus): string {
  return ORDER_STATUS_CLASSES[status] ?? ORDER_STATUS_CLASSES.PENDING_FULFILLMENT;
}

/** An AWB can be requested only while the order has no label yet. */
export function canGenerateAwb(status: OrderStatus): boolean {
  return status === 'PENDING_FULFILLMENT';
}

/** A pickup can be requested only once a label exists. Spec section 4.D. */
export function canRequestPickup(status: OrderStatus): boolean {
  return status === 'READY_FOR_SHIPMENT';
}

/** Labels stay printable after collection — reprints are routine. */
export function canPrintLabel(status: OrderStatus): boolean {
  return (
    status === 'READY_FOR_SHIPMENT' ||
    status === 'PICKUP_REQUESTED' ||
    status === 'PROCESSING'
  );
}

/** Cancellable while the parcel is still with the merchant. */
export function canCancel(status: OrderStatus): boolean {
  return status === 'PENDING_FULFILLMENT' || status === 'READY_FOR_SHIPMENT';
}

/** Tracking only means something once a courier is carrying the parcel. */
export function canTrack(status: OrderStatus): boolean {
  return status === 'PICKUP_REQUESTED' || status === 'PROCESSING';
}

/** Can be handed to a carrier by hand, with or without a label. */
export function canShip(status: OrderStatus): boolean {
  return (
    status === 'PENDING_FULFILLMENT' ||
    status === 'READY_FOR_SHIPMENT' ||
    status === 'PICKUP_REQUESTED'
  );
}

/** Only a parcel in transit can be marked delivered or returned. */
export function canSettle(status: OrderStatus): boolean {
  return status === 'PROCESSING';
}

/**
 * Days an order may sit in an active status before it needs a look. A parcel
 * gets longer with the carrier than one waiting to be packed.
 */
export const STALE_AFTER_DAYS: Partial<Record<OrderStatus, number>> = {
  PENDING_FULFILLMENT: 2,
  READY_FOR_SHIPMENT: 2,
  PICKUP_REQUESTED: 2,
  PROCESSING: 5,
};

const HOUR = 3_600_000;

/** Whole hours since the status changed. `now` comes from the server render, so server and browser agree. */
export function hoursInStatus(statusChangedAt: string, now: number): number {
  return Math.max(0, Math.floor((now - Date.parse(statusChangedAt)) / HOUR));
}

export function isStale(order: { status: OrderStatus; statusChangedAt: string }, now: number): boolean {
  const limit = STALE_AFTER_DAYS[order.status];
  return limit !== undefined && hoursInStatus(order.statusChangedAt, now) >= limit * 24;
}

/** A customer who sent a parcel back before: confirm before shipping again. */
export function hasReturns(order: { customer: { returned: number } }): boolean {
  return order.customer.returned > 0;
}

/** Active orders that are stuck, or for a customer who returned before: the "Attention" tab. */
export function needsAttention(
  order: { status: OrderStatus; statusChangedAt: string; customer: { returned: number } },
  now: number,
): boolean {
  return ACTIVE_ORDER_STATUSES.includes(order.status) && (isStale(order, now) || hasReturns(order));
}
