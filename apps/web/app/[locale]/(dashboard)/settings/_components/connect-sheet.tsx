'use client';

import { useTranslations } from 'next-intl';
import { CheckCircle2, X, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ResponsiveSheet } from '@/components/ui/responsive-modal';
import { CarrierMark } from '@/components/carrier-mark';

/**
 * The side panel a carrier is connected in. The form inside owns its fields;
 * this owns the frame and the one primary action, "Connect and test".
 */
export function ConnectSheet({
  name,
  title,
  description,
  formId,
  connected,
  busy,
  submitting,
  onTurnOff,
  onClose,
  children,
}: {
  name: string;
  title: string;
  description: string;
  /** The form the primary button submits. */
  formId: string;
  connected: boolean;
  busy: boolean;
  submitting: boolean;
  onTurnOff: () => void;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const t = useTranslations('settings');
  const tc = useTranslations('common');

  return (
    <ResponsiveSheet title={title} onClose={onClose}>
      <div className="flex shrink-0 items-start gap-3 border-b border-border px-5 py-4">
        <CarrierMark name={name} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">{title}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onClose}
          aria-label={tc('close')}
          className="hidden text-muted-foreground transition-colors hover:bg-transparent hover:text-foreground sm:inline-flex"
        >
          <X size={16} />
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>

      <div className="flex shrink-0 items-center gap-2 border-t border-border px-5 py-4">
        {connected && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={onTurnOff}
            className="rounded-md text-xs"
          >
            {t('turnOff')}
          </Button>
        )}
        <Button
          type="submit"
          form={formId}
          size="sm"
          disabled={busy}
          className="ms-auto rounded-md text-xs font-medium"
        >
          {submitting ? t('testing') : connected ? t('saveAndTest') : t('connectAndTest')}
        </Button>
      </div>
    </ResponsiveSheet>
  );
}

/**
 * The outcome of the last connection test: the one just run, or else the one
 * stored on the account. The carrier's own reason is shown under a plain lead.
 */
export function TestResult({
  result,
  account,
  carrier,
}: {
  result: { ok: boolean; message: string | null } | null;
  account: { lastTestedAt: string | null; lastTestOk: boolean | null; lastTestError: string | null };
  carrier: string;
}) {
  const t = useTranslations('settings');
  const shown =
    result ?? (account.lastTestedAt ? { ok: account.lastTestOk === true, message: account.lastTestError } : null);
  if (!shown) return null;

  return shown.ok ? (
    <p role="status" className="flex items-start gap-2 rounded-md border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-800 dark:border-green-900/60 dark:bg-green-950/40 dark:text-green-300">
      <CheckCircle2 size={14} className="mt-px shrink-0" />
      {t('connectedOk', { name: carrier })}
    </p>
  ) : (
    <div role="alert" className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400">
      <XCircle size={14} className="mt-px shrink-0" />
      <div className="min-w-0">
        <p className="font-medium">{t('connectFailed', { name: carrier })}</p>
        {shown.message && <p className="mt-0.5 wrap-break-word">{shown.message}</p>}
      </div>
    </div>
  );
}
