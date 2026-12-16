import type { OrderStatus } from '@/lib/order-status';

export interface ShipmentInfo {
  trackingNumber: string | null;
  courier: string;
  courierAccount: { name: string } | null;
  status: string;
  /** Null when no carrier issued a label, so there is nothing to print. */
  awbGeneratedAt: string | null;
}

export interface Order {
  id: string;
  reference: string;
  customerName: string;
  customerPhone: string;
  wilaya: string;
  /** Delegation within the governorate. */
  commune: string | null;
  codAmount: string | number;
  items: OrderLine[];
  status: OrderStatus;
  createdAt: string;
  shipment: ShipmentInfo | null;
  /** The store the order belongs to; shown when the list spans several. */
  tenant: { id: string; name: string };
}

/** One line of an order, as the list shows it. */
export interface OrderLine {
  quantity: number;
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
