import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Courier, Prisma, type CourierAccount } from '@mnadhem/database';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCipherService } from '../common/crypto/secret-cipher.service';
import { CourierRegistryService } from './courier-registry.service';
import type { UpdateAramexAccountDto, UpdateColissimoAccountDto } from './dto/courier-account.dto';
import type { CreateManualCarrierDto, UpdateManualCarrierDto } from './dto/manual-carrier.dto';

/** What every carrier has in common. Selected by name, so no secret can slip in. */
const CARRIER_SELECT = {
  id: true,
  name: true,
  courier: true,
  enabled: true,
  trackingUrlTemplate: true,
  lastTestOk: true,
} satisfies Prisma.CourierAccountSelect;

export type CarrierView = Prisma.CourierAccountGetPayload<{ select: typeof CARRIER_SELECT }>;

/**
 * What the API returns for the workspace's Aramex account.
 *
 * Secrets are represented by a boolean only — never the value — which is why
 * the settings form cannot pre-fill them and treats an empty field as "leave
 * unchanged".
 */
export interface AramexAccountView {
  /** Null before the merchant has saved anything. */
  id: string | null;
  enabled: boolean;
  testMode: boolean;

  username: string | null;
  hasPassword: boolean;
  accountNumber: string | null;
  hasAccountPin: boolean;
  accountEntity: string | null;
  accountCountryCode: string | null;
  version: string;

  productGroup: string;
  productType: string;
  codCurrency: string;

  shipperCompany: string | null;
  shipperContactName: string | null;
  shipperPhone: string | null;
  shipperCellPhone: string | null;
  shipperEmail: string | null;
  shipperLine1: string | null;
  shipperCity: string | null;
  shipperStateCode: string | null;
  shipperPostCode: string | null;
  shipperCountryCode: string | null;

  hasWebhookSecret: boolean;
  /** Paste target for Aramex's portal. */
  webhookPath: string;

  lastTestedAt: Date | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
}

/** The workspace's Colissimo account; the two tokens are reduced to "configured or not". */
export interface ColissimoAccountView {
  /** Null before the merchant has saved anything. */
  id: string | null;
  enabled: boolean;
  hasAddToken: boolean;
  hasTrackingToken: boolean;
  lastTestedAt: Date | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
}

@Injectable()
export class CouriersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: SecretCipherService,
    private readonly registry: CourierRegistryService,
  ) {}

  list(workspaceId: string): Promise<CarrierView[]> {
    return this.prisma.courierAccount.findMany({
      where: { workspaceId },
      select: CARRIER_SELECT,
      orderBy: { name: 'asc' },
    });
  }

  async createManual(dto: CreateManualCarrierDto, workspaceId: string): Promise<CarrierView> {
    try {
      return await this.prisma.courierAccount.create({
        data: {
          workspaceId,
          courier: Courier.MANUAL,
          enabled: true,
          name: dto.name,
          trackingUrlTemplate: dto.trackingUrlTemplate || null,
        },
        select: CARRIER_SELECT,
      });
    } catch (err) {
      throw nameTaken(err);
    }
  }

  async updateManual(
    id: string,
    dto: UpdateManualCarrierDto,
    workspaceId: string,
  ): Promise<CarrierView> {
    const carrier = await this.prisma.courierAccount.findFirst({
      where: { id, workspaceId, courier: Courier.MANUAL },
      select: { id: true },
    });
    if (!carrier)
      throw new NotFoundException({ code: 'CARRIER_NOT_FOUND', message: 'Carrier not found' });

    try {
      return await this.prisma.courierAccount.update({
        where: { id },
        data: {
          name: dto.name,
          enabled: dto.enabled,
          ...(dto.trackingUrlTemplate !== undefined && {
            trackingUrlTemplate: dto.trackingUrlTemplate || null,
          }),
        },
        select: CARRIER_SELECT,
      });
    } catch (err) {
      throw nameTaken(err);
    }
  }

  /** Webhook paths are per workspace: its carrier accounts serve all its stores. */
  private async workspaceSlug(workspaceId: string): Promise<string> {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: { slug: true },
    });
    if (!workspace)
      throw new NotFoundException({ code: 'TENANT_NOT_FOUND', message: 'Store not found' });
    return workspace.slug;
  }

  private toView(account: CourierAccount | null, workspaceSlug: string): AramexAccountView {
    const webhookPath = `/api/v1/webhooks/${workspaceSlug}/aramex`;

    if (!account) {
      // Defaults mirror the schema so an unsaved form renders identically to a
      // freshly saved one.
      return {
        id: null,
        enabled: false,
        testMode: true,
        username: null,
        hasPassword: false,
        accountNumber: null,
        hasAccountPin: false,
        accountEntity: null,
        accountCountryCode: null,
        version: 'v1',
        productGroup: 'EXP',
        productType: 'PPX',
        codCurrency: 'USD',
        shipperCompany: null,
        shipperContactName: null,
        shipperPhone: null,
        shipperCellPhone: null,
        shipperEmail: null,
        shipperLine1: null,
        shipperCity: null,
        shipperStateCode: null,
        shipperPostCode: null,
        shipperCountryCode: null,
        hasWebhookSecret: false,
        webhookPath,
        lastTestedAt: null,
        lastTestOk: null,
        lastTestError: null,
      };
    }

    return {
      id: account.id,
      enabled: account.enabled,
      testMode: account.testMode,
      username: account.username,
      hasPassword: account.passwordCipher !== null,
      accountNumber: account.accountNumber,
      hasAccountPin: account.accountPinCipher !== null,
      accountEntity: account.accountEntity,
      accountCountryCode: account.accountCountryCode,
      version: account.version,
      productGroup: account.productGroup,
      productType: account.productType,
      codCurrency: account.codCurrency,
      shipperCompany: account.shipperCompany,
      shipperContactName: account.shipperContactName,
      shipperPhone: account.shipperPhone,
      shipperCellPhone: account.shipperCellPhone,
      shipperEmail: account.shipperEmail,
      shipperLine1: account.shipperLine1,
      shipperCity: account.shipperCity,
      shipperStateCode: account.shipperStateCode,
      shipperPostCode: account.shipperPostCode,
      shipperCountryCode: account.shipperCountryCode,
      hasWebhookSecret: account.webhookSecretCipher !== null,
      webhookPath,
      lastTestedAt: account.lastTestedAt,
      lastTestOk: account.lastTestOk,
      lastTestError: account.lastTestError,
    };
  }

  private findAramex(workspaceId: string): Promise<CourierAccount | null> {
    return this.prisma.courierAccount.findFirst({ where: { workspaceId, courier: Courier.ARAMEX } });
  }

  async get(workspaceId: string): Promise<AramexAccountView> {
    const [slug, account] = await Promise.all([
      this.workspaceSlug(workspaceId),
      this.findAramex(workspaceId),
    ]);
    return this.toView(account, slug);
  }

  /**
   * Creates or updates the workspace's single Aramex account. Secrets absent from the payload are
   * left as they are, so saving the form without retyping a password keeps it.
   */
  async save(dto: UpdateAramexAccountDto, workspaceId: string): Promise<AramexAccountView> {
    const slug = await this.workspaceSlug(workspaceId);

    const data: Prisma.CourierAccountUncheckedUpdateInput = {
      ...pick(dto, [
        'enabled',
        'testMode',
        'username',
        'accountNumber',
        'accountEntity',
        'accountCountryCode',
        'version',
        'productGroup',
        'productType',
        'codCurrency',
        'shipperCompany',
        'shipperContactName',
        'shipperPhone',
        'shipperCellPhone',
        'shipperEmail',
        'shipperLine1',
        'shipperCity',
        'shipperStateCode',
        'shipperPostCode',
        'shipperCountryCode',
      ]),
      ...(dto.password !== undefined && { passwordCipher: this.cipher.encrypt(dto.password) }),
      ...(dto.accountPin !== undefined && {
        accountPinCipher: this.cipher.encrypt(dto.accountPin),
      }),
      ...(dto.webhookSecret !== undefined && {
        webhookSecretCipher: this.cipher.encrypt(dto.webhookSecret),
      }),
    };

    const existing = await this.findAramex(workspaceId);
    const account = existing
      ? await this.prisma.courierAccount.update({ where: { id: existing.id }, data })
      : await this.prisma.courierAccount.create({
          data: {
            ...(data as Prisma.CourierAccountUncheckedCreateInput),
            workspaceId,
            courier: Courier.ARAMEX,
            name: 'Aramex',
          },
        });

    return this.toView(account, slug);
  }

  /**
   * Runs a real authenticated call and records the outcome, so Settings can
   * show whether the saved credentials actually work. A failure is stored
   * rather than thrown — the merchant needs to read the carrier's reason.
   */
  private async runTest(workspaceId: string, courier: Courier): Promise<CourierAccount> {
    const creds = await this.registry.resolveForTest(workspaceId, courier);

    let ok = true;
    let error: string | null = null;
    try {
      await this.registry.testConnection(creds);
    } catch (err) {
      ok = false;
      error = describeFailure(err);
    }

    return this.prisma.courierAccount.update({
      where: { id: creds.account.id },
      data: { lastTestedAt: new Date(), lastTestOk: ok, lastTestError: error },
    });
  }

  async test(workspaceId: string): Promise<AramexAccountView> {
    const account = await this.runTest(workspaceId, Courier.ARAMEX);
    return this.toView(account, await this.workspaceSlug(workspaceId));
  }

  // ── Colissimo ─────────────────────────────────────────────────────────────

  private findColissimo(workspaceId: string): Promise<CourierAccount | null> {
    return this.prisma.courierAccount.findFirst({ where: { workspaceId, courier: Courier.COLISSIMO } });
  }

  private toColissimoView(account: CourierAccount | null): ColissimoAccountView {
    return {
      id: account?.id ?? null,
      enabled: account?.enabled ?? false,
      hasAddToken: Boolean(account?.apiTokenCipher),
      hasTrackingToken: Boolean(account?.trackingTokenCipher),
      lastTestedAt: account?.lastTestedAt ?? null,
      lastTestOk: account?.lastTestOk ?? null,
      lastTestError: account?.lastTestError ?? null,
    };
  }

  async getColissimo(workspaceId: string): Promise<ColissimoAccountView> {
    return this.toColissimoView(await this.findColissimo(workspaceId));
  }

  /** Creates or updates the workspace's single Colissimo account. An absent token is left as it is. */
  async saveColissimo(dto: UpdateColissimoAccountDto, workspaceId: string): Promise<ColissimoAccountView> {
    const data = {
      ...(dto.enabled !== undefined && { enabled: dto.enabled }),
      ...(dto.addToken !== undefined && { apiTokenCipher: this.cipher.encrypt(dto.addToken) }),
      ...(dto.trackingToken !== undefined && {
        trackingTokenCipher: this.cipher.encrypt(dto.trackingToken),
      }),
    };

    const existing = await this.findColissimo(workspaceId);
    const account = existing
      ? await this.prisma.courierAccount.update({ where: { id: existing.id }, data })
      : await this.prisma.courierAccount.create({
          data: { ...data, workspaceId, courier: Courier.COLISSIMO, name: 'Colissimo' },
        });
    return this.toColissimoView(account);
  }

  async testColissimo(workspaceId: string): Promise<ColissimoAccountView> {
    return this.toColissimoView(await this.runTest(workspaceId, Courier.COLISSIMO));
  }
}

/** A unique violation here can only be the carrier's name; anything else passes through. */
function nameTaken(err: unknown): unknown {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
    ? new ConflictException({
        code: 'CARRIER_NAME_TAKEN',
        message: 'You already have a carrier with this name',
      })
    : err;
}

/** Copies only the keys the caller actually sent, so absent means unchanged. */
function pick<T extends object, K extends keyof T>(source: T, keys: K[]): Partial<T> {
  const out: Partial<T> = {};
  for (const key of keys) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out;
}

/** Nest exception bodies carry the useful text one level down, in `message`. */
function describeFailure(err: unknown): string {
  if (err instanceof Error && 'getResponse' in err && typeof err.getResponse === 'function') {
    const body = (err as { getResponse: () => unknown }).getResponse();
    if (typeof body === 'object' && body !== null && 'message' in body) {
      return String((body as { message: unknown }).message);
    }
  }
  return err instanceof Error ? err.message : 'Unknown error';
}
