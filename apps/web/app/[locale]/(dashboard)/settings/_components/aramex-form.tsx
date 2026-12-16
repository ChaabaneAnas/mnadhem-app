'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useForm, type Control } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertTriangle, ChevronDown, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { useErrorMessage } from '@/lib/api-error';
import {
  saveAramexAccount,
  testAramexAccount,
  type AramexAccountView,
  type PickupAddress,
} from '../actions';
import { ConnectSheet, TestResult } from './connect-sheet';
import { PickupSummary } from './pickup-summary';

/**
 * Mirrors `UpdateAramexAccountDto`. The four values Aramex issues with the
 * contract are required to connect; secrets render empty and blank keeps the
 * stored one, so they are required only when nothing is stored yet.
 */
function useAramexSchema(stored: { hasPassword: boolean; hasAccountPin: boolean }) {
  const tv = useTranslations('validation');
  const te = useTranslations('errors');

  return useMemo(() => {
    const required = z.string().trim().min(1, { message: tv('required') });
    /** Blank, or exactly / at most `length` characters. */
    const code = (length: number, message: string, exact = true) =>
      z
        .string()
        .trim()
        .refine((v) => v.length === 0 || (exact ? v.length === length : v.length <= length), { message });
    const secret = (isStored: boolean) =>
      z.string().refine((v) => isStored || v.length > 0, { message: tv('required') });

    return z.object({
      testMode: z.boolean(),
      username: required,
      accountNumber: required,
      password: secret(stored.hasPassword),
      accountPin: secret(stored.hasAccountPin),
      accountEntity: code(3, te('ARAMEX_ENTITY_INVALID'), false),
      accountCountryCode: code(2, te('ARAMEX_COUNTRY_INVALID')),
      version: code(4, te('ARAMEX_VERSION_INVALID'), false),
      productGroup: code(3, te('ARAMEX_PRODUCT_GROUP_INVALID'), false),
      productType: code(3, te('ARAMEX_PRODUCT_TYPE_INVALID'), false),
      codCurrency: code(3, te('ARAMEX_CURRENCY_INVALID')),
      webhookSecret: z.string(),
    });
  }, [tv, te, stored.hasPassword, stored.hasAccountPin]);
}

type AramexFormValues = z.infer<ReturnType<typeof useAramexSchema>>;
type TextFieldName = Exclude<keyof AramexFormValues, 'testMode'>;

/**
 * Connect Aramex in one go: four fields, then one button that saves, turns the
 * carrier on and runs a real call against Aramex. Everything else has a
 * sensible default and waits under "Advanced"; the pickup address is the
 * store's, edited on its own page.
 */
export function AramexForm({
  account,
  pickup,
  onClose,
  onSaved,
}: {
  account: AramexAccountView;
  pickup: PickupAddress;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('settings');
  const getError = useErrorMessage();
  const [result, setResult] = useState<{ ok: boolean; message: string | null } | null>(null);
  const [turningOff, setTurningOff] = useState(false);
  const [copied, setCopied] = useState(false);
  const connected = account.id !== null && account.enabled;

  const schema = useAramexSchema(account);
  const form = useForm<AramexFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      testMode: account.testMode,
      username: account.username ?? '',
      accountNumber: account.accountNumber ?? '',
      password: '',
      accountPin: '',
      // Tunisia is the market: a first connection starts from its codes.
      accountEntity: account.accountEntity ?? 'TUN',
      accountCountryCode: account.accountCountryCode ?? 'TN',
      version: account.version,
      productGroup: account.productGroup,
      productType: account.productType,
      codCurrency: account.id ? account.codCurrency : 'TND',
      webhookSecret: '',
    },
  });

  async function connect({ password, accountPin, webhookSecret, ...rest }: AramexFormValues) {
    setResult(null);
    try {
      await saveAramexAccount({
        ...rest,
        enabled: true,
        // Omitted rather than sent blank, so the stored secret survives.
        ...(password ? { password } : {}),
        ...(accountPin ? { accountPin } : {}),
        ...(webhookSecret ? { webhookSecret } : {}),
      });
      form.resetField('password');
      form.resetField('accountPin');
      form.resetField('webhookSecret');
      const tested = await testAramexAccount();
      setResult({ ok: tested.lastTestOk === true, message: tested.lastTestError });
      onSaved();
    } catch (err) {
      setResult({ ok: false, message: getError(err) });
    }
  }

  async function turnOff() {
    setTurningOff(true);
    try {
      await saveAramexAccount({ enabled: false });
      onSaved();
      onClose();
    } catch (err) {
      setResult({ ok: false, message: getError(err) });
      setTurningOff(false);
    }
  }

  function copyWebhookUrl() {
    void navigator.clipboard.writeText(`${window.location.origin}${account.webhookPath}`).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  const busy = form.formState.isSubmitting || turningOff;

  return (
    <ConnectSheet
      name="Aramex"
      title={connected ? 'Aramex' : t('connectNamed', { name: 'Aramex' })}
      description={t('aramexCredentialsHint')}
      formId="aramex-form"
      connected={connected}
      busy={busy}
      submitting={form.formState.isSubmitting}
      onTurnOff={turnOff}
      onClose={onClose}
    >
      <Form {...form}>
        <form id="aramex-form" onSubmit={form.handleSubmit(connect)} className="space-y-5">
          <TestResult result={result} account={account} carrier="Aramex" />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField control={form.control} name="username" label={t('aramexUsername')} autoComplete="off" />
            <SecretField
              control={form.control}
              name="password"
              label={t('aramexPassword')}
              stored={account.hasPassword}
            />
            <TextField control={form.control} name="accountNumber" label={t('aramexAccountNumber')} mono />
            <SecretField
              control={form.control}
              name="accountPin"
              label={t('aramexAccountPin')}
              stored={account.hasAccountPin}
            />
          </div>

          <PickupSummary pickup={pickup} />

          <details className="group rounded-md border border-border">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2.5 text-xs font-medium text-foreground [&::-webkit-details-marker]:hidden">
              <ChevronDown size={13} className="transition-transform group-open:rotate-180" />
              {t('advanced')}
              <span className="ms-auto font-normal text-muted-foreground">{t('advancedHint')}</span>
            </summary>
            <div className="space-y-4 border-t border-border p-3">
              <FormField
                control={form.control}
                name="testMode"
                render={({ field }) => (
                  <FormItem className="flex items-start gap-2">
                    <FormControl>
                      <Checkbox
                        checked={field.value}
                        onCheckedChange={(checked) => field.onChange(checked === true)}
                        className="mt-0.5"
                      />
                    </FormControl>
                    <div>
                      <FormLabel>{t('aramexTestMode')}</FormLabel>
                      <p className="mt-0.5 text-xs text-muted-foreground">{t('aramexTestModeHint')}</p>
                    </div>
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-2 gap-3">
                <TextField control={form.control} name="accountEntity" label={t('aramexEntity')} placeholder="TUN" mono />
                <TextField
                  control={form.control}
                  name="accountCountryCode"
                  label={t('aramexCountryCode')}
                  placeholder="TN"
                  mono
                />
              </div>

              <div>
                <p className="text-xs font-medium text-foreground">{t('webhookUrl')}</p>
                <p className="mt-0.5 mb-2 text-xs text-muted-foreground">{t('webhookUrlDesc')}</p>
                <div className="flex items-center gap-2">
                  <code dir="ltr" className="min-w-0 flex-1 truncate rounded-md border border-border bg-muted px-2.5 py-2 font-mono text-xs text-muted-foreground">
                    {account.webhookPath}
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
              <SecretField
                control={form.control}
                name="webhookSecret"
                label={t('webhookSecret')}
                stored={account.hasWebhookSecret}
                optional
              />

              <div className="space-y-3 border-t border-border pt-4">
                <p className="text-xs font-medium text-foreground">{t('shippingDefaults')}</p>
                <p className="flex gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                  <AlertTriangle size={14} className="mt-px shrink-0" />
                  {t('shippingDefaultsWarning')}
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <TextField control={form.control} name="productGroup" label={t('aramexProductGroup')} placeholder="EXP" mono />
                  <TextField control={form.control} name="productType" label={t('aramexProductType')} placeholder="PPX" mono />
                  <TextField control={form.control} name="codCurrency" label={t('aramexCodCurrency')} placeholder="TND" mono />
                  <TextField control={form.control} name="version" label={t('aramexVersion')} placeholder="v1" mono />
                </div>
              </div>
            </div>
          </details>
        </form>
      </Form>
    </ConnectSheet>
  );
}

function TextField({
  control,
  name,
  label,
  placeholder,
  mono,
  autoComplete,
}: {
  control: Control<AramexFormValues>;
  name: TextFieldName;
  label: string;
  placeholder?: string;
  mono?: boolean;
  autoComplete?: string;
}) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className="gap-1.5">
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input
              dir={mono ? 'ltr' : undefined}
              placeholder={placeholder}
              autoComplete={autoComplete}
              className={`text-sm ${mono ? 'font-mono rtl:text-right' : ''}`}
              {...field}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/** Always renders empty; blank on save means "keep the stored value". */
function SecretField({
  control,
  name,
  label,
  stored,
  optional,
}: {
  control: Control<AramexFormValues>;
  name: TextFieldName;
  label: string;
  stored: boolean;
  optional?: boolean;
}) {
  const t = useTranslations('settings');
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className="gap-1.5">
          <FormLabel>
            {label}
            {optional && <span className="font-normal text-muted-foreground"> ({t('optional')})</span>}
          </FormLabel>
          <FormControl>
            <PasswordInput
              autoComplete="new-password"
              placeholder={stored ? t('secretKept') : undefined}
              className="font-mono text-sm"
              {...field}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
