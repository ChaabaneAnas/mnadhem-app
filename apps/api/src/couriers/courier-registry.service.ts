import { BadRequestException, Injectable } from '@nestjs/common';
import { Courier, type CourierAccount } from '@mnadhem/database';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCipherService } from '../common/crypto/secret-cipher.service';
import { AramexProvider } from './providers/aramex.provider';
import type { AramexCredentials } from './carrier.types';

/**
 * Resolves a tenant's Aramex account and hands back its decrypted credentials.
 *
 * Aramex is the only automatic carrier, with one account per tenant, so this is
 * a lookup rather than a provider-selection registry. Ciphertext never leaves
 * this class.
 */
@Injectable()
export class CourierRegistryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: SecretCipherService,
    readonly provider: AramexProvider,
  ) {}

  /** The tenant's automatic carrier, ready to call. Throws if it cannot be used. */
  async resolveForTenant(tenantId: string): Promise<AramexCredentials> {
    const account = await this.prisma.courierAccount.findFirst({
      where: { tenantId, courier: Courier.ARAMEX },
    });

    if (!account) {
      throw new BadRequestException({
        code: 'ARAMEX_NOT_CONFIGURED',
        message: 'Aramex is not set up yet. Add your account details in Settings.',
      });
    }
    if (!account.enabled) {
      throw new BadRequestException({
        code: 'COURIER_DISABLED',
        message: 'Aramex is turned off. Enable it in Settings first.',
      });
    }

    return this.credentialsFor(account);
  }

  /**
   * Used by the Test-connection button, which must work on an account that is
   * saved but not yet enabled — that is the whole point of testing it.
   */
  async resolveForTest(tenantId: string): Promise<AramexCredentials> {
    const account = await this.prisma.courierAccount.findFirst({
      where: { tenantId, courier: Courier.ARAMEX },
    });
    if (!account) {
      throw new BadRequestException({
        code: 'ARAMEX_NOT_CONFIGURED',
        message: 'Aramex is not set up yet. Add your account details in Settings.',
      });
    }
    return this.credentialsFor(account);
  }

  /**
   * Aramex authenticates with a password *and* an account PIN, so both secrets
   * must be present. An account backfilled from the old `Tenant.aramexApiKey`
   * column carries only a webhook secret and lands here until the merchant
   * enters the rest.
   */
  private credentialsFor(account: CourierAccount): AramexCredentials {
    if (!account.username || !account.passwordCipher || !account.accountNumber || !account.accountPinCipher) {
      throw new BadRequestException({
        code: 'COURIER_CREDENTIAL_MISSING',
        message:
          'Your Aramex credentials are incomplete. Add the username, password, account number and PIN in Settings.',
      });
    }

    this.cipher.warnIfLegacy(account.passwordCipher, `CourierAccount ${account.id}`);

    return {
      account,
      password: this.cipher.decrypt(account.passwordCipher),
      accountPin: this.cipher.decrypt(account.accountPinCipher),
    };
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
    return this.provider.trackingUrl(trackingNumber);
  }
}
