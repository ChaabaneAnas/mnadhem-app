'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { useErrorMessage } from '@/lib/api-error';
import { updateOrderAddress } from '../actions';
import { AddressFields, WILAYAS, type AddressValues } from './address-fields';
import { PhoneField, phoneSchema } from './phone-field';
import type { Order } from './types';

type Values = AddressValues & { customerPhone: string };

/** Corrects an order's phone and address, while it has no label yet. */
export function FixAddressModal({ order, onClose }: { order: Order; onClose: () => void }) {
  const t = useTranslations('orders');
  const tv = useTranslations('validation');
  const tc = useTranslations('common');
  const getError = useErrorMessage();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Values>({
    resolver: zodResolver(
      z.object({
        customerPhone: phoneSchema(tv),
        wilaya: z.string().min(1, { message: tv('selectOne') }),
        commune: z.string().trim(),
        address: z.string().trim(),
      }),
    ),
    defaultValues: {
      customerPhone: order.customerPhone,
      // One the list does not have would show as blank, so it has to be chosen again.
      wilaya: WILAYAS.includes(order.wilaya) ? order.wilaya : '',
      commune: order.commune ?? '',
      address: order.address ?? '',
    },
  });
  const saving = form.formState.isSubmitting;

  async function save(values: Values) {
    setError(null);
    try {
      await updateOrderAddress(order.id, values);
      onClose();
    } catch (err) {
      setError(getError(err));
    }
  }

  return (
    <ResponsiveModal title={t('fixAddressTitle', { reference: order.reference })} onClose={onClose}>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(save)} noValidate className="space-y-4">
          <PhoneField />
          <AddressFields />
          {error && (
            <div role="alert" className="rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-xs text-danger">
              {error}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose} className="rounded-md text-xs">
              {tc('cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={saving} className="rounded-md text-xs font-medium">
              {saving ? tc('saving') : tc('save')}
            </Button>
          </div>
        </form>
      </Form>
    </ResponsiveModal>
  );
}
