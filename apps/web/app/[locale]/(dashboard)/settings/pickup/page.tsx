'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useForm, type Control } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
import { PICKUP_REQUIRED } from '../_components/pickup-summary';
import { getPickup, savePickup, type PickupAddress } from '../actions';

type Field = keyof PickupAddress;
type Values = Record<Field, string>;

const EMPTY: Values = {
  pickupCompany: '',
  pickupContactName: '',
  pickupPhone: '',
  pickupCellPhone: '',
  pickupEmail: '',
  pickupLine1: '',
  pickupCity: '',
  pickupStateCode: '',
  pickupPostCode: '',
  pickupCountryCode: '',
};

/** Starred, not enforced: a half-filled address still saves; only labels need it whole. */
const REQUIRED = new Set<Field>(PICKUP_REQUIRED);

/**
 * Where couriers collect parcels. One address for the whole store, read by
 * every carrier that needs it, so connecting a carrier never asks for it again.
 */
export default function PickupPage() {
  const t = useTranslations('settings');
  const tc = useTranslations('common');
  const tv = useTranslations('validation');
  const te = useTranslations('errors');
  const getError = useErrorMessage();
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [reloadCount, setReloadCount] = useState(0);
  const reload = useCallback(() => setReloadCount((n) => n + 1), []);

  const schema = useMemo(() => {
    const text = z.string().trim();
    return z.object({
      ...(Object.fromEntries(Object.keys(EMPTY).map((k) => [k, text])) as Record<Field, typeof text>),
      // Aramex rejects a shipment without a usable email (REQ24).
      pickupEmail: text.refine((v) => v === '' || z.string().email().safeParse(v).success, {
        message: tv('email'),
      }),
      pickupCountryCode: text.refine((v) => v === '' || /^[A-Za-z]{2}$/.test(v), {
        message: te('ARAMEX_COUNTRY_INVALID'),
      }),
    });
  }, [tv, te]);

  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: EMPTY });

  useEffect(() => {
    let cancelled = false;
    getPickup()
      .then((pickup) => {
        if (cancelled) return;
        form.reset(Object.fromEntries(Object.entries(pickup).map(([k, v]) => [k, v ?? ''])) as Values);
        setLoaded(true);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err);
      });
    return () => {
      cancelled = true;
    };
    // `form` is stable for the component's lifetime.
  }, [reloadCount, form]);

  async function onSubmit(values: Values) {
    try {
      await savePickup({ ...values, pickupCountryCode: values.pickupCountryCode.toUpperCase() });
      form.reset(values);
      toast({ variant: 'success', title: t('savedSuccess') });
    } catch (err) {
      toast({ variant: 'destructive', title: getError(err) });
    }
  }

  const field = (name: Field, label: string, props: { type?: string; ltr?: boolean; placeholder?: string } = {}) => (
    <TextField control={form.control} name={name} label={label} required={REQUIRED.has(name)} {...props} />
  );

  return (
    <div className="max-w-2xl p-4 sm:p-6 lg:p-8">
      <div className="mb-6">
        <h1 className="text-xl font-semibold text-foreground">{t('tabs.pickup')}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">{t('pickupSubtitle')}</p>
      </div>

      {loadError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400">
          <AlertCircle size={14} className="shrink-0" />
          <span className="min-w-0 flex-1">{getError(loadError)}</span>
          <Button size="sm" variant="outline" onClick={reload} className="rounded-md text-xs">
            {tc('retry')}
          </Button>
        </div>
      ) : !loaded ? (
        <Skeleton className="h-96 w-full rounded-lg" />
      ) : (
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 rounded-lg border border-border bg-card p-6">
            <fieldset className="space-y-3">
              <legend className="mb-3 text-sm font-semibold text-foreground">{t('pickupContact')}</legend>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {field('pickupCompany', t('shipperCompany'))}
                {field('pickupContactName', t('shipperContactName'))}
                {field('pickupPhone', t('shipperPhone'), { type: 'tel', ltr: true })}
                {field('pickupCellPhone', t('shipperCellPhone'), { type: 'tel', ltr: true })}
              </div>
              {field('pickupEmail', t('shipperEmail'), { type: 'email', ltr: true })}
            </fieldset>

            <hr className="border-border" />
            <fieldset className="space-y-3">
              <legend className="mb-3 text-sm font-semibold text-foreground">{t('pickupAddressLegend')}</legend>
              {field('pickupLine1', t('shipperLine1'))}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {field('pickupCity', t('shipperCity'))}
                {field('pickupPostCode', t('shipperPostCode'), { ltr: true })}
                {field('pickupStateCode', t('shipperStateCode'))}
                {field('pickupCountryCode', t('shipperCountryCode'), { ltr: true, placeholder: 'TN' })}
              </div>
            </fieldset>

            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-5">
              <Button
                type="submit"
                size="sm"
                disabled={form.formState.isSubmitting}
                className="rounded-md text-xs font-medium"
              >
                {form.formState.isSubmitting ? tc('saving') : tc('saveChanges')}
              </Button>
              <p className="text-xs text-muted-foreground">{t('pickupRequiredNote')}</p>
            </div>
          </form>
        </Form>
      )}
    </div>
  );
}

function TextField({
  control,
  name,
  label,
  required,
  type,
  ltr,
  placeholder,
}: {
  control: Control<Values>;
  name: Field;
  label: string;
  required: boolean;
  type?: string;
  ltr?: boolean;
  placeholder?: string;
}) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className="gap-1.5">
          <FormLabel>
            {label}
            {required && (
              <span aria-hidden className="ms-0.5 text-red-700 dark:text-red-400">
                *
              </span>
            )}
          </FormLabel>
          <FormControl>
            <Input
              type={type}
              inputMode={type === 'tel' ? 'tel' : undefined}
              dir={ltr ? 'ltr' : undefined}
              placeholder={placeholder}
              className={`text-sm ${ltr ? 'rtl:text-right' : ''}`}
              {...field}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
