'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronRight, Plus, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
import { KNOWN_CARRIERS, type Carrier } from '@/lib/carriers';
import { createManualCarrier } from '../actions';
import { CarrierMark } from './carrier-mark';

export type AutomaticCourier = 'ARAMEX' | 'COLISSIMO';

const CONNECTABLE: { courier: AutomaticCourier; name: string }[] = [
  { courier: 'ARAMEX', name: 'Aramex' },
  { courier: 'COLISSIMO', name: 'Colissimo' },
];

/**
 * Pick a carrier, the way store platforms do it: one searchable list, the ones
 * with an integration on top. A manual carrier is added in one click; an
 * integration hands over to its connect panel; anything else to the name form.
 */
export function AddCarrierDialog({
  carriers,
  onConnect,
  onOther,
  onClose,
  onSaved,
}: {
  carriers: Carrier[];
  onConnect: (courier: AutomaticCourier) => void;
  /** Opens the name form, prefilled with what was searched for. */
  onOther: (name: string) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('settings');
  const getError = useErrorMessage();
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState<string | null>(null);

  const match = (name: string) => name.toLowerCase().includes(query.trim().toLowerCase());
  const added = new Set(carriers.map((c) => c.name.toLowerCase()));
  const connected = new Set(carriers.map((c) => c.courier));
  const connectable = CONNECTABLE.filter((c) => match(c.name));
  const manual = KNOWN_CARRIERS.filter(match);

  async function add(name: string) {
    setAdding(name);
    try {
      await createManualCarrier({ name, trackingUrlTemplate: '' });
      toast({ variant: 'success', title: t('carrierAdded', { name }) });
      onSaved();
      onClose();
    } catch (err) {
      toast({ variant: 'destructive', title: getError(err) });
      setAdding(null);
    }
  }

  return (
    <ResponsiveModal title={t('addCarrier')} onClose={onClose} width="max-w-lg">
      <div className="relative mb-4">
        <Search size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('searchCarriers')}
          aria-label={t('searchCarriers')}
          className="ps-9 text-sm"
        />
      </div>

      {connectable.length > 0 && (
        <Group title={t('groupConnect')} hint={t('groupConnectHint')}>
          {connectable.map(({ courier, name }) => (
            <Row
              key={courier}
              name={name}
              detail={courier === 'ARAMEX' ? t('aramexNeeds') : t('colissimoNeeds')}
              done={connected.has(courier)}
              onClick={() => onConnect(courier)}
              action={<ChevronRight size={15} className="text-muted-foreground rtl:rotate-180" />}
            />
          ))}
        </Group>
      )}

      {manual.length > 0 && (
        <Group title={t('groupManual')} hint={t('groupManualHint')}>
          {manual.map((name) => (
            <Row
              key={name}
              name={name}
              done={added.has(name.toLowerCase())}
              busy={adding === name}
              disabled={adding !== null}
              onClick={() => void add(name)}
              action={
                adding === name ? (
                  <span className="text-xs text-muted-foreground">{t('adding')}</span>
                ) : (
                  <Plus size={15} className="text-muted-foreground" />
                )
              }
            />
          ))}
        </Group>
      )}

      <button
        type="button"
        onClick={() => onOther(query.trim())}
        className="flex w-full items-center gap-3 rounded-md border border-dashed border-border px-3 py-2.5 text-start text-sm text-foreground transition-colors hover:bg-muted"
      >
        <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-md border border-dashed border-border text-muted-foreground">
          <Plus size={14} />
        </span>
        <span className="min-w-0 flex-1 truncate">
          {query.trim() ? t('addNamed', { name: query.trim() }) : t('carrierOther')}
        </span>
      </button>
    </ResponsiveModal>
  );
}

function Group({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="mb-4">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      <p className="mt-0.5 mb-2 text-xs text-muted-foreground">{hint}</p>
      <ul className="divide-y divide-border rounded-md border border-border">{children}</ul>
    </section>
  );
}

function Row({
  name,
  detail,
  done,
  busy,
  disabled,
  onClick,
  action,
}: {
  name: string;
  detail?: string;
  done: boolean;
  busy?: boolean;
  disabled?: boolean;
  onClick: () => void;
  action: React.ReactNode;
}) {
  const t = useTranslations('settings');
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        disabled={done || disabled}
        aria-busy={busy || undefined}
        className="flex w-full items-center gap-3 px-3 py-2.5 text-start transition-colors hover:bg-muted disabled:cursor-default disabled:hover:bg-transparent"
      >
        <CarrierMark name={name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground">{name}</span>
          {detail && <span className="mt-0.5 block text-xs text-muted-foreground">{detail}</span>}
        </span>
        {done ? <span className="shrink-0 text-xs text-muted-foreground">{t('carrierAddedShort')}</span> : action}
      </button>
    </li>
  );
}
