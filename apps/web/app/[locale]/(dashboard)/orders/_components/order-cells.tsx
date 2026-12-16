'use client';

import { useTranslations } from 'next-intl';
import { MessageCircle, Phone } from 'lucide-react';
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
