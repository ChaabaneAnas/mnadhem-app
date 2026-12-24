/** A carrier the store has set up, as `GET /couriers` returns it. */
export interface Carrier {
  id: string;
  name: string;
  /** `MANUAL` when the merchant moves its orders by hand; otherwise the integration. */
  courier: string;
  enabled: boolean;
  trackingUrlTemplate: string | null;
  lastTestOk: boolean | null;
}

export const isManual = (carrier: Carrier) => carrier.courier === 'MANUAL';

/** The carrier's name, falling back to its type for shipments older than carrier accounts. */
export const shipmentCarrier = (
  shipment: { courier: string; courierAccount: { name: string } | null } | null,
) => shipment?.courierAccount?.name ?? shipment?.courier ?? '—';

/** One value the merchant gives to connect a carrier; its texts are message keys. */
export interface CarrierFieldInfo {
  key: string;
  label: string;
  hint: string | null;
  type: 'text' | 'boolean';
  secret: boolean;
  required: boolean;
  advanced: boolean;
  length: { min: number; max: number; error: string } | null;
  /** Null for a secret: the API never returns one. */
  value: string | boolean | null;
  stored: boolean;
}

export interface CarrierConnection {
  hint: string;
  advancedHint: string | null;
  /** Where pickups are requested; null when the API books them. */
  pickupUrl: string | null;
  /** Where labels are printed; null when Mnadhem prints them. */
  labelUrl: string | null;
  needsPickupAddress: boolean;
  webhookPath: string | null;
  lastTestError: string | null;
  fields: CarrierFieldInfo[];
}

/** A ready-made carrier, as `GET /couriers/catalog` returns it. */
export interface CatalogCarrier {
  courier: string;
  name: string;
  trackingUrl: string | null;
  account: Carrier | null;
  /** Null when its orders are updated by hand. */
  connection: CarrierConnection | null;
}
