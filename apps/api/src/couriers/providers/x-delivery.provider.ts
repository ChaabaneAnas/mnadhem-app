import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { OrderStatus } from '@mnadhem/database';
import type { WebhookEventType } from '../../webhooks/interfaces/courier-webhook-payload.interface';
import { CourierApiError, courierFetch, mayHaveGoneThrough } from '../courier-http';
import type { AwbRequest, AwbResult, CarrierCredentials, CarrierProvider, ParcelState } from '../carrier.types';
import { foldText, governorateKey, parcelDescription, pieceCount, tunisianPhone } from '../parcel-text';
import { X_DELIVERY_AREAS } from './x-delivery-areas';

/**
 * X-Delivery, from https://x-delivery.io/api-documentation (read 2026-12-24).
 *
 * Creates parcels and reads their states. It documents no label and no pickup call, so both
 * happen on its site. It can send webhooks, but its support sets them up per merchant, so
 * states are polled.
 *
 * Written from the docs alone: no call has been made with a real key yet.
 */
const BASE_URL = 'https://app.x-delivery.io/api/company';

/** Returns still travelling back are left out, so they move nothing. */
const STATE_EVENTS: Record<string, WebhookEventType> = {
  COLLECTED: 'IN_TRANSIT',
  ARRIVED_AT_DEPOT: 'IN_TRANSIT',
  OUT_FOR_DELIVERY: 'IN_TRANSIT',
  DELIVERED: 'DELIVERED',
  DELIVERED_PAID: 'DELIVERED',
  RETURNED_TO_SENDER: 'RETURNED',
};

/** "En attente", then "À enlever" once a pickup is asked for on their site: a reading of the names. */
const PICKUP_STATES: Record<string, OrderStatus> = {
  CREATED: OrderStatus.READY_FOR_SHIPMENT,
  PENDING: OrderStatus.PICKUP_REQUESTED,
};

export const xDeliveryState = (status: string, motif = ''): ParcelState => ({
  etat: status,
  motif,
  event: STATE_EVENTS[status] ?? null,
  pickupStatus: PICKUP_STATES[status] ?? null,
  // No such state is documented, and a missing parcel is not proof of one.
  deleted: false,
});

const governorateOf = (name: string) =>
  Object.keys(X_DELIVERY_AREAS).find((governorate) => governorateKey(governorate) === governorateKey(name));

/** Their exact spelling of an order's governorate and delegation, or null when they have no such area. */
export function xDeliveryArea(wilaya: string, commune: string | null): { governorate: string; delegation: string } | null {
  const governorate = governorateOf(wilaya);
  const delegation = governorate && X_DELIVERY_AREAS[governorate]!.find((d) => foldText(d) === foldText(commune ?? ''));
  return governorate && delegation ? { governorate, delegation } : null;
}

@Injectable()
export class XDeliveryProvider implements CarrierProvider {
  private readonly logger = new Logger(XDeliveryProvider.name);

  private call(path: string, creds: CarrierCredentials, body: unknown): Promise<unknown> {
    const base = process.env['X_DELIVERY_BASE_URL'] ?? BASE_URL;
    return courierFetch({
      url: `${base.replace(/\/+$/, '')}/${path}`,
      method: 'POST',
      headers: { 'x-api-key': creds.secrets['apiKey']! },
      body,
    });
  }

  /**
   * Checks the key by asking about a parcel that cannot exist, which creates nothing. The
   * identifier is only sent when creating a parcel, so a wrong one shows up on the first.
   */
  async testConnection(creds: CarrierCredentials): Promise<void> {
    try {
      await this.call('parcels/status', creds, ['000000000000']);
    } catch (err) {
      // These are about the made-up parcel, so the key was accepted.
      if (err instanceof CourierApiError && /^Carrier returned (400|404)/.test(err.detail)) return;
      throw err;
    }
  }

  async listAreas(governorate: string): Promise<string[]> {
    return X_DELIVERY_AREAS[governorateOf(governorate) ?? ''] ?? [];
  }

  async generateAwb(request: AwbRequest, creds: CarrierCredentials): Promise<AwbResult> {
    const phone = tunisianPhone(request.customerPhone);
    if (!phone) {
      throw new BadRequestException({
        code: 'PHONE_NOT_8_DIGITS',
        message: 'X-Delivery needs a phone number of exactly 8 digits.',
      });
    }
    const area = xDeliveryArea(request.wilaya, request.commune);
    if (!area) {
      throw new BadRequestException({
        code: 'AREA_NOT_RECOGNISED',
        message: "The delivery area is not in X-Delivery's list.",
      });
    }

    let barcode: string | number | undefined;
    try {
      // Every value is a string, numbers and booleans included: their docs say so.
      const reply = (await this.call('add-parcel', creds, {
        uniqueIdentifier: creds.account.accountNumber,
        address: request.address?.trim() || area.delegation,
        customerName: request.customerName,
        customerPhone1: phone,
        governorateName: area.governorate,
        delegationName: area.delegation,
        exchange: 'false',
        price: String(request.codAmount),
        designation: parcelDescription(request),
        quantity: String(pieceCount(request)),
        // Their API cannot search by reference, so this is how a parcel is matched by hand.
        comment: `Ref ${request.reference}`,
      })) as { barcode?: string | number } | null;
      barcode = reply?.barcode;
    } catch (err) {
      if (!mayHaveGoneThrough(err)) throw err;
    }
    if (!barcode) {
      // The parcel may exist, and trying again would create a second one.
      this.logger.error(`X-Delivery gave no clear reply for ${request.reference}; the parcel may exist there`);
      throw new CourierApiError('X-Delivery did not confirm the parcel.', 'PARCEL_NOT_CONFIRMED');
    }
    return { awbNumber: String(barcode), labelPdf: null, labelPdfUrl: null };
  }

  async fetchState(barcode: string, creds: CarrierCredentials): Promise<ParcelState> {
    const reply = await this.call('parcels/status', creds, [barcode]);
    const parcels = (Array.isArray(reply) ? reply : []) as { barcode?: string | number; status?: string; motif?: string }[];
    const parcel = parcels.find((p) => String(p.barcode) === barcode);
    if (!parcel?.status) throw new CourierApiError(`X-Delivery returned no state for parcel ${barcode}`, 'COURIER_BAD_RESPONSE');
    return xDeliveryState(parcel.status, parcel.motif ?? '');
  }
}
