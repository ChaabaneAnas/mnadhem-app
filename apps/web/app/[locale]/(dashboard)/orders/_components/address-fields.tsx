'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useFormContext } from 'react-hook-form';
import { FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { loadAreas } from '../actions';

export const WILAYAS = [
    'Ariana',
    'Beja',
    'Ben Arous',
    'Bizerte',
    'Gabes',
    'Gafsa',
    'Jendouba',
    'Kairouan',
    'Kasserine',
    'Kebili',
    'Kef',
    'Mahdia',
    'Manouba',
    'Medenine',
    'Monastir',
    'Nabeul',
    'Sfax',
    'Sidi Bouzid',
    'Siliana',
    'Sousse',
    'Tataouine',
    'Tozeur',
    'Tunis',
    'Zaghouan'
];

export interface AddressValues {
    wilaya: string;
    commune: string;
    address: string;
}

/** Governorate, area and street, for any form holding `AddressValues`. */
export function AddressFields() {
    const t = useTranslations('orders');
    const form = useFormContext<AddressValues>();

    // Some carriers only accept areas from their own list, so theirs are offered as suggestions.
    const wilaya = form.watch('wilaya');
    const [areas, setAreas] = useState<string[]>([]);
    useEffect(() => {
        if (!wilaya) return;
        let current = true;
        setAreas([]);
        loadAreas(wilaya)
            .then((names) => current && setAreas(names))
            .catch(() => {}); // Only suggestions: any area can still be typed.
        return () => {
            current = false;
        };
    }, [wilaya]);

    return (
        <>
            <FormField
                control={form.control}
                name="wilaya"
                render={({ field }) => (
                    <FormItem className="gap-1">
                        <FormLabel>
                            {t('wilayaLabel')}
                        </FormLabel>
                        <Select
                            onValueChange={field.onChange}
                            value={field.value}
                        >
                            <FormControl>
                                <SelectTrigger ref={field.ref} className="w-full">
                                    <SelectValue
                                        placeholder={t(
                                            'selectWilaya'
                                        )}
                                    />
                                </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                                {WILAYAS.map((w) => (
                                    <SelectItem
                                        key={w}
                                        value={w}
                                    >
                                        {w}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <FormMessage />
                    </FormItem>
                )}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 items-start gap-3">
                <FormField
                    control={form.control}
                    name="commune"
                    render={({ field }) => (
                        <FormItem className="gap-1">
                            <FormLabel>
                                {t('commune')}
                            </FormLabel>
                            <FormControl>
                                <Input
                                    placeholder="La Marsa"
                                    list="order-areas"
                                    autoComplete="off"
                                    {...field}
                                />
                            </FormControl>
                            <datalist id="order-areas">
                                {areas.map((area) => (
                                    <option key={area} value={area} />
                                ))}
                            </datalist>
                            {areas.length > 0 && (
                                <FormDescription>
                                    {t('areaHint')}
                                </FormDescription>
                            )}
                            <FormMessage />
                        </FormItem>
                    )}
                />
                <FormField
                    control={form.control}
                    name="address"
                    render={({ field }) => (
                        <FormItem className="gap-1">
                            <FormLabel>
                                {t('address')}
                            </FormLabel>
                            <FormControl>
                                <Input
                                    placeholder="Rue Ibn Khaldoun"
                                    {...field}
                                />
                            </FormControl>
                            <FormMessage />
                        </FormItem>
                    )}
                />
            </div>
        </>
    );
}
