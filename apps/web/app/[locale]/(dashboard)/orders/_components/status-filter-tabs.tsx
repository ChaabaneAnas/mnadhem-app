'use client';

import { useTranslations } from 'next-intl';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ORDER_STATUS_SEQUENCE, type OrderStatus } from '@/lib/order-status';

/** The list the tabs filter; the page renders it with this id. */
export const ORDERS_PANEL = 'orders-panel';

/** A status, every order, or the active ones that need a look. */
export type StatusFilter = OrderStatus | 'ALL' | 'ATTENTION';

/**
 * Quick views over the order list. Selecting "Pending" then select-all is the
 * intended path to bulk AWB generation, so the counts matter: an empty status
 * tab still renders, showing the merchant there is nothing in that stage.
 */
export function StatusFilterTabs({
  value,
  counts,
  onChange,
}: {
  value: StatusFilter;
  counts: Record<StatusFilter, number>;
  onChange: (next: StatusFilter) => void;
}) {
  const t = useTranslations('orders');
  const ts = useTranslations('orderStatus');

  return (
    // min-w-0: inside a flex row the strip would otherwise grow past the screen instead of scrolling.
    <Tabs className="w-full min-w-0 sm:w-auto" value={value} onValueChange={(next) => onChange(next as StatusFilter)}>
      <TabsList>
        <TabsTrigger value="ALL" aria-controls={ORDERS_PANEL}>
          {t('filterAll')}
          <span className="tabular-nums">{counts.ALL}</span>
        </TabsTrigger>
        <TabsTrigger value="ATTENTION" aria-controls={ORDERS_PANEL}>
          {t('filterAttention')}
          <span
            className={`tabular-nums ${counts.ATTENTION > 0 ? 'font-medium text-warning' : ''}`}
          >
            {counts.ATTENTION}
          </span>
        </TabsTrigger>
        {ORDER_STATUS_SEQUENCE.map((status) => (
          <TabsTrigger key={status} value={status} aria-controls={ORDERS_PANEL}>
            {ts(status)}
            <span className="tabular-nums">{counts[status]}</span>
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
