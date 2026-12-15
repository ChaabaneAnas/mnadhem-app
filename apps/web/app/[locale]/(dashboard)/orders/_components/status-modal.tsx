'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { formatTND } from '@/lib/format';
import { setOrderStatus } from '../actions';
import type { Order } from './types';
import type { Perform } from './use-fulfillment';

/** Confirms an outcome that cannot be undone, spelling out what it does to stock and cash. */
export function StatusModal({
  orders,
  event,
  perform,
  pending,
  onClose,
}: {
  orders: Order[];
  event: 'DELIVERED' | 'RETURNED';
  perform: Perform;
  pending: boolean;
  onClose: () => void;
}) {
  const t = useTranslations('orders');
  const tc = useTranslations('common');
  const delivered = event === 'DELIVERED';
  const label = delivered ? t('markDelivered') : t('markReturned');

  async function confirm() {
    const done = await perform(delivered ? 'deliver' : 'return', () =>
      setOrderStatus(
        orders.map((o) => o.id),
        event,
      ),
    );
    if (done) onClose();
  }

  return (
    <ResponsiveModal title={label} onClose={onClose}>
      <p className="mb-4 text-sm text-muted-foreground">
        {delivered
          ? t('deliverConfirm', {
              count: orders.length,
              amount: formatTND(orders.reduce((sum, o) => sum + Number(o.codAmount), 0)),
            })
          : t('returnConfirm', { count: orders.length })}
      </p>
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
          type="button"
          size="sm"
          disabled={pending}
          onClick={() => void confirm()}
          className="rounded-md text-xs font-medium"
        >
          {pending ? tc('saving') : label}
        </Button>
      </div>
    </ResponsiveModal>
  );
}
