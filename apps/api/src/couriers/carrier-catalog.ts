import { BadRequestException } from '@nestjs/common';
import { Courier, type CourierAccount } from '@mnadhem/database';

/** Carriers with an API. Each one also needs a provider: `CourierRegistryService` will not compile without it. */
export type AutomaticCourier = 'ARAMEX' | 'COLISSIMO' | 'FIRST_DELIVERY' | 'X_DELIVERY';

/**
 * One value a merchant gives us to connect a carrier. `label` and `hint` name a text in
 * the web app's `settings` messages, and `error` one in its `errors` messages.
 */
export interface CarrierField {
  key: string;
  /** Where it is stored. Secrets go to a `*Cipher` column. */
  column: keyof CourierAccount;
  label: string;
  hint?: string;
  type?: 'boolean';
  /** Encrypted, never sent back, and shown as a password. */
  secret?: true;
  /** Labels cannot be created without it. */
  required?: true;
  /** Has a sensible default, so it waits under "Advanced". */
  advanced?: true;
  default?: string | boolean;
  length?: { min: number; max: number; error: string };
}

export interface CarrierDefinition {
  courier: Courier;
  name: string;
  /** Public page for one parcel, with `{number}` where its number goes; null when there is none. */
  trackingUrl: string | null;
}

export interface AutomaticCarrier extends CarrierDefinition {
  courier: AutomaticCourier;
  /** The carrier's own page for requesting a pickup, or null when its API books one. */
  pickupUrl: string | null;
  /** The carrier's own page for printing labels, or null when it gives us them. */
  labelUrl: string | null;
  /** Labels print the workspace's pickup address, so it must be filled in. */
  needsPickupAddress: boolean;
  hint: string;
  advancedHint?: string;
  fields: CarrierField[];
}

/**
 * Every carrier we offer ready-made. The web app reads them from the API and never
 * knows one by name, so a carrier without an API is one line in `BY_HAND`.
 * Its logo is optional: see `LOGOS` in the web app's `carrier-mark.tsx`.
 */
export const AUTOMATIC_CARRIERS: Record<AutomaticCourier, AutomaticCarrier> = {
  ARAMEX: {
    courier: Courier.ARAMEX,
    name: 'Aramex',
    trackingUrl: 'https://www.aramex.com/track/results?ShipmentNumber={number}',
    pickupUrl: null,
    labelUrl: null,
    needsPickupAddress: true,
    hint: 'aramexCredentialsHint',
    advancedHint: 'shippingDefaultsWarning',
    fields: [
      { key: 'username', column: 'username', label: 'aramexUsername', required: true },
      { key: 'password', column: 'passwordCipher', label: 'aramexPassword', secret: true, required: true },
      { key: 'accountNumber', column: 'accountNumber', label: 'aramexAccountNumber', required: true },
      { key: 'accountPin', column: 'accountPinCipher', label: 'aramexAccountPin', secret: true, required: true },
      { key: 'testMode', column: 'testMode', label: 'aramexTestMode', hint: 'aramexTestModeHint', type: 'boolean', advanced: true, default: true },
      { key: 'accountEntity', column: 'accountEntity', label: 'aramexEntity', advanced: true, default: 'TUN', length: { min: 1, max: 3, error: 'ARAMEX_ENTITY_INVALID' } },
      { key: 'accountCountryCode', column: 'accountCountryCode', label: 'aramexCountryCode', advanced: true, default: 'TN', length: { min: 2, max: 2, error: 'ARAMEX_COUNTRY_INVALID' } },
      { key: 'productGroup', column: 'productGroup', label: 'aramexProductGroup', advanced: true, default: 'EXP', length: { min: 1, max: 3, error: 'ARAMEX_PRODUCT_GROUP_INVALID' } },
      { key: 'productType', column: 'productType', label: 'aramexProductType', advanced: true, default: 'PPX', length: { min: 1, max: 3, error: 'ARAMEX_PRODUCT_TYPE_INVALID' } },
      { key: 'codCurrency', column: 'codCurrency', label: 'aramexCodCurrency', advanced: true, default: 'TND', length: { min: 3, max: 3, error: 'ARAMEX_CURRENCY_INVALID' } },
      { key: 'version', column: 'version', label: 'aramexVersion', advanced: true, default: 'v1', length: { min: 1, max: 4, error: 'ARAMEX_VERSION_INVALID' } },
      { key: 'webhookSecret', column: 'webhookSecretCipher', label: 'webhookSecret', secret: true, advanced: true },
    ],
  },
  COLISSIMO: {
    courier: Courier.COLISSIMO,
    name: 'Colissimo',
    // It publishes no tracking page to link to.
    trackingUrl: null,
    pickupUrl: 'https://colissimodelivery.tn/expediteur/manifeste.php',
    labelUrl: null,
    needsPickupAddress: false,
    hint: 'colissimoHint',
    fields: [
      { key: 'addToken', column: 'apiTokenCipher', label: 'colissimoAddToken', secret: true, required: true },
      { key: 'trackingToken', column: 'trackingTokenCipher', label: 'colissimoTrackingToken', secret: true, required: true },
    ],
  },
  FIRST_DELIVERY: {
    courier: Courier.FIRST_DELIVERY,
    name: 'First Delivery',
    trackingUrl: null,
    pickupUrl: null,
    labelUrl: null,
    needsPickupAddress: false,
    hint: 'firstDeliveryHint',
    fields: [{ key: 'token', column: 'apiTokenCipher', label: 'firstDeliveryToken', secret: true, required: true }],
  },
  X_DELIVERY: {
    courier: Courier.X_DELIVERY,
    name: 'X-Delivery',
    trackingUrl: null,
    pickupUrl: 'https://app.x-delivery.io/',
    labelUrl: 'https://app.x-delivery.io/',
    needsPickupAddress: false,
    hint: 'xDeliveryHint',
    fields: [
      { key: 'uniqueIdentifier', column: 'accountNumber', label: 'xDeliveryIdentifier', required: true },
      { key: 'apiKey', column: 'apiTokenCipher', label: 'xDeliveryApiKey', secret: true, required: true },
    ],
  },
};

const byHand = (name: string, trackingUrl: string | null = null): CarrierDefinition => ({
  courier: Courier.MANUAL,
  name,
  trackingUrl,
});

/** Null links were looked for on 2026-12-24 and not found: no page that takes the number in its address. */
export const BY_HAND: CarrierDefinition[] = [
  byHand('Navex', 'https://app.navex.tn/track.php?track={number}'),
  byHand('Intigo', 'https://intigo.net/?nid={number}'),
  byHand('Adex'),
  byHand('Best Delivery'),
  byHand('JAX'),
  byHand('Droppex'),
  byHand('Ciblex'),
];

export const AUTOMATIC_COURIERS = Object.keys(AUTOMATIC_CARRIERS) as AutomaticCourier[];

/** The carrier's definition, or undefined when it has no API. */
export const automaticCarrier = (courier: string): AutomaticCarrier | undefined =>
  AUTOMATIC_COURIERS.includes(courier as AutomaticCourier)
    ? AUTOMATIC_CARRIERS[courier as AutomaticCourier]
    : undefined;

export const pickupUrlFor = (courier: Courier): string | null => automaticCarrier(courier)?.pickupUrl ?? null;

export const labelUrlFor = (courier: Courier): string | null => automaticCarrier(courier)?.labelUrl ?? null;

export const isCarrier = (definition: CarrierDefinition, account: { courier: Courier; name: string }): boolean =>
  definition.courier === account.courier &&
  (definition.courier !== Courier.MANUAL || definition.name.toLowerCase() === account.name.trim().toLowerCase());

/** The public page for a parcel, or null when there is none. The merchant's own link wins over ours. */
export function trackingUrlFor(shipment: {
  trackingNumber: string | null;
  courier: Courier;
  courierAccount: Pick<CourierAccount, 'courier' | 'name' | 'trackingUrlTemplate'> | null;
}): string | null {
  const { trackingNumber, courierAccount: account } = shipment;
  if (!trackingNumber) return null;
  const template =
    account?.courier === Courier.MANUAL
      ? account.trackingUrlTemplate || BY_HAND.find((c) => isCarrier(c, account))?.trackingUrl
      : automaticCarrier(account?.courier ?? shipment.courier)?.trackingUrl;
  return template?.replaceAll('{number}', encodeURIComponent(trackingNumber)) ?? null;
}

/**
 * Checks what a merchant typed against the carrier's fields. Blank or missing means
 * "leave it as it is", so a field appears in the result only when it was filled in.
 */
export function readFields(fields: CarrierField[], body: Record<string, unknown>): Record<string, string | boolean> {
  const values: Record<string, string | boolean> = {};
  for (const field of fields) {
    const raw = body[field.key];
    if (raw === undefined || raw === null) continue;
    if (typeof raw !== (field.type ?? 'string')) throw invalid('VALIDATION_ERROR', field.key);
    if (typeof raw !== 'string') {
      values[field.key] = raw as boolean;
      continue;
    }
    const value = raw.trim();
    if (!value) continue;
    const { min, max, error } = field.length ?? { min: 1, max: 1000, error: 'VALIDATION_ERROR' };
    if (value.length < min || value.length > max) throw invalid(error, field.key);
    values[field.key] = value;
  }
  return values;
}

const invalid = (code: string, field: string) =>
  new BadRequestException({ code, message: `Invalid value for ${field}` });
