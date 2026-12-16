'use client';

import { memo } from 'react';
import { useTranslations } from 'next-intl';
import { Checkbox } from '@/components/ui/checkbox';
import { shipmentCarrier } from '@/lib/carriers';
import { formatTND } from '@/lib/format';
import { orderStatusClasses } from '@/lib/order-status';
import { Link } from '@/i18n/navigation';
import { hasSignals, ItemsSummary, OrderSignals, PhoneLinks } from './order-cells';
import { OrderRowActions } from './order-row-actions';
import type { Order, OrderDialog } from './types';

/**
 * Phone layout for the same rows.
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
  return (
    <div
      className={`rounded-lg border bg-card p-4 transition-colors ${
        selected ? 'border-primary/50 bg-muted/40' : 'border-border'
      }`}
    >
      <div className="flex items-start gap-3">
        <Checkbox
          checked={selected}
          onCheckedChange={() => onToggle(order.id)}
          aria-label={`${t('selectRow')} ${order.reference}`}
          className="mt-0.5"
        />

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <Link
              href={`/orders/${order.id}`}
              // One per row: preloading them all costs a request each on every visit.
              prefetch={false}
              className="break-all rounded-sm font-mono text-xs text-foreground underline decoration-border underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {order.reference}
            </Link>
            <span
              className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-xs font-medium ${orderStatusClasses(order.status)}`}
            >
              {ts(order.status)}
            </span>
          </div>

          <dl className="mt-3 space-y-1.5">
            {showStore && <Row label={t('colStore')} value={order.tenant.name} />}
            <Row label={t('colCustomer')} value={order.customerName} />
            {hasSignals(order) && (
              <Row label={t('colSignals')} value={<OrderSignals order={order} now={now} align="end" />} />
            )}
            <Row label={t('colPhone')} value={<PhoneLinks order={order} />} />
            <Row label={t('items')} value={<ItemsSummary items={order.items} />} />
            <Row
              label={t('colWilaya')}
              value={order.commune ? `${order.wilaya} · ${order.commune}` : order.wilaya}
              muted
            />
            <Row
              label={t('colCodAmount')}
              value={formatTND(order.codAmount)}
              numeric
            />
            <Row
              label={t('colCourier')}
              value={
                order.shipment?.trackingNumber ? (
                  <>
                    {shipmentCarrier(order.shipment)}{' '}
                    <span dir="ltr" className="font-mono text-xs">
                      {order.shipment.trackingNumber}
                    </span>
                  </>
                ) : (
                  shipmentCarrier(order.shipment)
                )
              }
              muted
            />
          </dl>
        </div>

        <OrderRowActions
          order={order}
          onRun={onRun}
          onCancel={onCancel}
          onOpen={onOpen}
          hasAutomatic={hasAutomatic}
          disabled={pending}
        />
      </div>
    </div>
  );
});

function Row({
  label,
  value,
  muted,
  numeric,
}: {
  label: string;
  value: React.ReactNode;
  muted?: boolean;
  numeric?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <dt className="shrink-0 text-xs text-muted-foreground">{label}</dt>
      <dd
        className={`min-w-0 text-end text-sm break-words ${muted ? 'text-muted-foreground' : 'text-foreground'} ${numeric ? 'tabular-nums' : ''}`}
      >
        {value}
      </dd>
    </div>
  );
}
