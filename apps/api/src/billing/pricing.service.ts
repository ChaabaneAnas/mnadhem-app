import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  DEFAULT_RULES,
  livePriceList,
  Prisma,
  toPriceList,
  type LivePriceList,
  type SubscriptionRules,
} from '@mnadhem/database';
import { PrismaService } from '../prisma/prisma.service';
import { audit } from './audit';
import type { PriceListDraftDto } from './billing.dto';

/** How long a read of the live price list is reused; a scheduled version starts at most this late. */
const CACHE_MS = 30_000;

@Injectable()
export class PricingService {
  private cache: { at: number; list: LivePriceList | null } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  /** The live price list, read at most every 30 s (the expiry check runs on every request). */
  async live(): Promise<LivePriceList> {
    if (!this.cache || Date.now() - this.cache.at > CACHE_MS)
      this.cache = { at: Date.now(), list: await livePriceList(this.prisma) };
    if (!this.cache.list) throw new Error('No live price list: the price_lists migration seeds version 1.');
    return this.cache.list;
  }

  async rules(): Promise<SubscriptionRules> {
    return this.live().catch(() => DEFAULT_RULES);
  }

  /** Live, scheduled, draft and past versions, newest first. */
  async overview() {
    const rows = await this.prisma.priceList.findMany({
      orderBy: { version: 'desc' },
      include: { _count: { select: { payments: true } } },
    });
    const now = new Date();
    const live = await this.live();
    return rows.map((r) => ({
      ...toPriceList(r),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      payments: r._count.payments,
      status: !r.effectiveFrom ? 'DRAFT' : r.id === live.id ? 'LIVE' : r.effectiveFrom > now ? 'SCHEDULED' : 'PAST',
    }));
  }

  /** Creates the draft, or replaces its contents. There is at most one. */
  async saveDraft(dto: PriceListDraftDto, actorId: string) {
    checkDraft(dto);
    const data = {
      plans: dto.plans as unknown as Prisma.InputJsonValue,
      periods: dto.periods as unknown as Prisma.InputJsonValue,
      trialDays: dto.trialDays,
      graceDays: dto.graceDays,
      warnDays: dto.warnDays,
    };
    return this.prisma.$transaction(async (tx) => {
      const draft = await tx.priceList.findFirst({ where: { effectiveFrom: null } });
      if (draft) return toPriceList(await tx.priceList.update({ where: { id: draft.id }, data }));
      const last = await tx.priceList.aggregate({ _max: { version: true } });
      return toPriceList(
        await tx.priceList.create({ data: { ...data, version: (last._max.version ?? 0) + 1, createdById: actorId } }),
      );
    });
  }

  async discardDraft() {
    await this.prisma.priceList.deleteMany({ where: { effectiveFrom: null } });
  }

  /** Gives the draft its start date. From then on new payments use it; paid time keeps its price. */
  async schedule(effectiveFrom: Date, actorId: string, reason?: string) {
    if (effectiveFrom.getTime() < Date.now() - 60_000)
      throw new BadRequestException({ code: 'PRICE_LIST_DATE_PAST', message: 'Choose today or a later date.' });
    const result = await this.prisma.$transaction(async (tx) => {
      const draft = await tx.priceList.findFirst({ where: { effectiveFrom: null } });
      if (!draft) throw new NotFoundException({ code: 'PRICE_LIST_NO_DRAFT', message: 'There is no draft to schedule.' });
      const clash = await tx.priceList.findFirst({ where: { effectiveFrom } });
      if (clash)
        throw new ConflictException({ code: 'PRICE_LIST_DATE_TAKEN', message: 'Another version starts at that moment.' });
      const row = await tx.priceList.update({ where: { id: draft.id }, data: { effectiveFrom } });
      await audit(tx, { actorId, action: 'PRICE_LIST_SCHEDULED', reason, detail: { version: row.version, effectiveFrom } });
      return toPriceList(row);
    });
    this.cache = null;
    return result;
  }

  /** Takes back a version that has not started yet; it becomes the draft again if there is none. */
  async unschedule(id: string, actorId: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      const row = await tx.priceList.findUnique({ where: { id } });
      if (!row?.effectiveFrom || row.effectiveFrom <= new Date())
        throw new ConflictException({ code: 'PRICE_LIST_NOT_SCHEDULED', message: 'Only a version that has not started can be taken back.' });
      const draft = await tx.priceList.findFirst({ where: { effectiveFrom: null }, select: { id: true } });
      if (draft)
        throw new ConflictException({ code: 'PRICE_LIST_DRAFT_EXISTS', message: 'Discard the current draft first.' });
      await audit(tx, { actorId, action: 'PRICE_LIST_CANCELLED', detail: { version: row.version, effectiveFrom: row.effectiveFrom } });
      return toPriceList(await tx.priceList.update({ where: { id }, data: { effectiveFrom: null } }));
    });
    this.cache = null;
    return result;
  }
}

/** What class-validator cannot say: one entry per plan, distinct periods, something left to buy. */
function checkDraft(dto: PriceListDraftDto) {
  const plans = new Set(dto.plans.map((p) => p.plan));
  if (plans.size !== 3 || dto.plans.length !== 3)
    throw new BadRequestException({ code: 'PRICE_LIST_PLANS_INVALID', message: 'Give each of the three plans once.' });
  if (new Set(dto.periods.map((p) => p.months)).size !== dto.periods.length)
    throw new BadRequestException({ code: 'PRICE_LIST_PERIODS_INVALID', message: 'Each period length only once.' });
  if (!dto.plans.some((p) => p.visible) || !dto.periods.some((p) => p.offered))
    throw new BadRequestException({ code: 'PRICE_LIST_EMPTY', message: 'Offer at least one plan and one period.' });
}
