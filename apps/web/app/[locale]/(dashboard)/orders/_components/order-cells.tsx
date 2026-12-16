'use client';

import { useTranslations } from 'next-intl';
import { Clock, Phone, Repeat, Undo2 } from 'lucide-react';
import { CarrierMark } from '@/components/carrier-mark';
import { shipmentCarrier } from '@/lib/carriers';
import {
  ACTIVE_ORDER_STATUSES,
  orderStatusClasses,
  hasReturns,
  hoursInStatus,
  isStale,
  STALE_AFTER_DAYS,
} from '@/lib/order-status';
import type { Order, OrderLine } from './types';

/** "T-shirt coton · Blanc / M"; the variant is left out when it only repeats the product. */
export function lineName(line: OrderLine): string {
  const { name, product } = line.variant;
  return name && name !== 'Default' && name !== product.name ? `${product.name} · ${name}` : product.name;
}

/** The phone, tap to call: confirming the order by phone before it ships is most of COD's work. */
export function PhoneLinks({ order }: { order: Pick<Order, 'customerName' | 'customerPhone'> }) {
  const t = useTranslations('orders');
  return (
    <a
      href={`tel:${order.customerPhone.replace(/[^\d+]/g, '')}`}
      aria-label={t('callCustomer', { name: order.customerName })}
      className="inline-flex items-center gap-1 rounded-sm whitespace-nowrap text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
    >
      <Phone size={12} aria-hidden className="shrink-0" />
      <span dir="ltr" className="tabular-nums">
        {order.customerPhone}
      </span>
    </a>
  );
}

/** The first line, and how many more (under it, or after it on `oneLine`); every line in the tooltip. */
export function ItemsSummary({ items, oneLine = false }: { items: OrderLine[]; oneLine?: boolean }) {
  const t = useTranslations('orders');
  if (items.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <span title={items.map((line) => `${line.quantity}× ${lineName(line)}`).join('\n')} className="block min-w-0">
      {/* Quantity first, the name isolated: an Arabic name cannot drag "×2" to the wrong side. */}
      <span className="inline-flex max-w-full gap-1">
        <span className="shrink-0 tabular-nums text-muted-foreground">{items[0]!.quantity}×</span>
        <bdi className="truncate">{lineName(items[0]!)}</bdi>
        {oneLine && items.length > 1 && (
          <span className="shrink-0 text-muted-foreground">
            {/* "+1" where space is tight; read out in full, every line in the tooltip. */}
            <span aria-hidden className="tabular-nums">
              +{items.length - 1}
            </span>
            <span className="sr-only">{t('moreItems', { count: items.length - 1 })}</span>
          </span>
        )}
      </span>
      {!oneLine && items.length > 1 && (
        <span className="block text-xs text-muted-foreground">{t('moreItems', { count: items.length - 1 })}</span>
      )}
    </span>
  );
}

/** "5 h" under a day, then whole days. */
export function useFormatAge() {
  const t = useTranslations('orders');
  return (hours: number) =>
    hours < 24 ? t('ageHours', { count: hours }) : t('ageDays', { count: Math.floor(hours / 24) });
}

/**
 * The two things worth knowing before acting on an order, each as an icon with
 * a short label so nothing needs a hover: a customer who returned parcels
 * before (or a repeat customer), and how long the order has sat in its status.
 * Quiet when there is nothing to say.
 */
export function OrderSignals({
  order,
  now,
  align = 'start',
  warningsOnly = false,
  inline = false,
}: {
  order: Pick<Order, 'status' | 'statusChangedAt' | 'customer'>;
  now: number;
  align?: 'start' | 'end';
  /**
   * Lists show only what needs attention (returns, an overdue status), so an
   * empty cell means all is well; the details panel shows everything.
   */
  warningsOnly?: boolean;
  /** Side by side, on one line, instead of stacked. */
  inline?: boolean;
}) {
  const t = useTranslations('orders');
  const formatAge = useFormatAge();
  const { customer } = order;
  const history = t('customerHistory', { ...customer });
  const active = ACTIVE_ORDER_STATUSES.includes(order.status);
  const hours = hoursInStatus(order.statusChangedAt, now);
  const stale = isStale(order, now);
  const age = formatAge(hours);
  const ageText = stale
    ? `${t('inStatusFor', { age })}, ${t('overdue', { days: STALE_AFTER_DAYS[order.status]! })}`
    : t('inStatusFor', { age });

  const returns = hasReturns(order);
  const showHistory = returns || (!warningsOnly && customer.orders > 1);
  const showAge = active && (stale || !warningsOnly);
  if (!showHistory && !showAge) return null;
  return (
    <span
      className={`flex text-xs whitespace-nowrap ${
        inline ? 'items-center gap-2' : `flex-col gap-1 ${align === 'end' ? 'items-end' : 'items-start'}`
      }`}
    >
      {showHistory && (
        <span
          title={history}
          className={`inline-flex items-center gap-1 ${returns ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}
        >
          {returns ? <Undo2 size={12} aria-hidden /> : <Repeat size={12} aria-hidden />}
          <span aria-hidden className="tabular-nums">
            {returns ? `${customer.returned}/${customer.orders}` : `×${customer.orders}`}
          </span>
          <span className="sr-only">{history}</span>
        </span>
      )}
      {showAge && (
        <span
          title={ageText}
          className={`inline-flex items-center gap-1 ${stale ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}
        >
          <Clock size={12} aria-hidden />
          <span aria-hidden className="tabular-nums">{age}</span>
          <span className="sr-only">{ageText}</span>
        </span>
      )}
    </span>
  );
}

// From the carrier's pickup on: the parcel is out there, and its number is what gets chased.
const IN_CARRIER_HANDS: Order['status'][] = ['PROCESSING', 'DELIVERED', 'RETURNED'];

/**
 * The status, and under it the shipment: the carrier's mark, then the tracking
 * number a customer calls about once the carrier has the parcel (its name before).
 */
export function OrderStatusCell({ order }: { order: Pick<Order, 'status' | 'shipment'> }) {
  const ts = useTranslations('orderStatus');
  const carrier = order.shipment ? shipmentCarrier(order.shipment) : null;
  const tracking = IN_CARRIER_HANDS.includes(order.status) ? order.shipment?.trackingNumber : null;
  return (
    <span className="flex flex-col items-start gap-1">
      <span
        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${orderStatusClasses(order.status)}`}
      >
        {ts(order.status)}
      </span>
      {carrier && (
        <span title={carrier} className="inline-flex items-center gap-1.5 text-muted-foreground">
          <CarrierMark name={carrier} size="sm" />
          <span className="sr-only">{carrier}</span>
          {tracking ? (
            <span dir="ltr" className="font-mono text-[11px]">
              {tracking}
            </span>
          ) : (
            <span aria-hidden className="text-xs">
              {carrier}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
