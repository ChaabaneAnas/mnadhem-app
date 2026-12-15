import type { CourierAccount } from '@mnadhem/database';

/**
 * The vocabulary the fulfillment actions speak, kept separate from each carrier's
 * wire format so `OrderFulfillmentService` never sees a carrier's field name.
 *
 * Carriers are told apart by the `kind` of their credentials, and
 * `CourierRegistryService` dispatches on it — a switch over two providers is
 * clearer than an interface both must bend to (Colissimo has no pickup call).
 */

/** The parcel details a carrier needs to produce a label. */
export interface AwbRequest {
  reference: string;
  customerName: string;
  customerPhone: string;
  /** Governorate — maps to Aramex's Address.City. */
  wilaya: string;
  commune: string | null;
  address: string | null;
  /** Cash to collect on delivery. Zero means a prepaid parcel. */
  codAmount: number;
  items: { name: string; quantity: number }[];
  /**
   * The merchant's store name, set only for a fulfillment office's parcels:
   * the office's contract prints the office as sender, so this is how the
   * customer recognises who they bought from.
   */
  brand: string | null;
}

export interface AwbResult {
  /** The carrier's waybill / barcode. Stored as `Shipment.trackingNumber`. */
  awbNumber: string;
  /** Label bytes, when the carrier serves a PDF rather than only a page to open. */
  labelPdf: Buffer | null;
  labelPdfUrl: string | null;
}

export interface PickupResult {
  /** Aramex's pickup GUID. Null for a carrier that collects without a booking. */
  pickupReference: string | null;
  scheduledAt: Date | null;
}

/**
 * An account with its two secrets decrypted, as the provider needs them. The
 * ciphertext never leaves `CourierRegistryService`.
 */
export interface AramexCredentials {
  kind: 'ARAMEX';
  account: CourierAccount;
  password: string;
  accountPin: string;
}

/** Colissimo issues one token to create parcels and another to read their state. */
export interface ColissimoCredentials {
  kind: 'COLISSIMO';
  account: CourierAccount;
  addToken: string;
  trackingToken: string;
}

export type CarrierCredentials = AramexCredentials | ColissimoCredentials;
