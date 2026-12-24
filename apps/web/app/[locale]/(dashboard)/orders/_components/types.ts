import type { OrderStatus } from '@/lib/order-status';

export interface ShipmentInfo {
  trackingNumber: string | null;
  courier: string;
  courierAccount: { name: string } | null;
  status: string;
  /** Null when no carrier issued a label, so there is nothing to print. */
  awbGeneratedAt: string | null;
  /** The carrier's own page for requesting a pickup; null when its API books one. */
  pickupUrl: string | null;
  /** The carrier's own page for printing the label; null when we have it. */
  labelUrl: string | null;
  /** Public page for this parcel; null when the carrier has none. */
  trackingUrl: string | null;
}

export interface Order {
  id: string;
  reference: string;
  customerName: string;
  customerPhone: string;
  wilaya: string;
  /** Delegation within the governorate. */
  commune: string | null;
  address: string | null;
  codAmount: string | number;
  items: OrderLine[];
  status: OrderStatus;
  /** When the status last changed. */
  statusChangedAt: string;
  createdAt: string;
  updatedAt: string;
  shipment: ShipmentInfo | null;
  /** Every order with this phone in this store, this one included. */
  customer: CustomerHistory;
  /** The store the order belongs to; shown when the list spans several. */
  tenant: { id: string; name: string };
}

export interface CustomerHistory {
  orders: number;
  delivered: number;
  returned: number;
}

/** Everything about one order, for its details panel. */
export interface OrderDetail extends Omit<Order, 'shipment'> {
  shipment:
    | (Omit<ShipmentInfo, 'pickupUrl' | 'labelUrl'> & {
        pickupReference: string | null;
        pickupScheduledAt: string | null;
        collectedCash: string | number | null;
        remittedAt: string | null;
        createdAt: string;
      })
    | null;
  statusEvents: { from: OrderStatus | null; to: OrderStatus; createdAt: string }[];
  /** The customer's other orders in this store, newest first, at most 20. */
  otherOrders: { id: string; reference: string; status: OrderStatus; codAmount: string | number; createdAt: string }[];
}

/** One line of an order, as the list shows it. */
export interface OrderLine {
  variantId: string;
  quantity: number;
  /** What it was sold at, whatever the product costs today. */
  unitPrice: string | number;
  variant: { name: string; sku: string | null; product: { name: string } };
}

/** How many orders one store has in one status. */
export interface OrderCount {
  storeId: string;
  status: OrderStatus;
  count: number;
}

/** A dialog acting on one or more orders. */
export type OrderDialog =
  | { type: 'ship'; orders: Order[] }
  | { type: 'edit'; order: Order }
  | { type: 'DELIVERED' | 'RETURNED'; orders: Order[] };

export interface PickerVariant {
  id: string;
  name: string;
  sku: string | null;
  price: number;
  stockAvailable: number;
  productName: string;
  /** An order's items all come from one store; the order goes to that store. */
  storeId: string;
}

export interface LineItem {
  variantId: string;
  productName: string;
  variantName: string;
  sku: string | null;
  price: number;
  quantity: number;
}

/** Columns the table can be sorted by. */
export type SortKey = 'createdAt' | 'codAmount' | 'customerName' | 'status';
export type SortDirection = 'asc' | 'desc';

export interface SortState {
  key: SortKey;
  direction: SortDirection;
}
