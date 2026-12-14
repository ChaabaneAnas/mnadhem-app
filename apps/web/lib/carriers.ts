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

/**
 * Tunisian delivery companies offered as shortcuts when adding a carrier. They only
 * fill in the name: each one is run by hand until it has a real integration.
 */
export const KNOWN_CARRIERS = [
  'First Delivery',
  'Navex',
  'Intigo',
  'X-Delivery',
  'Adex',
  'Best Delivery',
  'JAX',
  'Droppex',
  'Ciblex',
];
