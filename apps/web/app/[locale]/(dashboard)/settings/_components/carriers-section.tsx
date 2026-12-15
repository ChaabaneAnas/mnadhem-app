'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { isManual, type Carrier } from '@/lib/carriers';
import type { AramexAccountView } from '../actions';
import { AramexForm } from './aramex-form';
import { ManualCarrierModal } from './manual-carrier-modal';

/** The store's carriers. Manual ones open in a dialog, Aramex in its own form below. */
export function CarriersSection({
  carriers,
  aramex,
  onSaved,
}: {
  carriers: Carrier[];
  aramex: AramexAccountView;
  onSaved: () => void;
}) {
  const t = useTranslations('settings');
  const [modal, setModal] = useState<{ carrier: Carrier | null } | null>(null);
  const [aramexOpen, setAramexOpen] = useState(false);

  return (
    <>
      <div className="rounded-lg border border-border bg-card">
        {carriers.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">{t('noCarriers')}</p>
        ) : (
          <ul className="divide-y divide-border">
            {carriers.map((carrier) => (
              <li key={carrier.id} className="flex items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{carrier.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {isManual(carrier) ? t('carrierManual') : t('carrierAutomatic')}
                    {' · '}
                    <CarrierState carrier={carrier} />
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`${t('editCarrier')} ${carrier.name}`}
                  aria-expanded={isManual(carrier) ? undefined : aramexOpen}
                  onClick={() =>
                    isManual(carrier) ? setModal({ carrier }) : setAramexOpen((open) => !open)
                  }
                  className="rounded-md text-xs"
                >
                  {t('edit')}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="border-t border-border px-5 py-3">
          <Button
            size="sm"
            onClick={() => setModal({ carrier: null })}
            className="gap-1.5 rounded-md text-xs font-medium"
          >
            <Plus size={13} />
            {t('addCarrier')}
          </Button>
        </div>
      </div>

      {aramexOpen && <AramexForm account={aramex} onSaved={onSaved} />}

      {modal && (
        <ManualCarrierModal
          carrier={modal.carrier}
          carriers={carriers}
          onAramex={() => {
            setModal(null);
            setAramexOpen(true);
          }}
          onClose={() => setModal(null)}
          onSaved={onSaved}
        />
      )}
    </>
  );
}

function CarrierState({ carrier }: { carrier: Carrier }) {
  const t = useTranslations('settings');
  if (!carrier.enabled) return t('carrierDisabled');
  // Only an automatic carrier has a connection to test.
  if (carrier.lastTestOk === false)
    return <span className="text-red-700 dark:text-red-400">{t('testFailed')}</span>;
  if (carrier.lastTestOk) return t('testOk');
  return t('carrierEnabled');
}
