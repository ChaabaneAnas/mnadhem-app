'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { AlertTriangle, ChevronDown, Copy, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
import type { CarrierConnection, CarrierFieldInfo } from '@/lib/carriers';
import { connectCarrier, turnOffCarrier, type PickupAddress } from '../actions';
import { PickupSummary } from './pickup-summary';

type Values = Record<string, string | boolean>;

/**
 * Connects any carrier with an API: its fields come from the API's catalog. One button
 * tests the details, and saves them and turns the carrier on only if they work.
 */
export function ConnectCarrierModal({
  courier,
  name,
  connection,
  enabled,
  lastTestFailed,
  pickup,
  onClose,
}: {
  courier: string;
  name: string;
  connection: CarrierConnection;
  enabled: boolean;
  lastTestFailed: boolean;
  pickup: PickupAddress;
  onClose: () => void;
}) {
  const t = useTranslations('settings');
  const tv = useTranslations('validation');
  const te = useTranslations('errors');
  const getError = useErrorMessage();
  const [values, setValues] = useState<Values>(() =>
    Object.fromEntries(connection.fields.map((f) => [f.key, f.value ?? (f.type === 'boolean' ? false : '')])),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<'connect' | 'off' | null>(null);
  const [failure, setFailure] = useState<string | null>(lastTestFailed ? (connection.lastTestError ?? '') : null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const main = connection.fields.filter((f) => !f.advanced);
  const advanced = connection.fields.filter((f) => f.advanced);

  function check(field: CarrierFieldInfo): string | null {
    const value = values[field.key];
    if (typeof value !== 'string') return null;
    const length = value.trim().length;
    // A blank field keeps what is saved, so it is only missing when nothing is.
    if (length === 0) return field.required && !field.stored ? tv('required') : null;
    if (field.length && (length < field.length.min || length > field.length.max)) return te(field.length.error);
    return null;
  }

  async function connect(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const found = connection.fields.flatMap((f) => {
      const error = check(f);
      return error ? [{ field: f, error }] : [];
    });
    setErrors(Object.fromEntries(found.map(({ field, error }) => [field.key, error])));
    if (found[0]) {
      if (found[0].field.advanced) setAdvancedOpen(true);
      const id = inputId(found[0].field);
      // After the Advanced section has opened, if that is where it is.
      requestAnimationFrame(() => document.getElementById(id)?.focus());
      return;
    }

    setBusy('connect');
    setFailure(null);
    try {
      const { ok, error } = await connectCarrier(courier, values);
      if (ok) {
        toast({ variant: 'success', title: t('connectedOk', { name }) });
        onClose();
        return;
      }
      setFailure(error ?? '');
    } catch (err) {
      setFailure(getError(err));
    }
    setBusy(null);
  }

  async function turnOff() {
    setBusy('off');
    try {
      await turnOffCarrier(courier);
      onClose();
    } catch (err) {
      setFailure(getError(err));
      setBusy(null);
    }
  }

  function copyWebhookUrl() {
    void navigator.clipboard.writeText(`${window.location.origin}${connection.webhookPath}`).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  const renderField = (field: CarrierFieldInfo) => (
    <Field
      key={field.key}
      field={field}
      value={values[field.key]!}
      error={errors[field.key]}
      onChange={(value) => setValues((v) => ({ ...v, [field.key]: value }))}
    />
  );

  return (
    <ResponsiveModal title={enabled ? name : t('connectNamed', { name })} onClose={onClose} width="sm:max-w-lg">
      <form onSubmit={connect} noValidate className="space-y-4">
        <dl className="grid grid-cols-3 gap-3 border-b border-border pb-4 text-xs">
          {[
            [t('summaryLabels'), connection.labelUrl ? t('pickupOnSite') : t('carrierAutomatic')],
            [t('summaryPickups'), connection.pickupUrl ? t('pickupOnSite') : t('pickupFromApp')],
            [t('summaryStatuses'), t('carrierAutomatic')],
          ].map(([term, detail]) => (
            <div key={term}>
              <dt className="text-muted-foreground">{term}</dt>
              <dd className="mt-0.5 font-medium text-foreground">{detail}</dd>
            </div>
          ))}
        </dl>

        <p className="text-xs text-muted-foreground">{t(connection.hint)}</p>
        {main.map(renderField)}

        {connection.needsPickupAddress && <PickupSummary pickup={pickup} />}

        {advanced.length > 0 && (
          <details
            open={advancedOpen}
            onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
            className="group rounded-md border border-border"
          >
            <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2.5 text-xs font-medium text-foreground [&::-webkit-details-marker]:hidden">
              <ChevronDown size={13} className="transition-transform group-open:rotate-180" />
              {t('advanced')}
            </summary>
            <div className="space-y-4 border-t border-border p-3">
              {connection.advancedHint && (
                <p className="flex gap-2 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-xs text-warning">
                  <AlertTriangle size={14} className="mt-px shrink-0" />
                  {t(connection.advancedHint)}
                </p>
              )}
              {advanced.filter((f) => f.type === 'boolean').map(renderField)}
              <div className="grid grid-cols-2 items-start gap-3">
                {advanced.filter((f) => f.type === 'text' && !f.secret).map(renderField)}
              </div>
              {connection.webhookPath && (
                <div>
                  <p className="text-xs font-medium text-foreground">{t('webhookUrl')}</p>
                  <p className="mt-0.5 mb-2 text-xs text-muted-foreground">{t('webhookUrlDesc')}</p>
                  <div className="flex items-center gap-2">
                    <code
                      dir="ltr"
                      className="min-w-0 flex-1 truncate rounded-md border border-border bg-muted px-2.5 py-2 font-mono text-xs text-muted-foreground"
                    >
                      {connection.webhookPath}
                    </code>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={copyWebhookUrl}
                      className="shrink-0 gap-1.5 rounded-md text-xs"
                    >
                      <Copy size={12} />
                      {copied ? t('copied') : t('copy')}
                    </Button>
                  </div>
                </div>
              )}
              {advanced.filter((f) => f.secret).map(renderField)}
            </div>
          </details>
        )}

        {/* Beside the button that caused it, so it is in view. */}
        {failure !== null && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-xs text-danger"
          >
            <XCircle size={14} className="mt-px shrink-0" />
            <div className="min-w-0">
              <p className="font-medium">{t('connectFailed', { name })}</p>
              {failure && <p className="mt-0.5 wrap-break-word">{failure}</p>}
            </div>
          </div>
        )}

        <div className="flex items-center gap-2">
          {enabled && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy !== null}
              onClick={turnOff}
              className="rounded-md text-xs"
            >
              {t('turnOff')}
            </Button>
          )}
          <Button type="submit" size="sm" disabled={busy !== null} className="ms-auto rounded-md text-xs font-medium">
            {busy === 'connect' ? t('testing') : enabled ? t('saveAndTest') : t('connectAndTest')}
          </Button>
        </div>
      </form>
    </ResponsiveModal>
  );
}

const inputId = (field: CarrierFieldInfo) => `carrier-${field.key}`;

/** A secret always starts empty; blank on save means "keep the saved one". */
function Field({
  field,
  value,
  error,
  onChange,
}: {
  field: CarrierFieldInfo;
  value: string | boolean;
  error: string | undefined;
  onChange: (value: string | boolean) => void;
}) {
  const t = useTranslations('settings');
  const id = inputId(field);
  const hint = field.hint && (
    <p id={`${id}-hint`} className="text-xs text-muted-foreground">
      {t(field.hint)}
    </p>
  );

  if (typeof value === 'boolean') {
    return (
      <div className="flex items-start gap-2">
        <Checkbox
          id={id}
          checked={value}
          onCheckedChange={(checked) => onChange(checked === true)}
          aria-describedby={field.hint ? `${id}-hint` : undefined}
          className="mt-0.5"
        />
        <div className="grid gap-0.5">
          <Label htmlFor={id}>{t(field.label)}</Label>
          {hint}
        </div>
      </div>
    );
  }

  const props = {
    id,
    value,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value),
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : field.hint ? `${id}-hint` : undefined,
  };
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className={error ? 'text-destructive' : undefined}>
        {t(field.label)}
        {!field.required && field.secret && <span className="font-normal text-muted-foreground"> ({t('optional')})</span>}
      </Label>
      {field.secret ? (
        <PasswordInput
          autoComplete="new-password"
          placeholder={field.stored ? t('secretKept') : undefined}
          className="font-mono text-sm"
          {...props}
        />
      ) : (
        <Input dir="ltr" autoComplete="off" className="text-sm rtl:text-right" {...props} />
      )}
      {hint}
      {error && (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
