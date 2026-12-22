import { getTranslations } from 'next-intl/server';
import { formatShortDate, formatTND } from '@/lib/format';
import type { AdminAction } from '../_lib';

/** One audit entry as a sentence, e.g. "Confirmed Dar Zitouna: 950 DT". Server-only. */
export async function actionSummary(a: AdminAction): Promise<string> {
  const t = await getTranslations('admin.audit.actions');
  const d = (a.detail ?? {}) as Record<string, unknown>;
  const money = (v: unknown) => (typeof v === 'number' ? formatTND(v / 1000) : '');
  const name = a.workspace?.name ?? '';
  switch (a.action) {
    case 'PAYMENT_CONFIRMED':
      return t('PAYMENT_CONFIRMED', { name, amount: money(d.amountMillimes) });
    case 'PAYMENT_REJECTED':
      return t('PAYMENT_REJECTED', { name, amount: money(d.amountMillimes) });
    case 'CASH_RECORDED':
      return t('CASH_RECORDED', { name, amount: money(d.amountMillimes) });
    case 'DAYS_EXTENDED': {
      const days = Number(d.days ?? 0);
      return t(days < 0 ? 'DAYS_REMOVED' : 'DAYS_EXTENDED', { name, days: Math.abs(days) });
    }
    case 'PLAN_CHANGED':
      return t('PLAN_CHANGED', { name, from: String(d.from ?? ''), to: String(d.to ?? '') });
    case 'CUSTOM_PRICE_SET':
      return d.to === null ? t('CUSTOM_PRICE_REMOVED', { name }) : t('CUSTOM_PRICE_SET', { name, amount: money(d.to) });
    case 'NOTE_SAVED':
      return t('NOTE_SAVED', { name });
    case 'PRICE_LIST_SCHEDULED':
      return t('PRICE_LIST_SCHEDULED', { version: Number(d.version ?? 0), date: typeof d.effectiveFrom === 'string' ? formatShortDate(d.effectiveFrom) : '' });
    case 'PRICE_LIST_CANCELLED':
      return t('PRICE_LIST_CANCELLED', { version: Number(d.version ?? 0) });
    default:
      return a.action;
  }
}
