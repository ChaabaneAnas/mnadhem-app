import type { CourierAccount, Prisma } from '@mnadhem/database';

/** The workspace's pickup address: Aramex's Shipper on every shipment and pickup. */
export const PICKUP_SELECT = {
  pickupCompany: true,
  pickupContactName: true,
  pickupPhone: true,
  pickupCellPhone: true,
  pickupEmail: true,
  pickupLine1: true,
  pickupCity: true,
  pickupStateCode: true,
  pickupPostCode: true,
  pickupCountryCode: true,
} as const satisfies Prisma.WorkspaceSelect;

export type PickupAddress = Prisma.WorkspaceGetPayload<{ select: typeof PICKUP_SELECT }>;

/** An account loaded with its workspace's pickup address, as `credentialsFor` takes it. */
export type AccountWithPickup = CourierAccount & { workspace: PickupAddress };

/** The Prisma `include` that produces an `AccountWithPickup`. */
export const WITH_PICKUP = { workspace: { select: PICKUP_SELECT } } as const;

/**
 * The vocabulary the fulfillment actions speak, kept separate from each carrier's
 * wire format so `OrderFulfillmentService` never sees a carrier's field name.
 *
 * Every carrier with an API implements `CarrierProvider`; `CourierRegistryService`
 * finds the right one, so nothing else asks which carrier it is dealing with.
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
  /** Aramex's pickup GUID. */
  pickupReference: string;
  scheduledAt: Date | null;
}

/**
 * An account with its required secrets decrypted, keyed as in the carrier catalog.
 * `CourierRegistryService` builds it only when every required field is present,
 * and the ciphertext never leaves there.
 */
export interface CarrierCredentials {
  account: CourierAccount;
  pickup: PickupAddress;
  secrets: Record<string, string>;
}

/** What a carrier with an API can do. */
export interface CarrierProvider {
  /** Resolves when the carrier accepts the credentials, and throws its reason otherwise. */
  testConnection(creds: CarrierCredentials): Promise<void>;
  generateAwb(request: AwbRequest, creds: CarrierCredentials): Promise<AwbResult>;
  /** Left out when the merchant requests pickups on the carrier's own site (`pickupUrl`). */
  requestPickup?(awbNumbers: string[], creds: CarrierCredentials): Promise<PickupResult>;
}
