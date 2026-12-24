import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { OrderStatus } from '@mnadhem/database';
import type { WebhookEventType } from '../../webhooks/interfaces/courier-webhook-payload.interface';
import { CourierApiError, courierFetch } from '../courier-http';
import type { AwbRequest, AwbResult, CarrierCredentials, CarrierProvider } from '../carrier.types';

/**
 * Colissimo Tunisia (colissimodelivery.tn), from the merchant API PDF in
 * docs/documentation.pdf.
 *
 * Two form-data endpoints: `post.php` creates a parcel, `etat.php` reads one
 * parcel's state. There is no pickup, cancel or webhook API: the merchant asks
 * for a pickup by validating a manifest on their site, a parcel is deleted from
 * their dashboard, and statuses are polled.
 *
 * Every reply is HTTP 200; success is `status: 1`. Observed on 2026-12-15:
 * a bad tracking token answers `{status: 0, status_message: "Authentification
 * échouée, token invalide."}`, while a bad add token answers an empty body.
 */

const BASE_URL = 'https://colissimodelivery.tn/api/v1';

/**
 * `gouvernerat` must match Colissimo's list exactly. Ours (the order form's)
 * already agree except for these two.
 */
const GOVERNORATE_ALIASES: Record<string, string> = {
  Kef: 'LE Kef',
  Manouba: 'Mannouba',
};

/**
 * Colissimo states, accent- and case-folded, to our events. A state left out
 * moves no stock: pre-pickup stages (see `PICKUP_STATES`), returns still travelling back (stock only
 * becomes sellable once the return has arrived), `Echange`, `Inconnu`.
 * `Supprime` is not an event either: see `ColissimoState.deleted`. The PDF lists the names without defining them, so this is a
 * reading of the French and needs confirming against real parcels.
 */
const STATE_EVENTS: Record<string, WebhookEventType> = {
  'enleve': 'IN_TRANSIT',
  'au depot': 'IN_TRANSIT',
  'en cours': 'IN_TRANSIT',
  'a verifier': 'IN_TRANSIT',
  'livre': 'DELIVERED',
  'livre paye': 'DELIVERED',
  'retour definitif': 'RETURNED',
  'retour recu paye': 'RETURNED',
};

/**
 * Before collection, whether the merchant has asked for a pickup. "A enlever" as
 * the state after a validated manifest is a reading of their dashboard, not documented.
 */
const PICKUP_STATES: Record<string, OrderStatus> = {
  'en attente': OrderStatus.READY_FOR_SHIPMENT,
  'a enlever': OrderStatus.PICKUP_REQUESTED,
};

interface ColissimoReply {
  status?: number | string;
  status_message?: string;
  lien?: string;
  lien_zebra?: string;
  etat?: string;
  motif?: string;
}

export interface ColissimoState {
  /** Colissimo's own label, e.g. "En attente". */
  etat: string;
  motif: string;
  /** Null when the state should change nothing on our side. */
  event: WebhookEventType | null;
  /** Where the order stands while the parcel waits for collection; null once it is past that. */
  pickupStatus: OrderStatus | null;
  /** The merchant deleted the parcel in Colissimo's dashboard; its barcode is dead. */
  deleted: boolean;
}

/** "Livré " → "livre", so the map survives accents or stray spacing in replies. */
export function foldState(etat: string): string {
  return etat
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function colissimoEvent(etat: string): WebhookEventType | null {
  return STATE_EVENTS[foldState(etat)] ?? null;
}

export function colissimoPickupStatus(etat: string): OrderStatus | null {
  return PICKUP_STATES[foldState(etat)] ?? null;
}

/**
 * Colissimo wants exactly 8 digits. Accepts the usual ways a Tunisian number is
 * typed (spaces, dashes, a +216 / 00216 prefix); null when it cannot be one.
 */
export function colissimoPhone(phone: string): string | null {
  const digits = phone.replace(/\D/g, '').replace(/^(00)?216(?=\d{8}$)/, '');
  return /^\d{8}$/.test(digits) ? digits : null;
}

@Injectable()
export class ColissimoProvider implements CarrierProvider {
  private readonly logger = new Logger(ColissimoProvider.name);

  /** `COLISSIMO_BASE_URL` points the API at a local stub, as `ARAMEX_BASE_URL` does. */
  private url(endpoint: string): string {
    const base = process.env['COLISSIMO_BASE_URL'] ?? BASE_URL;
    return `${base.replace(/\/+$/, '')}/${endpoint}`;
  }

  private async call(endpoint: string, form: Record<string, string>): Promise<ColissimoReply> {
    return (await courierFetch({ url: this.url(endpoint), method: 'POST', form })) as ColissimoReply;
  }

  private ok(reply: ColissimoReply): boolean {
    return Number(reply.status) === 1;
  }

  /**
   * Checks the tracking token with a lookup for a parcel that cannot exist, which
   * creates nothing. The add token cannot be checked without creating a real
   * parcel, so a wrong one only shows up on the first label.
   */
  async testConnection(creds: CarrierCredentials): Promise<void> {
    const reply = await this.call('etat.php', { token: creds.secrets['trackingToken']!, code: '0' });
    if (this.ok(reply)) return;

    const message = reply.status_message ?? '';
    if (/token/i.test(message)) {
      throw new CourierApiError(`Colissimo rejected the tracking token: ${message}`, 'COURIER_AUTH_REJECTED');
    }
    // Any other refusal is about the made-up parcel, so the token was accepted.
  }

  async generateAwb(request: AwbRequest, creds: CarrierCredentials): Promise<AwbResult> {
    const tel = colissimoPhone(request.customerPhone);
    if (!tel) {
      throw new BadRequestException({
        code: 'PHONE_NOT_8_DIGITS',
        message: 'Colissimo needs a phone number of exactly 8 digits.',
      });
    }

    const pieces = request.items.reduce((sum, item) => sum + item.quantity, 0) || 1;
    const city = request.commune?.trim() || request.wilaya;

    const reply = await this.call('post.php', {
      token: creds.secrets['addToken']!,
      nom: request.customerName,
      gouvernerat: GOVERNORATE_ALIASES[request.wilaya] ?? request.wilaya,
      ville: city,
      adresse: request.address?.trim() || city,
      tel,
      tel2: '',
      // An office prints as sender; the store name in front tells the customer whose parcel it is.
      designation: [request.brand, request.items.map((i) => `${i.quantity}x ${i.name}`).join(', ') || 'Articles']
        .filter(Boolean)
        .join(' · ')
        .slice(0, 200),
      prix: String(request.codAmount),
      nb_article: String(pieces),
      // There is no cancel or lookup-by-reference call, so the reference on the
      // delivery note is how a parcel gets matched by hand.
      msg: `Ref ${request.reference}`,
      echange: 'non',
      article: '',
      nb_echange: '0',
      ouvrir: '1',
      fragile: '0',
      mode_paiement: '1',
      type_colis: '1',
    });

    if (!this.ok(reply)) {
      const detail = reply.status_message || 'empty reply, which is how it answers a wrong add token';
      this.logger.warn(`Colissimo refused parcel ${request.reference}: ${detail}`);
      throw new CourierApiError(`Colissimo refused the parcel: ${detail}`);
    }

    const barcode = reply.status_message?.trim();
    if (!barcode) {
      throw new CourierApiError('Colissimo accepted the parcel but returned no barcode.', 'COURIER_BAD_RESPONSE');
    }

    // `lien` is an HTML delivery note to print from the browser, not a PDF, so
    // there are no bytes to store.
    return { awbNumber: barcode, labelPdf: null, labelPdfUrl: reply.lien ?? null };
  }

  async fetchState(barcode: string, creds: CarrierCredentials): Promise<ColissimoState> {
    const reply = await this.call('etat.php', { token: creds.secrets['trackingToken']!, code: barcode });
    if (!this.ok(reply) || !reply.etat) {
      throw new CourierApiError(
        `Colissimo could not read parcel ${barcode}: ${reply.status_message || 'no state returned'}`,
      );
    }
    return {
      etat: reply.etat,
      motif: reply.motif ?? '',
      event: colissimoEvent(reply.etat),
      pickupStatus: colissimoPickupStatus(reply.etat),
      deleted: foldState(reply.etat) === 'supprime',
    };
  }
}
