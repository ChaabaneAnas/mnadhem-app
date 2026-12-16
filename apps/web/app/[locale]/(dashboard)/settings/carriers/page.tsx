'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useErrorMessage } from '@/lib/api-error';
import type { Carrier } from '@/lib/carriers';
import { CarriersSection } from '../_components/carriers-section';
import {
  getAramexAccount,
  getCarriers,
  getColissimoAccount,
  getPickup,
  type AramexAccountView,
  type ColissimoAccountView,
  type PickupAddress,
} from '../actions';

export default function CarriersPage() {
  const t = useTranslations('settings');
  const tc = useTranslations('common');
  const getError = useErrorMessage();
  const [data, setData] = useState<{
    carriers: Carrier[];
    aramex: AramexAccountView;
    colissimo: ColissimoAccountView;
    pickup: PickupAddress;
  } | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [reloadCount, setReloadCount] = useState(0);
  const reload = useCallback(() => setReloadCount((n) => n + 1), []);

  // Depends only on the counter: a function identity here would refetch on every render.
  useEffect(() => {
    let cancelled = false;
    Promise.all([getCarriers(), getAramexAccount(), getColissimoAccount(), getPickup()])
      .then(([carriers, aramex, colissimo, pickup]) => {
        if (cancelled) return;
        setData({ carriers, aramex, colissimo, pickup });
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadCount]);

  return (
    <div className="max-w-2xl p-4 sm:p-6 lg:p-8">
      <div className="mb-6">
        <h1 className="text-xl font-semibold text-foreground">{t('tabs.carriers')}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">{t('carriersDesc')}</p>
      </div>

      {loadError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400">
          <AlertCircle size={14} className="shrink-0" />
          <span className="min-w-0 flex-1">{getError(loadError)}</span>
          <Button size="sm" variant="outline" onClick={reload} className="rounded-md text-xs">
            {tc('retry')}
          </Button>
        </div>
      ) : data === null ? (
        <Skeleton className="h-48 w-full rounded-lg" />
      ) : (
        <CarriersSection {...data} onSaved={reload} />
      )}
    </div>
  );
}
