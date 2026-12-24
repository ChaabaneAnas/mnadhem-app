'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { Carrier } from '@/lib/carriers';
import { generateAwbs } from '../actions';
import type { Perform } from './use-fulfillment';

/** Asks which carrier makes the labels, when several could. */
export function LabelCarrierModal({
  orderIds,
  count,
  carriers,
  perform,
  pending,
  onClose,
}: {
  orderIds: string[];
  /** How many of the orders can get a label; the rest are reported as skipped. */
  count: number;
  carriers: Carrier[];
  perform: Perform;
  pending: boolean;
  onClose: () => void;
}) {
  const t = useTranslations('orders');
  const tc = useTranslations('common');
  const [carrierId, setCarrierId] = useState('');

  async function submit() {
    if (await perform('awb', () => generateAwbs(orderIds, carrierId))) onClose();
  }

  return (
    <ResponsiveModal title={t('awbTitle', { count })} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="space-y-4"
      >
        <div className="space-y-1.5">
          <Label htmlFor="label-carrier">{t('colCourier')}</Label>
          <Select value={carrierId} onValueChange={setCarrierId}>
            <SelectTrigger id="label-carrier" className="w-full">
              <SelectValue placeholder={t('shipChooseCarrier')} />
            </SelectTrigger>
            <SelectContent>
              {carriers.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose} className="rounded-md text-xs">
            {tc('cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={pending || !carrierId} className="rounded-md text-xs font-medium">
            {pending ? t('generating') : t('generateAwbs')}
          </Button>
        </div>
      </form>
    </ResponsiveModal>
  );
}
