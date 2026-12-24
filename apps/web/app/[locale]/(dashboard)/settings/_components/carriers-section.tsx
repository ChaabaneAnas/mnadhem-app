'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Plus, Search } from 'lucide-react';
import { CarrierMark } from '@/components/carrier-mark';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
import type { Carrier, CatalogCarrier } from '@/lib/carriers';
import { createManualCarrier, type PickupAddress } from '../actions';
import { ConnectCarrierModal } from './connect-carrier-modal';
import { ManualCarrierModal } from './manual-carrier-modal';

const FILTERS = {
  all: () => true,
  yours: (c: CatalogCarrier) => c.account !== null,
  automatic: (c: CatalogCarrier) => c.connection !== null,
  manual: (c: CatalogCarrier) => c.connection === null,
};
type Filter = keyof typeof FILTERS;

/** Every carrier as a card: the merchant's own first, then the ready-made ones left to add. */
export function CarriersSection({
  catalog,
  carriers,
  pickup,
}: {
  catalog: CatalogCarrier[];
  carriers: Carrier[];
  pickup: PickupAddress;
}) {
  const t = useTranslations('settings');
  const getError = useErrorMessage();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState<string | null>(null);
  const [open, setOpen] = useState<CatalogCarrier | { newName: string } | null>(null);
  const close = () => setOpen(null);

  const readyMade = new Set(catalog.map((c) => c.account?.id));
  const all: CatalogCarrier[] = [
    ...catalog,
    // Those the merchant added by name.
    ...carriers
      .filter((account) => !readyMade.has(account.id))
      .map((account) => ({ courier: account.courier, name: account.name, trackingUrl: null, account, connection: null })),
  ].sort((a, b) => Number(b.account !== null) - Number(a.account !== null));

  const search = query.trim();
  const shown = all.filter((c) => FILTERS[filter](c) && c.name.toLowerCase().includes(search.toLowerCase()));

  async function add(name: string) {
    setAdding(name);
    try {
      await createManualCarrier({ name, trackingUrlTemplate: '' });
      toast({ variant: 'success', title: t('carrierAdded', { name }) });
    } catch (err) {
      toast({ variant: 'destructive', title: getError(err) });
    }
    setAdding(null);
  }

  return (
    <>
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative md:w-64">
          <Search size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('searchCarriers')}
            aria-label={t('searchCarriers')}
            className="bg-card ps-9 text-sm"
          />
        </div>
        <Tabs value={filter} onValueChange={(value) => setFilter(value as Filter)} className="min-w-0">
          <TabsList>
            {(Object.keys(FILTERS) as Filter[]).map((key) => (
              <TabsTrigger key={key} value={key} aria-controls="carrier-cards">
                {t(`carrierFilter.${key}`)}
                <span className="tabular-nums">{all.filter(FILTERS[key]).length}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      <div id="carrier-cards" role="tabpanel" aria-label={t(`carrierFilter.${filter}`)}>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((carrier) => {
          const { name, account, connection } = carrier;
          const connect = connection !== null && !account?.enabled;
          const label = connect ? t('connect') : account ? t('manage') : adding === name ? t('adding') : t('add');
          return (
            <li key={account?.id ?? name} className="flex flex-col rounded-lg border border-border bg-card p-4">
              <div className="flex items-center gap-3">
                <CarrierMark name={name} />
                <h2 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{name}</h2>
                {account && <CarrierState account={account} automatic={connection !== null} />}
              </div>
              <p className="mt-3 mb-4 flex-1 text-xs text-muted-foreground">
                {t(!connection ? 'cardManual' : connection.labelUrl ? 'cardStatusesOnly' : 'cardAutomatic')}
              </p>
              <Button
                size="sm"
                variant={connect ? 'default' : 'outline'}
                disabled={adding !== null}
                aria-label={`${label} ${name}`}
                onClick={() => (account || connection ? setOpen(carrier) : void add(name))}
                className="w-full rounded-md text-xs font-medium"
              >
                {label}
              </Button>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            onClick={() => setOpen({ newName: search })}
            className="flex h-full min-h-32 w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-muted-foreground/50 p-4 text-center outline-none transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring"
          >
            <Plus size={16} aria-hidden className="text-muted-foreground" />
            <span className="max-w-full truncate text-sm font-medium text-foreground">
              {search ? t('addNamed', { name: search }) : t('carrierOther')}
            </span>
            <span className="text-xs text-muted-foreground">{t('carrierOtherHint')}</span>
          </button>
        </li>
      </ul>
      </div>

      {open &&
        ('newName' in open ? (
          <ManualCarrierModal carrier={null} initialName={open.newName} onClose={close} />
        ) : open.connection ? (
          <ConnectCarrierModal
            courier={open.courier}
            name={open.name}
            connection={open.connection}
            enabled={open.account?.enabled ?? false}
            lastTestFailed={open.account?.lastTestOk === false}
            pickup={pickup}
            onClose={close}
          />
        ) : (
          <ManualCarrierModal
            carrier={open.account}
            readyMade={catalog.includes(open)}
            defaultLink={open.trackingUrl}
            onClose={close}
          />
        ))}
    </>
  );
}

/** A small status pill: green only for a carrier that is on and working. */
function CarrierState({ account, automatic }: { account: Carrier; automatic: boolean }) {
  const t = useTranslations('settings');
  const [label, tone] = !account.enabled
    ? [t('carrierDisabled'), 'border-border text-muted-foreground']
    : account.lastTestOk === false
      ? [t('testFailed'), 'border-danger-line bg-danger-soft text-danger']
      : [automatic ? t('carrierConnected') : t('carrierEnabled'), 'border-success-line bg-success-soft text-success'];
  return <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${tone}`}>{label}</span>;
}
