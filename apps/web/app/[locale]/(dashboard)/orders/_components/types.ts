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
  wilaya: string;
  codAmount: string | number;
  status: OrderStatus;
  createdAt: string;
  shipment: ShipmentInfo | null;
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
