import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { OrderStatus } from '@mnadhem/database';
import type { WebhookEventType } from '../../webhooks/interfaces/courier-webhook-payload.interface';
import { CourierApiError, courierFetch, fetchLabelPdf } from '../courier-http';
import type {
  AwbRequest,
  AwbResult,
  CarrierCredentials,
  CarrierProvider,
  ParcelState,
  PickupResult,
} from '../carrier.types';
import { foldText, parcelDescription, pieceCount, tunisianPhone } from '../parcel-text';

/**
 * First Delivery Group, from https://www.firstdeliverygroup.com/api/v2/documentation
 * (v2.5.2, read 2026-12-24). One bearer token per merchant, no webhooks.
 *
 * Written from the docs alone: no call has been made with a real token yet.
 */
const BASE_URL = 'https://www.firstdeliverygroup.com/api/v2';

/** Their documented limit on `prix`, delivery fees included. */
const MAX_COD = 999;

/** `/etat` takes one request per second per merchant; the extra covers network jitter. */
const STATE_INTERVAL_MS = 1_100;

const AREAS_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Only the states whose meaning is clear. Left out, so they move nothing: every return
 * still travelling, "Retour reçu" (received by whom is not said), "Echange", "A vérifier".
 */
const STATE_EVENTS: Record<string, WebhookEventType> = {
  'enleve': 'IN_TRANSIT',
  'en cours': 'IN_TRANSIT',
  'au magasin': 'IN_TRANSIT',
  'livre': 'DELIVERED',
  'rtn definitif': 'RETURNED',
  'retour definitif': 'RETURNED',
};

/**
 * "En attente" is left out: if a parcel still reports it after we booked its pickup,
 * the order would go back to ready and the merchant would book a second visit.
 */
const PICKUP_STATES: Record<string, OrderStatus> = {
  "demande d'enlevement": OrderStatus.PICKUP_REQUESTED,
  "demande d'enlevement assignee": OrderStatus.PICKUP_REQUESTED,
  "en cours d'enlevement": OrderStatus.PICKUP_REQUESTED,
  "demande d'enlevement annule": OrderStatus.READY_FOR_SHIPMENT,
  "demande d'enlevement annulee": OrderStatus.READY_FOR_SHIPMENT,
};

export interface Locality {
  locality_id: number;
  locality_name: string;
  delegation_name: string;
  governorate_name: string;
}

interface Reply<T> {
  isError?: boolean;
  message?: string;
  result?: T | null;
}

export function firstDeliveryState(state: string): ParcelState {
  const folded = foldText(state);
  return {
    etat: state,
    motif: '',
    event: STATE_EVENTS[folded] ?? null,
    pickupStatus: PICKUP_STATES[folded] ?? null,
    deleted: folded === 'supprime',
  };
}

/** Governorates are written with and without the article: "Kef", "Le Kef", "La Manouba", "Mannouba". */
const governorateKey = (name: string) => foldText(name).replace(/^(le|la) /, '').replace('nn', 'n');

/** A governorate's areas with the name we show for each: its delegation is added when two share a name. */
export function areasIn(localities: Locality[], governorate: string): { label: string; locality: Locality }[] {
  const here = localities.filter((l) => governorateKey(l.governorate_name) === governorateKey(governorate));
  const uses = new Map<string, number>();
  for (const l of here) uses.set(foldText(l.locality_name), (uses.get(foldText(l.locality_name)) ?? 0) + 1);
  return here.map((locality) => ({
    label:
      uses.get(foldText(locality.locality_name))! > 1
        ? `${locality.locality_name} (${locality.delegation_name})`
        : locality.locality_name,
    locality,
  }));
}

/** The one area an order means, or null when it is unknown or could be several: never a guess. */
export function findLocality(localities: Locality[], governorate: string, commune: string | null): Locality | null {
  const wanted = foldText(commune ?? '');
  if (!wanted) return null;
  const areas = areasIn(localities, governorate);
  const named = areas.filter((area) => foldText(area.label) === wanted);
  // Listed twice under one delegation is the same place, so the first will do.
  if (named.length > 0) return named[0]!.locality;
  const matches = areas.filter((area) => foldText(area.locality.delegation_name) === wanted);
  return matches.length === 1 ? matches[0]!.locality : null;
}

/** Whether the request may have gone through: no answer, an unreadable one, or their server failing. */
function isUnclear(err: CourierApiError): boolean {
  const { code } = err.getResponse() as { code: string };
  return code === 'COURIER_UNREACHABLE' || code === 'COURIER_BAD_RESPONSE' || /^Carrier returned 5/.test(err.detail);
}

@Injectable()
export class FirstDeliveryProvider implements CarrierProvider {
  private readonly logger = new Logger(FirstDeliveryProvider.name);

  /** The same list for every merchant, so one copy serves all. */
  private areas: { list: Locality[]; readAt: number } | null = null;

  /** When each account may next call `/etat`. */
  private readonly nextStateCall = new Map<string, number>();

  readonly rateLimited = true;

  private async call<T>(method: string, path: string, creds: CarrierCredentials, body?: unknown): Promise<T> {
    const base = process.env['FIRST_DELIVERY_BASE_URL'] ?? BASE_URL;
    const reply = (await courierFetch({
      url: `${base.replace(/\/+$/, '')}/${path}`,
      method,
      headers: { Authorization: `Bearer ${creds.secrets['token']!}` },
      body,
    })) as Reply<T> | null;
    if (!reply || reply.isError || reply.result === undefined || reply.result === null) {
      throw new CourierApiError(
        `First Delivery refused the request: ${reply?.message || 'no reason given'}`,
        reply?.isError ? 'COURIER_API_ERROR' : 'COURIER_BAD_RESPONSE',
      );
    }
    return reply.result;
  }

  private async readLocalities(creds: CarrierCredentials): Promise<Locality[]> {
    const list = await this.call<Locality[]>('GET', 'localities', creds);
    if (!Array.isArray(list) || list.length === 0) {
      throw new CourierApiError('First Delivery returned no delivery areas.', 'COURIER_BAD_RESPONSE');
    }
    this.areas = { list, readAt: Date.now() };
    return list;
  }

  private async localities(creds: CarrierCredentials): Promise<Locality[]> {
    if (this.areas && Date.now() - this.areas.readAt < AREAS_TTL_MS) return this.areas.list;
    return this.readLocalities(creds);
  }

  /** Reads the areas with this token, never from the copy we keep: it creates nothing. */
  async testConnection(creds: CarrierCredentials): Promise<void> {
    await this.readLocalities(creds);
  }

  async listAreas(governorate: string, creds: CarrierCredentials): Promise<string[]> {
    return areasIn(await this.localities(creds), governorate).map((area) => area.label);
  }

  async generateAwb(request: AwbRequest, creds: CarrierCredentials): Promise<AwbResult> {
    const phone = tunisianPhone(request.customerPhone);
    if (!phone) {
      throw new BadRequestException({
        code: 'PHONE_NOT_8_DIGITS',
        message: 'First Delivery needs a phone number of exactly 8 digits.',
      });
    }
    if (request.codAmount > MAX_COD) {
      throw new BadRequestException({
        code: 'COD_ABOVE_CARRIER_LIMIT',
        message: `First Delivery collects at most ${MAX_COD} DT per parcel.`,
      });
    }
    const locality = findLocality(await this.localities(creds), request.wilaya, request.commune);
    if (!locality) {
      throw new BadRequestException({
        code: 'AREA_NOT_RECOGNISED',
        message: 'The delivery area is not in First Delivery’s list.',
      });
    }

    let created: { barCode?: string | number; link?: string };
    try {
      created = await this.call('POST', 'create', creds, {
        Client: {
          nom: request.customerName,
          locality_id: locality.locality_id,
          gouvernerat: locality.governorate_name,
          ville: locality.delegation_name,
          adresse: request.address?.trim() || locality.locality_name,
          telephone: phone,
          telephone2: '',
        },
        Produit: {
          prix: request.codAmount,
          designation: parcelDescription(request),
          nombreArticle: pieceCount(request),
          // Their API cannot search by reference, so this is how a parcel is matched by hand.
          commentaire: `Ref ${request.reference}`,
          article: '',
          nombreEchange: 0,
        },
      });
    } catch (err) {
      // No usable reply does not mean no parcel, and trying again would create a second one.
      if (err instanceof CourierApiError && isUnclear(err)) {
        this.logger.error(`First Delivery gave no clear reply for ${request.reference}; the parcel may exist there`);
        throw new CourierApiError('First Delivery did not confirm the parcel.', 'PARCEL_NOT_CONFIRMED');
      }
      throw err;
    }

    if (!created.barCode) {
      throw new CourierApiError('First Delivery returned no barcode.', 'PARCEL_NOT_CONFIRMED');
    }
    const link = created.link?.startsWith('https://') ? created.link : null;
    // The docs do not say whether the link opens a PDF or a page to print.
    const file = link ? await fetchLabelPdf(link) : null;
    return {
      awbNumber: String(created.barCode),
      labelPdf: file?.subarray(0, 5).toString('latin1') === '%PDF-' ? file : null,
      labelPdfUrl: link,
    };
  }

  async requestPickup(awbNumbers: string[], creds: CarrierCredentials): Promise<PickupResult> {
    const { pickup } = await this.call<{ pickup?: string | number }>('POST', 'pickup', creds, { barCodes: awbNumbers });
    if (!pickup) throw new CourierApiError('First Delivery returned no pickup number.', 'COURIER_BAD_RESPONSE');
    return { pickupReference: String(pickup), scheduledAt: null };
  }

  async fetchState(barcode: string, creds: CarrierCredentials): Promise<ParcelState> {
    const now = Date.now();
    const at = Math.max(now, this.nextStateCall.get(creds.account.id) ?? 0);
    this.nextStateCall.set(creds.account.id, at + STATE_INTERVAL_MS);
    if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));

    const { state } = await this.call<{ state?: string }>('POST', 'etat', creds, { barCode: barcode });
    if (!state) throw new CourierApiError(`First Delivery returned no state for parcel ${barcode}`, 'COURIER_BAD_RESPONSE');
    return firstDeliveryState(state);
  }
}
