'use client';

import { useTranslations } from 'next-intl';
import { AlertTriangle } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import type { PickupAddress } from '../actions';

/** The fields Aramex refuses to print a label without (`ARAMEX_SHIPPER_INCOMPLETE`). */
export const PICKUP_REQUIRED = [
  'pickupCompany',
  'pickupContactName',
  'pickupPhone',
  'pickupEmail',
  'pickupLine1',
  'pickupCity',
] as const satisfies readonly (keyof PickupAddress)[];

export const pickupComplete = (pickup: PickupAddress) => PICKUP_REQUIRED.every((field) => pickup[field]);

/** The store's pickup address, read-only, with a way to the page that edits it. */
export function PickupSummary({ pickup }: { pickup: PickupAddress }) {
  const t = useTranslations('settings');
  const complete = pickupComplete(pickup);
  const lines = [
    pickup.pickupCompany,
    [pickup.pickupLine1, pickup.pickupCity].filter(Boolean).join(', '),
    [pickup.pickupContactName, pickup.pickupPhone].filter(Boolean).join(' · '),
  ].filter(Boolean);

  return (
    <div className="rounded-md border border-border px-3 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-foreground">{t('tabs.pickup')}</p>
        <Link href="/settings/pickup" className="text-xs font-medium text-foreground underline underline-offset-2 hover:text-muted-foreground">
          {complete ? t('change') : t('pickupAdd')}
        </Link>
      </div>
      {lines.length > 0 && (
        <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
          {lines.map((line) => (
            <p key={line} className="truncate">{line}</p>
          ))}
        </div>
      )}
      {!complete && (
        <p className="mt-2 flex gap-1.5 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle size={13} className="mt-px shrink-0" />
          {t('pickupIncomplete')}
        </p>
      )}
    </div>
  );
}
