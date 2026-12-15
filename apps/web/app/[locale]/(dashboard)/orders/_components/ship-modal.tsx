'use client';

import { useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Link } from '@/i18n/navigation';
import { shipmentCarrier, type Carrier } from '@/lib/carriers';
import { shipOrders } from '../actions';
import type { Order } from './types';
import type { Perform } from './use-fulfillment';

/**
 * Records that parcels were handed to a carrier. Orders that already have a label
 * keep its carrier and number, so only the others need a choice.
 */
export function ShipModal({
  orders,
  carriers,
  perform,
  pending,
  onClose,
}: {
  orders: Order[];
  carriers: Carrier[];
  perform: Perform;
  pending: boolean;
  onClose: () => void;
}) {
  const t = useTranslations('orders');
  const tc = useTranslations('common');
  const enabled = carriers.filter((c) => c.enabled);
  const [carrierId, setCarrierId] = useState(enabled.length === 1 ? enabled[0]!.id : '');
  const [numbers, setNumbers] = useState<Record<string, string>>({});

  const needsCarrier = orders.some((o) => !o.shipment);

  async function submit() {
    const done = await perform('ship', () =>
      shipOrders({
        courierAccountId: needsCarrier ? carrierId : undefined,
        orders: orders.map((o) => ({ orderId: o.id, trackingNumber: numbers[o.id] })),
      }),
    );
    // On failure the dialog stays, with the numbers already typed.
    if (done) onClose();
  }

  /** Barcode scanners end with Enter, which must move on rather than submit the batch. */
  function nextField(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter' || orders.length === 1) return;
    e.preventDefault();
    const fields = [
      ...(e.currentTarget.form?.querySelectorAll<HTMLInputElement>('input[data-tracking]') ?? []),
    ];
    fields[fields.indexOf(e.currentTarget) + 1]?.focus();
  }

  return (
    <ResponsiveModal title={t('shipTitle', { count: orders.length })} onClose={onClose}>
      {needsCarrier && enabled.length === 0 ? (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">{t('shipNoCarrier')}</p>
          <div className="flex justify-end">
            <Button asChild size="sm" className="rounded-md text-xs font-medium">
              <Link href="/settings">{t('shipAddCarrier')}</Link>
            </Button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="space-y-4"
        >
          {needsCarrier && (
            <div className="space-y-1.5">
              <Label htmlFor="ship-carrier">{t('colCourier')}</Label>
              <Select value={carrierId} onValueChange={setCarrierId}>
                <SelectTrigger id="ship-carrier" className="w-full">
                  <SelectValue placeholder={t('shipChooseCarrier')} />
                </SelectTrigger>
                <SelectContent>
                  {enabled.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <ul className="space-y-3">
            {orders.map((order) => (
              <li key={order.id} className="space-y-1.5">
                <Label
                  htmlFor={order.shipment ? undefined : `ship-${order.id}`}
                  className="flex min-w-0 gap-2 font-normal"
                >
                  <span className="shrink-0 font-mono text-xs">{order.reference}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {order.customerName}
                  </span>
                </Label>
                {order.shipment ? (
                  <p className="text-sm text-muted-foreground">
                    {shipmentCarrier(order.shipment)}{' '}
                    <bdi className="font-mono text-xs">{order.shipment.trackingNumber}</bdi>
                  </p>
                ) : (
                  <Input
                    id={`ship-${order.id}`}
                    data-tracking
                    dir="ltr"
                    maxLength={100}
                    autoComplete="off"
                    placeholder={t('shipTracking')}
                    value={numbers[order.id] ?? ''}
                    onChange={(e) => {
                      const { value } = e.target;
                      setNumbers((prev) => ({ ...prev, [order.id]: value }));
                    }}
                    onKeyDown={nextField}
                    className="font-mono text-sm"
                  />
                )}
              </li>
            ))}
          </ul>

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
              disabled={pending || (needsCarrier && !carrierId)}
              className="rounded-md text-xs font-medium"
            >
              {pending ? tc('saving') : t('markShipped')}
            </Button>
          </div>
        </form>
      )}
    </ResponsiveModal>
  );
}
