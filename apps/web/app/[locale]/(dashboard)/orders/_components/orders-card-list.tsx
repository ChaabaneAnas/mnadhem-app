'use client';

import { memo } from 'react';
import { useTranslations } from 'next-intl';
import { Checkbox } from '@/components/ui/checkbox';
import { formatTND } from '@/lib/format';
import { orderStatusClasses } from '@/lib/order-status';
import { Link } from '@/i18n/navigation';
import { ItemsSummary, OrderSignals, PhoneLinks } from './order-cells';
import { OrderRowActions } from './order-row-actions';
import type { Order, OrderDialog } from './types';

/**
 * Phone layout for the same rows: three short lines, for working down the
 * list on a call or while packing. Who, how much, how to reach them, where the
 * order stands and what is in it; the rest is one tap away in the details panel.
 *
 * Carries the selection checkbox and the full action menu deliberately: the
 * desktop table and this list are the only two ways to reach the fulfillment
 * actions, and packing is often done phone-in-hand next to the parcels.
 */
export function OrdersCardList({
  orders,
  selectedIds,
  onToggle,
  onRun,
  onCancel,
  onOpen,
  hasAutomatic,
  pending,
  showStore = false,
  now,
}: {
  orders: Order[];
  selectedIds: Set<string>;
  onToggle: (id: string) => void;
  onRun: (action: 'awb' | 'pickup' | 'print', orderIds: string[]) => void;
  onCancel: (order: Order) => void;
  onOpen: (dialog: OrderDialog) => void;
  hasAutomatic: boolean;
  pending: boolean;
  showStore?: boolean;
  now: number;
}) {
  return (
    <div className="space-y-3 sm:hidden">
      {orders.map((order) => (
        <OrderCard
          key={order.id}
          order={order}
          selected={selectedIds.has(order.id)}
          onToggle={onToggle}
          onRun={onRun}
          onCancel={onCancel}
          onOpen={onOpen}
          hasAutomatic={hasAutomatic}
          pending={pending}
          showStore={showStore}
          now={now}
        />
      ))}
    </div>
  );
}

/** One row, memoised: ticking a checkbox re-renders only that row, not all of them. */
const OrderCard = memo(function OrderCard({
  order,
  selected,
  onToggle,
  onRun,
  onCancel,
  onOpen,
  hasAutomatic,
  pending,
  showStore,
  now,
}: {
  order: Order;
  selected: boolean;
  onToggle: (id: string) => void;
  onRun: (action: 'awb' | 'pickup' | 'print', orderIds: string[]) => void;
  onCancel: (order: Order) => void;
  onOpen: (dialog: OrderDialog) => void;
  hasAutomatic: boolean;
  pending: boolean;
  showStore: boolean;
  now: number;
}) {
  const t = useTranslations('orders');
  const ts = useTranslations('orderStatus');
  // The name's link covers the whole card (its ::after); the controls sit above it.
  const above = 'relative z-10';
  return (
    <div
      className={`relative rounded-lg border bg-card px-3 py-2.5 transition-colors ${
        selected ? 'border-primary/50 bg-muted/40' : 'border-border'
      }`}
    >
      <div className="flex items-start gap-3">
        <Checkbox
          checked={selected}
          onCheckedChange={() => onToggle(order.id)}
          aria-label={`${t('selectRow')} ${order.reference}`}
          className={`mt-0.5 ${above}`}
        />

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <Link
              href={`/orders/${order.id}`}
              // One per row: preloading them all costs a request each on every visit.
              prefetch={false}
              aria-label={`${order.customerName}, ${order.reference}`}
              // Cuts a long name at its end, whichever script it is in.
              dir="auto"
              className="min-w-0 truncate text-sm font-medium text-foreground outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
            >
              {order.customerName}
            </Link>
            <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
              {formatTND(order.codAmount)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className={above}>
                <PhoneLinks order={order} />
              </span>
              {showStore && <span className="truncate text-xs text-muted-foreground">{order.tenant.name}</span>}
            </div>
            <span
              className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-xs font-medium ${orderStatusClasses(order.status)}`}
            >
              {ts(order.status)}
            </span>
          </div>
          {/* Kept for packing next to the parcels, phone in hand. */}
          <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
            <div className="min-w-0">
              <ItemsSummary items={order.items} oneLine />
            </div>
            <span className="shrink-0">
              <OrderSignals order={order} now={now} warningsOnly inline />
            </span>
          </div>
        </div>

        <span className={above}>
          <OrderRowActions
            order={order}
            onRun={onRun}
            onCancel={onCancel}
            onOpen={onOpen}
            hasAutomatic={hasAutomatic}
            disabled={pending}
          />
        </span>
      </div>
    </div>
  );
});
