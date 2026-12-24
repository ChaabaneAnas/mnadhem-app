import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Courier, Prisma, type CourierAccount } from '@mnadhem/database';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCipherService } from '../common/crypto/secret-cipher.service';
import { CourierRegistryService } from './courier-registry.service';
import {
  AUTOMATIC_CARRIERS,
  BY_HAND,
  automaticCarrier,
  isCarrier,
  readFields,
  type AutomaticCarrier,
  type CarrierDefinition,
} from './carrier-catalog';
import { PICKUP_SELECT, type AccountWithPickup } from './carrier.types';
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

/** One of a carrier's fields, as the connect form shows it. */
export interface CarrierFieldView {
  key: string;
  label: string;
  hint: string | null;
  type: 'text' | 'boolean';
  secret: boolean;
  required: boolean;
  advanced: boolean;
  length: { min: number; max: number; error: string } | null;
  /** The saved value or the default. Always null for a secret, which is never sent back. */
  value: string | boolean | null;
  /** Whether something is saved, so a blank secret can mean "keep it". */
  stored: boolean;
}

/** What connecting a carrier with an API takes. */
export interface CarrierConnectionView {
  hint: string;
  advancedHint: string | null;
  pickupUrl: string | null;
  labelUrl: string | null;
  needsPickupAddress: boolean;
  /** Paste target for the carrier's portal, when it calls us back. */
  webhookPath: string | null;
  lastTestError: string | null;
  fields: CarrierFieldView[];
}

/** A ready-made carrier, with the workspace's own account when it has one. */
export interface CatalogCarrierView {
  courier: Courier;
  name: string;
  /** Our tracking link, used unless the merchant saves their own. */
  trackingUrl: string | null;
  account: CarrierView | null;
  /** Null when the merchant updates its orders by hand. */
  connection: CarrierConnectionView | null;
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
    if (!carrier) throw carrierNotFound();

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

  /** Every ready-made carrier, and what the workspace has set up for each. */
  async catalog(workspaceId: string): Promise<CatalogCarrierView[]> {
    const [workspace, accounts] = await Promise.all([
      this.prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { slug: true } }),
      this.prisma.courierAccount.findMany({ where: { workspaceId } }),
    ]);

    const entry = (carrier: CarrierDefinition, api?: AutomaticCarrier): CatalogCarrierView => {
      const account = accounts.find((a) => isCarrier(carrier, a)) ?? null;
      return {
        courier: carrier.courier,
        name: carrier.name,
        trackingUrl: carrier.trackingUrl,
        account: account && {
          id: account.id,
          name: account.name,
          courier: account.courier,
          enabled: account.enabled,
          trackingUrlTemplate: account.trackingUrlTemplate,
          lastTestOk: account.lastTestOk,
        },
        connection: api ? toConnection(api, account, workspace.slug) : null,
      };
    };
    return [
      ...Object.values(AUTOMATIC_CARRIERS).map((carrier) => entry(carrier, carrier)),
      ...BY_HAND.map((carrier) => entry(carrier)),
    ];
  }

  /**
   * Tests the details against the carrier first, and saves and turns it on only if
   * they work: a typo can never replace credentials that labels are printed with.
   * The carrier's refusal is returned rather than thrown, for the merchant to read.
   */
  async connect(
    courier: string,
    body: Record<string, unknown>,
    workspaceId: string,
  ): Promise<{ ok: boolean; error: string | null }> {
    const carrier = automaticCarrier(courier);
    if (!carrier) throw carrierNotFound();
    const values = readFields(carrier.fields, body);

    const [existing, workspace] = await Promise.all([
      this.prisma.courierAccount.findFirst({ where: { workspaceId, courier: carrier.courier } }),
      this.prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: PICKUP_SELECT }),
    ]);

    const data: Record<string, unknown> = {};
    for (const { key, column, secret, default: initial } of carrier.fields) {
      const value = values[key] ?? (existing ? undefined : initial);
      if (value !== undefined) data[column] = secret ? this.cipher.encrypt(String(value)) : value;
    }

    const candidate = { ...existing, ...data, courier: carrier.courier, workspace } as AccountWithPickup;
    const creds = this.registry.credentialsFor(candidate);
    try {
      await this.registry.testConnection(creds);
    } catch (err) {
      const error = describeFailure(err);
      // What failed is what is already saved, so the card must say so.
      if (existing && Object.entries(data).every(([column, value]) => existing[column as keyof CourierAccount] === value)) {
        await this.prisma.courierAccount.update({
          where: { id: existing.id },
          data: { lastTestedAt: new Date(), lastTestOk: false, lastTestError: error },
        });
      }
      return { ok: false, error };
    }

    const saved = { ...data, enabled: true, lastTestedAt: new Date(), lastTestOk: true, lastTestError: null };
    if (existing) await this.prisma.courierAccount.update({ where: { id: existing.id }, data: saved });
    else {
      await this.prisma.courierAccount.create({
        data: { ...saved, workspaceId, courier: carrier.courier, name: carrier.name },
      });
    }
    return { ok: true, error: null };
  }

  /** Its details stay saved, so turning it back on only needs a passing test. */
  async turnOff(courier: string, workspaceId: string): Promise<{ enabled: false }> {
    const carrier = automaticCarrier(courier);
    if (!carrier) throw carrierNotFound();
    await this.prisma.courierAccount.updateMany({
      where: { workspaceId, courier: carrier.courier },
      data: { enabled: false },
    });
    return { enabled: false };
  }
}

function toConnection(
  carrier: AutomaticCarrier,
  account: CourierAccount | null,
  workspaceSlug: string,
): CarrierConnectionView {
  return {
    hint: carrier.hint,
    advancedHint: carrier.advancedHint ?? null,
    pickupUrl: carrier.pickupUrl,
    labelUrl: carrier.labelUrl,
    needsPickupAddress: carrier.needsPickupAddress,
    webhookPath: carrier.fields.some((field) => field.key === 'webhookSecret')
      ? `/api/v1/webhooks/${workspaceSlug}/${carrier.courier.toLowerCase()}`
      : null,
    lastTestError: account?.lastTestError ?? null,
    fields: carrier.fields.map((field) => {
      const saved = account?.[field.column] ?? null;
      return {
        key: field.key,
        label: field.label,
        hint: field.hint ?? null,
        type: field.type ?? 'text',
        secret: field.secret ?? false,
        required: field.required ?? false,
        advanced: field.advanced ?? false,
        length: field.length ?? null,
        value: field.secret ? null : ((saved as string | boolean | null) ?? field.default ?? null),
        stored: saved !== null && saved !== '',
      };
    }),
  };
}

const carrierNotFound = () => new NotFoundException({ code: 'CARRIER_NOT_FOUND', message: 'Carrier not found' });

/** A unique violation here can only be the carrier's name; anything else passes through. */
function nameTaken(err: unknown): unknown {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
    ? new ConflictException({
        code: 'CARRIER_NAME_TAKEN',
        message: 'You already have a carrier with this name',
      })
    : err;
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
