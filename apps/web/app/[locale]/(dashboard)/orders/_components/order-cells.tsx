'use client';

import { useTranslations } from 'next-intl';
import { Clock, MessageCircle, Phone, Repeat, Undo2 } from 'lucide-react';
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

/**
 * wa.me wants the number in international form without "+". A bare 8-digit
 * number is Tunisian, the market this app serves.
 */
export function whatsappUrl(phone: string): string | null {
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 8) digits = `216${digits}`;
  return digits.length >= 10 ? `https://wa.me/${digits}` : null;
}

/** The phone, tap to call, with WhatsApp beside it: confirming the order before it ships is most of COD's work. */
export function PhoneLinks({ order }: { order: Pick<Order, 'customerName' | 'customerPhone'> }) {
  const t = useTranslations('orders');
  const wa = whatsappUrl(order.customerPhone);
  const link =
    'inline-flex items-center gap-1 rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11';
  return (
    <span className="inline-flex items-center gap-3 whitespace-nowrap">
      <a
        href={`tel:${order.customerPhone.replace(/[^\d+]/g, '')}`}
        aria-label={t('callCustomer', { name: order.customerName })}
        className={link}
      >
        <Phone size={12} aria-hidden className="shrink-0" />
        <span dir="ltr" className="tabular-nums">
          {order.customerPhone}
        </span>
      </a>
      {wa && (
        <a
          href={wa}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t('whatsappCustomer', { name: order.customerName })}
          title={t('whatsappCustomer', { name: order.customerName })}
          className={link}
        >
          <MessageCircle size={13} aria-hidden />
        </a>
      )}
    </span>
  );
}

/** The first line, and how many more; every line in the tooltip. */
export function ItemsSummary({ items }: { items: OrderLine[] }) {
  const t = useTranslations('orders');
  if (items.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <span title={items.map((line) => `${line.quantity}× ${lineName(line)}`).join('\n')} className="block min-w-0">
      {/* Quantity first, the name isolated: an Arabic name cannot drag "×2" to the wrong side. */}
      <span className="inline-flex max-w-full gap-1">
        <span className="shrink-0 tabular-nums text-muted-foreground">{items[0]!.quantity}×</span>
        <bdi className="truncate">{lineName(items[0]!)}</bdi>
      </span>
      {items.length > 1 && (
        <span className="block text-xs text-muted-foreground">{t('moreItems', { count: items.length - 1 })}</span>
      )}
    </span>
  );
}

/** Whether OrderSignals has anything to show. */
export function hasSignals(order: Pick<Order, 'status' | 'customer'>): boolean {
  return ACTIVE_ORDER_STATUSES.includes(order.status) || order.customer.orders > 1;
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
}: {
  order: Pick<Order, 'status' | 'statusChangedAt' | 'customer'>;
  now: number;
  align?: 'start' | 'end';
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
  return (
    <span
      className={`flex flex-col gap-1 text-xs whitespace-nowrap ${align === 'end' ? 'items-end' : 'items-start'}`}
    >
      {(returns || customer.orders > 1) && (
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
      {active && (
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

/**
 * The status, and under it the shipment: the carrier's mark, then the tracking
 * number a customer calls about (or the carrier's name before there is one).
 */
export function OrderStatusCell({ order }: { order: Pick<Order, 'status' | 'shipment'> }) {
  const ts = useTranslations('orderStatus');
  const carrier = order.shipment ? shipmentCarrier(order.shipment) : null;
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
          {order.shipment?.trackingNumber ? (
            <span dir="ltr" className="font-mono text-[11px]">
              {order.shipment.trackingNumber}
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
