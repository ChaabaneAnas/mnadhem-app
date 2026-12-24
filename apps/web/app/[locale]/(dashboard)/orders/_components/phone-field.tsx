'use client';

import { useTranslations } from 'next-intl';
import { useFormContext } from 'react-hook-form';
import { z } from 'zod';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';

/** `tv` translates the `validation` namespace. */
export const phoneSchema = (tv: ReturnType<typeof useTranslations<'validation'>>) =>
    z
        .string()
        .trim()
        .min(1, { message: tv('required') })
        // Deliberately permissive: it must look like a phone number
        // without ruling out the formats couriers actually accept.
        .regex(/^[\d\s+()-]+$/, { message: tv('phone') })
        .refine((v) => v.replace(/\D/g, '').length >= 8, {
            message: tv('phone')
        });

/** The customer's phone, for any form holding `customerPhone`. */
export function PhoneField() {
    const t = useTranslations('orders');
    const form = useFormContext<{ customerPhone: string }>();

    return (
        <FormField
            control={form.control}
            name="customerPhone"
            render={({ field }) => (
                <FormItem className="gap-1">
                    <FormLabel>{t('phone')}</FormLabel>
                    <FormControl>
                        <Input
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel"
                            dir="ltr"
                            className="rtl:text-right"
                            placeholder="20 123 456"
                            {...field}
                        />
                    </FormControl>
                    <FormMessage />
                </FormItem>
            )}
        />
    );
}
