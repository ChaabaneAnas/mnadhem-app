import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import type { CourierAccount } from '@mnadhem/database';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCipherService } from '../common/crypto/secret-cipher.service';
import { AramexProvider } from './providers/aramex.provider';
import { ColissimoProvider } from './providers/colissimo.provider';
import { FirstDeliveryProvider } from './providers/first-delivery.provider';
import { XDeliveryProvider } from './providers/x-delivery.provider';
import {
  AUTOMATIC_COURIERS,
  automaticCarrier,
  type AutomaticCourier,
} from './carrier-catalog';
import {
  WITH_PICKUP,
  type AccountWithPickup,
  type AwbRequest,
  type AwbResult,
  type CarrierCredentials,
  type CarrierProvider,
  type ParcelState,
  type PickupResult,
} from './carrier.types';

/**
 * Resolves a workspace's automatic carrier account, decrypts its credentials, and
 * routes each fulfillment call to that carrier's provider. Ciphertext never
 * leaves this class.
 */
@Injectable()
export class CourierRegistryService {
  private readonly logger = new Logger(CourierRegistryService.name);
  private readonly providers: Record<AutomaticCourier, CarrierProvider>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: SecretCipherService,
    aramex: AramexProvider,
    colissimo: ColissimoProvider,
    firstDelivery: FirstDeliveryProvider,
    xDelivery: XDeliveryProvider,
  ) {
    this.providers = { ARAMEX: aramex, COLISSIMO: colissimo, FIRST_DELIVERY: firstDelivery, X_DELIVERY: xDelivery };
  }

  /**
   * The carrier a label is generated with: the one asked for, or else the only
   * automatic carrier turned on. Throws if that cannot be decided or used.
   */
  async resolveForWorkspace(workspaceId: string, courierAccountId?: string): Promise<CarrierCredentials> {
    if (courierAccountId) return this.resolveAccount(courierAccountId, workspaceId);

    const accounts = await this.prisma.courierAccount.findMany({
      where: { workspaceId, courier: { in: AUTOMATIC_COURIERS } },
      include: WITH_PICKUP,
    });
    const enabled = accounts.filter((account) => account.enabled);

    if (accounts.length === 0) {
      throw new BadRequestException({
        code: 'NO_AUTOMATIC_CARRIER',
        message: 'No carrier with an API is set up yet. Add one in Settings.',
      });
    }
    if (enabled.length === 0) {
      throw new BadRequestException({
        code: 'COURIER_DISABLED',
        message: 'Your carrier is turned off. Enable it in Settings first.',
      });
    }
    if (enabled.length > 1) {
      throw new BadRequestException({
        code: 'CARRIER_REQUIRED',
        message: 'Several carriers are turned on. Choose which one ships these orders.',
      });
    }
    return this.credentialsFor(enabled[0]!);
  }

  /** A specific account of the workspace's, which must be automatic and turned on. */
  async resolveAccount(id: string, workspaceId: string): Promise<CarrierCredentials> {
    const account = await this.prisma.courierAccount.findFirst({ where: { id, workspaceId }, include: WITH_PICKUP });
    if (!account)
      throw new BadRequestException({ code: 'CARRIER_NOT_FOUND', message: 'Carrier not found' });
    if (!automaticCarrier(account.courier)) throw notAutomatic();
    if (!account.enabled) {
      throw new BadRequestException({
        code: 'COURIER_DISABLED',
        message: 'This carrier is turned off. Enable it in Settings first.',
      });
    }
    return this.credentialsFor(account);
  }

  /** Decrypts what the carrier needs, refusing an account with a required field still empty. */
  credentialsFor({ workspace: pickup, ...account }: AccountWithPickup): CarrierCredentials {
    const carrier = automaticCarrier(account.courier);
    if (!carrier) throw notAutomatic();

    const required = carrier.fields.filter((field) => field.required);
    if (required.some((field) => !account[field.column])) {
      throw new BadRequestException({
        code: 'COURIER_CREDENTIAL_MISSING',
        message: `Your ${carrier.name} details are incomplete. Fill them in under Settings → Carriers.`,
      });
    }

    const secrets: Record<string, string> = {};
    for (const { key, column, secret } of required) {
      if (!secret) continue;
      const stored = String(account[column]);
      this.cipher.warnIfLegacy(stored, `CourierAccount ${account.id}`);
      secrets[key] = this.cipher.decrypt(stored);
    }
    return { account, pickup, secrets };
  }

  private providerFor({ account }: CarrierCredentials): CarrierProvider {
    return this.providers[account.courier as AutomaticCourier];
  }

  testConnection(creds: CarrierCredentials): Promise<void> {
    return this.providerFor(creds).testConnection(creds);
  }

  generateAwb(request: AwbRequest, creds: CarrierCredentials): Promise<AwbResult> {
    return this.providerFor(creds).generateAwb(request, creds);
  }

  async requestPickup(awbNumbers: string[], creds: CarrierCredentials): Promise<PickupResult> {
    const provider = this.providerFor(creds);
    if (!provider.requestPickup) {
      throw new BadRequestException({
        code: 'PICKUP_ON_CARRIER_SITE',
        message: 'This carrier takes pickup requests on its own website.',
      });
    }
    return provider.requestPickup(awbNumbers, creds);
  }

  /** The carriers whose parcels are polled, because they send no webhooks. */
  polledCouriers(): { courier: AutomaticCourier; rateLimited: boolean }[] {
    return AUTOMATIC_COURIERS.filter((courier) => this.providers[courier].fetchState).map((courier) => ({
      courier,
      rateLimited: this.providers[courier].rateLimited ?? false,
    }));
  }

  /** One parcel's state. Only for `polledCouriers`. */
  fetchState(awbNumber: string, creds: CarrierCredentials): Promise<ParcelState> {
    return this.providerFor(creds).fetchState!(awbNumber, creds);
  }

  /**
   * The areas to suggest in a governorate, from the workspace's carriers that need an exact
   * one. They are only suggestions, so a carrier that cannot answer gives none.
   */
  async areas(workspaceId: string, governorate: string): Promise<string[]> {
    const accounts = await this.prisma.courierAccount.findMany({
      where: {
        workspaceId,
        enabled: true,
        courier: { in: AUTOMATIC_COURIERS.filter((courier) => this.providers[courier].listAreas) },
      },
      include: WITH_PICKUP,
    });
    const lists = await Promise.all(
      accounts.map(async (account) => {
        try {
          const creds = this.credentialsFor(account);
          return await this.providerFor(creds).listAreas!(governorate, creds);
        } catch (err) {
          this.logger.warn(`No areas from ${account.courier}: ${err instanceof Error ? err.message : 'unknown'}`);
          return [];
        }
      }),
    );
    return [...new Set(lists.flat())].sort((a, b) => a.localeCompare(b, 'fr'));
  }

  /**
   * Inbound counterpart, used by the webhook controller to authenticate Aramex
   * calling us. Null when no secret is configured.
   */
  webhookSecretFor(account: CourierAccount): string | null {
    if (!account.webhookSecretCipher) return null;
    this.cipher.warnIfLegacy(account.webhookSecretCipher, `CourierAccount ${account.id}`);
    return this.cipher.decrypt(account.webhookSecretCipher);
  }
}

const notAutomatic = () =>
  new BadRequestException({
    code: 'CARRIER_NOT_AUTOMATIC',
    message: 'This carrier has no API. Mark its orders as shipped by hand.',
  });
