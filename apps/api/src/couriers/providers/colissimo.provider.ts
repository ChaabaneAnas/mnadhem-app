import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { OrderStatus } from '@mnadhem/database';
import type { WebhookEventType } from '../../webhooks/interfaces/courier-webhook-payload.interface';
import { CourierApiError, courierFetch } from '../courier-http';
import type { AwbRequest, AwbResult, CarrierCredentials, CarrierProvider, ParcelState } from '../carrier.types';
import { foldText, parcelDescription, pieceCount, tunisianPhone } from '../parcel-text';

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
 * `Supprime` is not an event either: see `ParcelState.deleted`. The PDF lists the names without defining them, so this is a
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

export function colissimoEvent(etat: string): WebhookEventType | null {
  return STATE_EVENTS[foldText(etat)] ?? null;
}

export function colissimoPickupStatus(etat: string): OrderStatus | null {
  return PICKUP_STATES[foldText(etat)] ?? null;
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
    const tel = tunisianPhone(request.customerPhone);
    if (!tel) {
      throw new BadRequestException({
        code: 'PHONE_NOT_8_DIGITS',
        message: 'Colissimo needs a phone number of exactly 8 digits.',
      });
    }

    const city = request.commune?.trim() || request.wilaya;

    const reply = await this.call('post.php', {
      token: creds.secrets['addToken']!,
      nom: request.customerName,
      gouvernerat: GOVERNORATE_ALIASES[request.wilaya] ?? request.wilaya,
      ville: city,
      adresse: request.address?.trim() || city,
      tel,
      tel2: '',
      designation: parcelDescription(request),
      prix: String(request.codAmount),
      nb_article: String(pieceCount(request)),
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

  async fetchState(barcode: string, creds: CarrierCredentials): Promise<ParcelState> {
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
      deleted: foldText(reply.etat) === 'supprime',
    };
  }
}
