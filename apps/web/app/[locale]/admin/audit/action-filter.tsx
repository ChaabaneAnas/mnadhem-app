'use client';

import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useRouter } from '@/i18n/navigation';

export const AUDIT_KINDS = [
  'PAYMENT_CONFIRMED',
  'PAYMENT_REJECTED',
  'CASH_RECORDED',
  'DAYS_EXTENDED',
  'PLAN_CHANGED',
  'CUSTOM_PRICE_SET',
  'NOTE_SAVED',
  'PRICE_LIST_SCHEDULED',
  'PRICE_LIST_CANCELLED',
] as const;

const ALL = 'all';

/** Filters the log by action; keeps the workspace filter, starts again from the newest entry. */
export function ActionFilter({ value }: { value?: string }) {
  const t = useTranslations('admin.audit');
  const router = useRouter();
  const params = useSearchParams();

  function onChange(next: string) {
    const query = new URLSearchParams(params.toString());
    query.delete('before');
    if (next === ALL) query.delete('action');
    else query.set('action', next);
    const s = query.toString();
    router.push(s ? `/admin/audit?${s}` : '/admin/audit');
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor="audit-kind">{t('filter')}</Label>
      <Select value={value ?? ALL} onValueChange={onChange}>
        <SelectTrigger id="audit-kind" className="min-w-52">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{t('allKinds')}</SelectItem>
          {AUDIT_KINDS.map((k) => (
            <SelectItem key={k} value={k}>{t(`kind.${k}`)}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
