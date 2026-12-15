'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { toast } from '@/hooks/use-toast';
import { errorCode, useErrorMessage } from '@/lib/api-error';
import { KNOWN_CARRIERS, type Carrier } from '@/lib/carriers';
import { createManualCarrier, updateManualCarrier } from '../actions';

/** Same rule as the API's `manual-carrier.dto.ts`. */
const TRACKING_URL = /^(https:\/\/[^\s{}/?#]+[/?#]\S*\{number\}\S*)?$/;

/**
 * Adds a carrier (pick a company, then confirm its details) or edits a manual one.
 * Aramex and Colissimo have their own forms, so choosing one only hands over to the caller.
 */
export function ManualCarrierModal({
  carrier,
  carriers,
  onAutomatic,
  onClose,
  onSaved,
}: {
  /** Null when adding. */
  carrier: Carrier | null;
  carriers: Carrier[];
  onAutomatic: (courier: 'ARAMEX' | 'COLISSIMO') => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('settings');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const getError = useErrorMessage();
  const [picking, setPicking] = useState(carrier === null);

  const schema = useMemo(
    () =>
      z.object({
        name: z
          .string()
          .trim()
          .min(1, { message: te('CARRIER_NAME_INVALID') })
          .max(60, { message: te('CARRIER_NAME_INVALID') }),
        trackingUrlTemplate: z
          .string()
          .trim()
          .max(500, { message: te('TRACKING_URL_INVALID') })
          .regex(TRACKING_URL, { message: te('TRACKING_URL_INVALID') }),
        enabled: z.boolean(),
      }),
    [te],
  );

  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: carrier?.name ?? '',
      trackingUrlTemplate: carrier?.trackingUrlTemplate ?? '',
      enabled: carrier?.enabled ?? true,
    },
  });

  async function onSubmit({ enabled, ...details }: z.infer<typeof schema>) {
    try {
      if (carrier) await updateManualCarrier(carrier.id, { ...details, enabled });
      else await createManualCarrier(details);
      toast({ variant: 'success', title: t('carrierSaved') });
      onSaved();
      onClose();
    } catch (err) {
      if (errorCode(err) === 'CARRIER_NAME_TAKEN') {
        form.setError('name', { message: getError(err) }, { shouldFocus: true });
      } else {
        toast({ variant: 'destructive', title: getError(err) });
      }
    }
  }

  function pick(name: string) {
    form.setValue('name', name);
    setPicking(false);
  }

  const taken = new Set(carriers.map((c) => c.name));

  return (
    <ResponsiveModal title={carrier ? t('editCarrier') : t('addCarrier')} onClose={onClose}>
      {picking ? (
        <>
          <p className="mb-3 text-xs text-muted-foreground">{t('pickCarrier')}</p>
          <div className="grid grid-cols-2 gap-2">
            {KNOWN_CARRIERS.map((name) => (
              <Button
                key={name}
                type="button"
                variant="outline"
                size="sm"
                disabled={taken.has(name)}
                onClick={() => pick(name)}
                className="rounded-md text-xs"
              >
                {name}
              </Button>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={carriers.some((c) => c.courier === 'ARAMEX')}
              onClick={() => onAutomatic('ARAMEX')}
              className="rounded-md text-xs"
            >
              Aramex
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={carriers.some((c) => c.courier === 'COLISSIMO')}
              onClick={() => onAutomatic('COLISSIMO')}
              className="rounded-md text-xs"
            >
              Colissimo
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => pick('')}
              className="col-span-2 rounded-md text-xs"
            >
              {t('carrierOther')}
            </Button>
          </div>
        </>
      ) : (
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem className="gap-1.5">
                  <FormLabel>{t('carrierName')}</FormLabel>
                  <FormControl>
                    <Input className="text-sm" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="trackingUrlTemplate"
              render={({ field }) => (
                <FormItem className="gap-1.5">
                  <FormLabel>{t('trackingLink')}</FormLabel>
                  <FormControl>
                    <Input
                      dir="ltr"
                      placeholder="https://example.tn/track/{number}"
                      className="font-mono text-sm"
                      {...field}
                    />
                  </FormControl>
                  <FormDescription className="text-xs">{t('trackingLinkHint')}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            {carrier && (
              <FormField
                control={form.control}
                name="enabled"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormControl>
                      <Checkbox
                        checked={field.value}
                        onCheckedChange={(checked) => field.onChange(checked === true)}
                      />
                    </FormControl>
                    <FormLabel>{t('carrierEnabled')}</FormLabel>
                  </FormItem>
                )}
              />
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClose}
                className="rounded-md text-xs"
              >
                {tc('cancel')}
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={form.formState.isSubmitting}
                className="rounded-md text-xs font-medium"
              >
                {form.formState.isSubmitting ? tc('saving') : tc('save')}
              </Button>
            </div>
          </form>
        </Form>
      )}
    </ResponsiveModal>
  );
}
