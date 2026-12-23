import { BadRequestException, Injectable } from '@nestjs/common';
import { Courier, type CourierAccount } from '@mnadhem/database';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCipherService } from '../common/crypto/secret-cipher.service';
import { AramexProvider } from './providers/aramex.provider';
import { ColissimoProvider } from './providers/colissimo.provider';
import {
  WITH_PICKUP,
  type AccountWithPickup,
  type AwbRequest,
  type AwbResult,
  type CarrierCredentials,
  type PickupResult,
} from './carrier.types';

interface AutomaticCarrier {
  name: string;
  /** The carrier's own page for requesting a pickup, or null when its API books one. */
  pickupUrl: string | null;
}

/**
 * Carriers with an API behind them; the rest are moved by hand. The web app reads
 * these facts from the API, so it never has to know a carrier by name.
 */
const AUTOMATIC_CARRIERS: Partial<Record<Courier, AutomaticCarrier>> = {
  [Courier.ARAMEX]: { name: 'Aramex', pickupUrl: null },
  [Courier.COLISSIMO]: {
    name: 'Colissimo',
    pickupUrl: 'https://colissimodelivery.tn/expediteur/manifeste.php',
  },
};

export const AUTOMATIC_COURIERS = Object.keys(AUTOMATIC_CARRIERS) as Courier[];

export const pickupUrlFor = (courier: Courier): string | null =>
  AUTOMATIC_CARRIERS[courier]?.pickupUrl ?? null;

/**
 * Resolves a workspace's automatic carrier account, decrypts its credentials, and
 * routes each fulfillment call to that carrier's provider. Ciphertext never
 * leaves this class.
 */
@Injectable()
export class CourierRegistryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: SecretCipherService,
    readonly aramex: AramexProvider,
    readonly colissimo: ColissimoProvider,
  ) {}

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
    if (!AUTOMATIC_COURIERS.includes(account.courier)) {
      throw new BadRequestException({
        code: 'CARRIER_NOT_AUTOMATIC',
        message: 'This carrier has no API. Mark its orders as shipped by hand.',
      });
    }
    if (!account.enabled) {
      throw new BadRequestException({
        code: 'COURIER_DISABLED',
        message: 'This carrier is turned off. Enable it in Settings first.',
      });
    }
    return this.credentialsFor(account);
  }

  /**
   * Used by the Test-connection button, which must work on an account that is
   * saved but not yet enabled — that is the whole point of testing it.
   */
  async resolveForTest(workspaceId: string, courier: Courier): Promise<CarrierCredentials> {
    const account = await this.prisma.courierAccount.findFirst({ where: { workspaceId, courier }, include: WITH_PICKUP });
    if (!account) {
      throw new BadRequestException({
        code: 'CARRIER_NOT_CONFIGURED',
        message: `${AUTOMATIC_CARRIERS[courier]?.name ?? courier} is not set up yet. Add your details in Settings.`,
      });
    }
    return this.credentialsFor(account);
  }

  /**
   * Aramex authenticates with a password *and* an account PIN; Colissimo with
   * two tokens. All must be present before any call is made.
   */
  credentialsFor({ workspace: pickup, ...account }: AccountWithPickup): CarrierCredentials {
    if (account.courier === Courier.COLISSIMO) {
      if (!account.apiTokenCipher || !account.trackingTokenCipher) {
        throw new BadRequestException({
          code: 'COURIER_CREDENTIAL_MISSING',
          message: 'Your Colissimo tokens are incomplete. Add both tokens in Settings.',
        });
      }
      return {
        kind: 'COLISSIMO',
        account,
        addToken: this.cipher.decrypt(account.apiTokenCipher),
        trackingToken: this.cipher.decrypt(account.trackingTokenCipher),
      };
    }

    if (account.courier !== Courier.ARAMEX) {
      throw new BadRequestException({
        code: 'CARRIER_NOT_AUTOMATIC',
        message: 'This carrier has no API. Mark its orders as shipped by hand.',
      });
    }
    if (!account.username || !account.passwordCipher || !account.accountNumber || !account.accountPinCipher) {
      throw new BadRequestException({
        code: 'COURIER_CREDENTIAL_MISSING',
        message:
          'Your Aramex credentials are incomplete. Add the username, password, account number and PIN in Settings.',
      });
    }

    this.cipher.warnIfLegacy(account.passwordCipher, `CourierAccount ${account.id}`);

    return {
      kind: 'ARAMEX',
      account,
      pickup,
      password: this.cipher.decrypt(account.passwordCipher),
      accountPin: this.cipher.decrypt(account.accountPinCipher),
    };
  }

  testConnection(creds: CarrierCredentials): Promise<void> {
    return creds.kind === 'COLISSIMO'
      ? this.colissimo.testConnection(creds)
      : this.aramex.testConnection(creds);
  }

  generateAwb(request: AwbRequest, creds: CarrierCredentials): Promise<AwbResult> {
    return creds.kind === 'COLISSIMO'
      ? this.colissimo.generateAwb(request, creds)
      : this.aramex.generateAwb(request, creds);
  }

  /** Colissimo has no pickup API: the merchant validates a manifest on its site. */
  async requestPickup(awbNumbers: string[], creds: CarrierCredentials): Promise<PickupResult> {
    if (creds.kind === 'COLISSIMO') {
      throw new BadRequestException({
        code: 'PICKUP_ON_CARRIER_SITE',
        message: 'This carrier takes pickup requests on its own website.',
      });
    }
    return this.aramex.requestPickup(awbNumbers, creds);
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

  /** Public tracking page for a parcel, or null when there is none to link to. */
  trackingUrl(shipment: {
    trackingNumber: string | null;
    courierAccount: Pick<CourierAccount, 'courier' | 'trackingUrlTemplate'> | null;
  }): string | null {
    const { trackingNumber, courierAccount } = shipment;
    if (!trackingNumber) return null;
    if (courierAccount?.courier === Courier.MANUAL) {
      return (
        courierAccount.trackingUrlTemplate?.replaceAll(
          '{number}',
          encodeURIComponent(trackingNumber),
        ) ?? null
      );
    }
    // Colissimo publishes no tracking page to link to.
    if (courierAccount?.courier === Courier.COLISSIMO) return null;
    return this.aramex.trackingUrl(trackingNumber);
  }
}
