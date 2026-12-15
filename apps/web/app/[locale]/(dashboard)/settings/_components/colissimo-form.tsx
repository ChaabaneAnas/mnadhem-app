'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
import {
  saveColissimoAccount,
  testColissimoAccount,
  type ColissimoAccountView,
} from '../actions';

/**
 * Colissimo authenticates with two tokens from its dashboard (Paramètres → APIs).
 * Like Aramex's secrets they are never sent back, so the inputs start empty and a
 * blank one keeps the stored token.
 */
export function ColissimoForm({
  account,
  onSaved,
}: {
  account: ColissimoAccountView;
  onSaved: () => void;
}) {
  const t = useTranslations('settings');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const getError = useErrorMessage();
  const [addToken, setAddToken] = useState('');
  const [trackingToken, setTrackingToken] = useState('');
  const [saving, startSaving] = useTransition();
  const [testing, startTesting] = useTransition();

  const hasAdd = account.hasAddToken || addToken.trim() !== '';
  const hasTracking = account.hasTrackingToken || trackingToken.trim() !== '';

  function save(enabled = account.enabled) {
    // Turning it on without both tokens would only fail later, on the first label.
    if (enabled && !(hasAdd && hasTracking)) {
      toast({ variant: 'destructive', title: te('COURIER_CREDENTIAL_MISSING') });
      return;
    }
    startSaving(async () => {
      try {
        await saveColissimoAccount({
          enabled,
          ...(addToken.trim() ? { addToken: addToken.trim() } : {}),
          ...(trackingToken.trim() ? { trackingToken: trackingToken.trim() } : {}),
        });
        setAddToken('');
        setTrackingToken('');
        toast({ variant: 'success', title: t('carrierSaved') });
        onSaved();
      } catch (err) {
        toast({ variant: 'destructive', title: getError(err) });
      }
    });
  }

  function test() {
    startTesting(async () => {
      try {
        const result = await testColissimoAccount();
        toast({
          variant: result.lastTestOk ? 'success' : 'destructive',
          title: result.lastTestOk ? t('testOk') : t('testFailed'),
          description: result.lastTestError ?? undefined,
        });
        onSaved();
      } catch (err) {
        toast({ variant: 'destructive', title: getError(err) });
      }
    });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      className="space-y-4 rounded-lg border border-border bg-card p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Colissimo</h3>
          <p className="mt-1 text-xs text-muted-foreground">{t('colissimoHint')}</p>
        </div>
        <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={account.enabled}
            disabled={saving}
            onChange={(e) => save(e.target.checked)}
            className="size-4 cursor-pointer accent-green-900 dark:accent-green-500"
          />
          {t('carrierEnabled')}
        </label>
      </div>

      {account.lastTestedAt && (
        <p
          className={`flex items-center gap-1.5 text-xs ${
            account.lastTestOk
              ? 'text-green-700 dark:text-green-400'
              : 'text-red-700 dark:text-red-400'
          }`}
        >
          {account.lastTestOk ? <Check size={12} /> : <X size={12} />}
          <span className="min-w-0 wrap-break-words">
            {account.lastTestOk ? t('testOk') : (account.lastTestError ?? t('testFailed'))}
          </span>
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2">
        <TokenInput
          id="colissimo-add-token"
          label={t('colissimoAddToken')}
          stored={account.hasAddToken}
          keepHint={t('apiCredentialKeep')}
          value={addToken}
          onChange={setAddToken}
        />
        <TokenInput
          id="colissimo-tracking-token"
          label={t('colissimoTrackingToken')}
          stored={account.hasTrackingToken}
          keepHint={t('apiCredentialKeep')}
          value={trackingToken}
          onChange={setTrackingToken}
        />
      </div>

      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <Button type="submit" size="sm" disabled={saving} className="rounded-md text-xs font-medium">
          {saving ? tc('saving') : tc('saveChanges')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={testing || !account.hasTrackingToken}
          onClick={test}
          className="rounded-md text-xs"
        >
          {testing ? t('testing') : t('testConnection')}
        </Button>
      </div>
    </form>
  );
}

function TokenInput({
  id,
  label,
  stored,
  keepHint,
  value,
  onChange,
}: {
  id: string;
  label: string;
  stored: boolean;
  keepHint: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="password"
        autoComplete="off"
        placeholder={stored ? keepHint : '••••••••'}
        className="font-mono text-sm"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
