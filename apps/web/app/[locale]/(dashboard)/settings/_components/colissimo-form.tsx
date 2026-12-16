'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { useErrorMessage } from '@/lib/api-error';
import {
  saveColissimoAccount,
  testColissimoAccount,
  type ColissimoAccountView,
} from '../actions';
import { ConnectSheet, TestResult } from './connect-sheet';

/**
 * Colissimo authenticates with two tokens from its dashboard (Paramètres → APIs).
 * Like Aramex's secrets they are never sent back, so the inputs start empty and a
 * blank one keeps the stored token.
 */
export function ColissimoForm({
  account,
  onClose,
  onSaved,
}: {
  account: ColissimoAccountView;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('settings');
  const tv = useTranslations('validation');
  const getError = useErrorMessage();
  const [addToken, setAddToken] = useState('');
  const [trackingToken, setTrackingToken] = useState('');
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState<'connect' | 'off' | null>(null);
  const [result, setResult] = useState<{ ok: boolean; message: string | null } | null>(null);
  const connected = account.id !== null && account.enabled;

  async function connect(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    // Turning it on without both tokens would only fail later, on the first label.
    const ready =
      (account.hasAddToken || addToken.trim() !== '') && (account.hasTrackingToken || trackingToken.trim() !== '');
    setMissing(!ready);
    if (!ready) return;

    setBusy('connect');
    setResult(null);
    try {
      await saveColissimoAccount({
        enabled: true,
        ...(addToken.trim() ? { addToken: addToken.trim() } : {}),
        ...(trackingToken.trim() ? { trackingToken: trackingToken.trim() } : {}),
      });
      setAddToken('');
      setTrackingToken('');
      const tested = await testColissimoAccount();
      setResult({ ok: tested.lastTestOk === true, message: tested.lastTestError });
      onSaved();
    } catch (err) {
      setResult({ ok: false, message: getError(err) });
    }
    setBusy(null);
  }

  async function turnOff() {
    setBusy('off');
    try {
      await saveColissimoAccount({ enabled: false });
      onSaved();
      onClose();
    } catch (err) {
      setResult({ ok: false, message: getError(err) });
      setBusy(null);
    }
  }

  return (
    <ConnectSheet
      name="Colissimo"
      title={connected ? 'Colissimo' : t('connectNamed', { name: 'Colissimo' })}
      description={t('colissimoHint')}
      formId="colissimo-form"
      connected={connected}
      busy={busy !== null}
      submitting={busy === 'connect'}
      onTurnOff={turnOff}
      onClose={onClose}
    >
      <form id="colissimo-form" onSubmit={connect} className="space-y-4">
        <TestResult result={result} account={account} carrier="Colissimo" />
        <TokenInput
          id="colissimo-add-token"
          label={t('colissimoAddToken')}
          stored={account.hasAddToken}
          value={addToken}
          onChange={setAddToken}
          error={missing && !account.hasAddToken && !addToken.trim() ? tv('required') : null}
        />
        <TokenInput
          id="colissimo-tracking-token"
          label={t('colissimoTrackingToken')}
          stored={account.hasTrackingToken}
          value={trackingToken}
          onChange={setTrackingToken}
          error={missing && !account.hasTrackingToken && !trackingToken.trim() ? tv('required') : null}
        />
      </form>
    </ConnectSheet>
  );
}

function TokenInput({
  id,
  label,
  stored,
  value,
  onChange,
  error,
}: {
  id: string;
  label: string;
  stored: boolean;
  value: string;
  onChange: (value: string) => void;
  error: string | null;
}) {
  const t = useTranslations('settings');
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className={error ? 'text-destructive' : undefined}>
        {label}
      </Label>
      <PasswordInput
        id={id}
        autoComplete="new-password"
        placeholder={stored ? t('secretKept') : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className="font-mono text-sm"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {error && (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
