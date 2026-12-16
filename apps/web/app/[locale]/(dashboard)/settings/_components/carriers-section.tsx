'use client';

import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/navigation';
import { isManual, type Carrier } from '@/lib/carriers';
import type { AramexAccountView, ColissimoAccountView, PickupAddress } from '../actions';
import { AddCarrierDialog, type AutomaticCourier } from './add-carrier-dialog';
import { AramexForm } from './aramex-form';
import { CarrierMark } from './carrier-mark';
import { ColissimoForm } from './colissimo-form';
import { ManualCarrierModal } from './manual-carrier-modal';

type Open =
  | { kind: 'add' }
  | { kind: 'manual'; carrier: Carrier | null; name?: string }
  | { kind: 'connect'; courier: AutomaticCourier };

/** The store's carriers: one list, one "Add carrier", each carrier editable in place. */
export function CarriersSection({
  carriers,
  aramex,
  colissimo,
  pickup,
}: {
  carriers: Carrier[];
  aramex: AramexAccountView;
  colissimo: ColissimoAccountView;
  pickup: PickupAddress;
}) {
  const t = useTranslations('settings');
  const router = useRouter();
  // The page loads on the server; a save re-renders it with fresh data.
  const onSaved = useCallback(() => router.refresh(), [router]);
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);

  const addButton = (
    <Button size="sm" onClick={() => setOpen({ kind: 'add' })} className="gap-1.5 rounded-md text-xs font-medium">
      <Plus size={13} />
      {t('addCarrier')}
    </Button>
  );

  return (
    <>
      {carriers.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card px-6 py-10 text-center">
          <p className="text-sm font-medium text-foreground">{t('noCarriersTitle')}</p>
          <p className="mx-auto mt-1 mb-4 max-w-sm text-xs text-muted-foreground">{t('noCarriers')}</p>
          {addButton}
        </div>
      ) : (
        <>
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {carriers.map((carrier) => (
              <li key={carrier.id} className="flex items-center gap-3 px-4 py-3">
                <CarrierMark name={carrier.name} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{carrier.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {isManual(carrier) ? t('carrierManual') : t('carrierAutomatic')}
                  </p>
                </div>
                <CarrierState carrier={carrier} />
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`${t('edit')} ${carrier.name}`}
                  onClick={() =>
                    setOpen(
                      isManual(carrier)
                        ? { kind: 'manual', carrier }
                        : { kind: 'connect', courier: carrier.courier === 'COLISSIMO' ? 'COLISSIMO' : 'ARAMEX' },
                    )
                  }
                  className="rounded-md text-xs"
                >
                  {t('edit')}
                </Button>
              </li>
            ))}
          </ul>
          <div className="mt-4">{addButton}</div>
        </>
      )}

      {open?.kind === 'add' && (
        <AddCarrierDialog
          carriers={carriers}
          onConnect={(courier) => setOpen({ kind: 'connect', courier })}
          onOther={(name) => setOpen({ kind: 'manual', carrier: null, name })}
          onClose={close}
          onSaved={onSaved}
        />
      )}
      {open?.kind === 'manual' && (
        <ManualCarrierModal carrier={open.carrier} initialName={open.name} onClose={close} onSaved={onSaved} />
      )}
      {open?.kind === 'connect' &&
        (open.courier === 'ARAMEX' ? (
          <AramexForm account={aramex} pickup={pickup} onClose={close} onSaved={onSaved} />
        ) : (
          <ColissimoForm account={colissimo} onClose={close} onSaved={onSaved} />
        ))}
    </>
  );
}

/** A small status pill: green only for a carrier that is on and working. */
function CarrierState({ carrier }: { carrier: Carrier }) {
  const t = useTranslations('settings');
  const [label, tone] = !carrier.enabled
    ? [t('carrierDisabled'), 'border-border text-muted-foreground']
    : carrier.lastTestOk === false
      ? [t('testFailed'), 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400']
      : [isManual(carrier) ? t('carrierEnabled') : t('carrierConnected'), 'border-green-200 bg-green-50 text-green-800 dark:border-green-900/60 dark:bg-green-950/40 dark:text-green-300'];
  return (
    <span className={`hidden shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium sm:inline ${tone}`}>
      {label}
    </span>
  );
}
