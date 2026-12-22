'use client';

import { useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CarrierMark } from '@/components/carrier-mark';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
import { shipmentCarrier } from '@/lib/carriers';
import { formatTND } from '@/lib/format';
import { orderStatusClasses, type OrderStatus } from '@/lib/order-status';
import { Link } from '@/i18n/navigation';
import { getTrackingUrl } from '../actions';
import { lineName, OrderSignals, PhoneLinks } from './order-cells';
import type { OrderDetail } from './types';

/** Dates in the merchant's time zone, the same on the server render and in the browser. */
function useFormatDate() {
  const locale = useLocale();
  const format = new Intl.DateTimeFormat(`${locale}-TN`, {
    dateStyle: 'medium',
    timeStyle: 'short',
    hourCycle: 'h23',
    timeZone: 'Africa/Tunis',
  });
  return (iso: string) => format.format(new Date(iso));
}

function StatusBadge({ status }: { status: OrderStatus }) {
  const ts = useTranslations('orderStatus');
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${orderStatusClasses(status)}`}
    >
      {ts(status)}
    </span>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-border pt-4">
      <h3 className="mb-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1">
      <dt className="shrink-0 text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-end text-sm text-foreground">{children}</dd>
    </div>
  );
}

/**
 * Everything about one order: who, what, where it is, and how it got there.
 * Read-only; the actions stay in the list, where they work on many orders at once.
 */
export function OrderDetails({ order, now }: { order: OrderDetail; now: number }) {
  const t = useTranslations('orderDetails');
  const to = useTranslations('orders');
  const formatDate = useFormatDate();
  const getError = useErrorMessage();
  const [tracking, startTracking] = useTransition();
  const { shipment, customer } = order;

  function openTracking() {
    startTracking(async () => {
      try {
        const { url } = await getTrackingUrl(order.id);
        if (url) window.open(url, '_blank', 'noopener,noreferrer');
        else toast({ variant: 'default', title: to('noTrackingUrl') });
      } catch (err) {
        toast({ variant: 'destructive', title: getError(err) });
      }
    });
  }

  // Changes recorded since history began; older orders only know their current status's date.
  const changes = order.statusEvents.filter((e) => e.from !== null);
  const steps: { label: string; at: string; status?: OrderStatus; estimated?: boolean }[] = [
    { label: t('created'), at: order.createdAt },
    ...changes.map((e) => ({ label: '', status: e.to, at: e.createdAt })),
  ];
  if (changes.length === 0 && order.status !== 'PENDING_FULFILLMENT')
    steps.push({ label: '', status: order.status, at: order.statusChangedAt, estimated: true });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <StatusBadge status={order.status} />
        <OrderSignals order={order} now={now} />
        <span className="text-xs text-muted-foreground">
          {t('createdOn', { date: formatDate(order.createdAt) })} · {order.tenant.name}
        </span>
      </div>

      <Section title={t('customer')}>
        <p dir="auto" className="text-sm font-medium text-foreground">
          {order.customerName}
        </p>
        <p className="mt-1 text-sm">
          <PhoneLinks order={order} />
        </p>
        <p className="mt-2 text-sm text-foreground">
          {order.wilaya}
          {order.commune && ` · ${order.commune}`}
        </p>
        <p dir="auto" className="text-sm text-muted-foreground">
          {order.address || t('noAddress')}
        </p>
      </Section>

      <Section title={t('history')}>
        {order.otherOrders.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('firstOrder')}</p>
        ) : (
          <>
            <p
              className={`mb-2 text-sm ${customer.returned > 0 ? 'font-medium text-warning' : 'text-foreground'}`}
            >
              {to('customerHistory', { ...customer })}
            </p>
            <ul className="divide-y divide-border rounded-md border border-border">
              {order.otherOrders.map((other) => (
                <li key={other.id}>
                  <Link
                    href={`/orders/${other.id}`}
                    className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-muted"
                  >
                    <span className="min-w-0">
                      <span className="block font-mono text-xs text-foreground">{other.reference}</span>
                      <span className="text-xs text-muted-foreground">{formatDate(other.createdAt)}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-3">
                      <span className="tabular-nums">{formatTND(other.codAmount)}</span>
                      <StatusBadge status={other.status} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>

      <Section title={t('items')}>
        <ul className="divide-y divide-border">
          {order.items.map((line) => (
            <li key={line.variant.sku ?? lineName(line)} className="flex items-start justify-between gap-3 py-2">
              <span className="min-w-0">
                <bdi className="block text-sm text-foreground">{lineName(line)}</bdi>
                {line.variant.sku && (
                  <span dir="ltr" className="font-mono text-[11px] text-muted-foreground">
                    {line.variant.sku}
                  </span>
                )}
              </span>
              <span className="shrink-0 text-end text-sm tabular-nums">
                <span className="block text-foreground">{formatTND(Number(line.unitPrice) * line.quantity)}</span>
                <span className="text-xs text-muted-foreground">
                  {line.quantity} × {formatTND(line.unitPrice)}
                </span>
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex items-center justify-between border-t border-border pt-2">
          <span className="text-sm font-medium text-foreground">{t('codTotal')}</span>
          <span className="text-sm font-semibold tabular-nums text-foreground">{formatTND(order.codAmount)}</span>
        </div>
      </Section>

      <Section title={t('shipment')}>
        {!shipment ? (
          <p className="text-sm text-muted-foreground">{t('notShipped')}</p>
        ) : (
          <>
            <dl>
              <Field label={t('carrier')}>
                <span className="inline-flex items-center gap-1.5">
                  <CarrierMark name={shipmentCarrier(shipment)} size="sm" />
                  {shipmentCarrier(shipment)}
                </span>
              </Field>
              {shipment.trackingNumber && (
                <Field label={t('tracking')}>
                  <span dir="ltr" className="font-mono text-xs">
                    {shipment.trackingNumber}
                  </span>
                </Field>
              )}
              {shipment.awbGeneratedAt && <Field label={t('labelAt')}>{formatDate(shipment.awbGeneratedAt)}</Field>}
              {shipment.pickupScheduledAt && (
                <Field label={t('pickup')}>
                  {formatDate(shipment.pickupScheduledAt)}
                  {shipment.pickupReference && (
                    <span dir="ltr" className="ms-1 font-mono text-xs text-muted-foreground">
                      {shipment.pickupReference}
                    </span>
                  )}
                </Field>
              )}
              {shipment.collectedCash != null && (
                <Field label={t('collected')}>
                  <span className="tabular-nums">{formatTND(shipment.collectedCash)}</span>
                </Field>
              )}
              {order.status === 'DELIVERED' && (
                <Field label={t('remittedAt')}>
                  {shipment.remittedAt ? formatDate(shipment.remittedAt) : t('notRemitted')}
                </Field>
              )}
            </dl>
            {shipment.trackingNumber && (
              <Button size="sm" variant="outline" className="mt-3" disabled={tracking} onClick={openTracking}>
                <ExternalLink size={13} />
                {t('trackParcel')}
              </Button>
            )}
          </>
        )}
      </Section>

      <Section title={t('timeline')}>
        <ol className="space-y-3 border-s border-border ps-4">
          {steps.map((step, i) => (
            <li key={i} className="relative">
              <span
                aria-hidden
                className={`absolute -start-[21px] top-1.5 size-2.5 rounded-full border-2 border-card ${i === steps.length - 1 ? 'bg-primary' : 'bg-border'}`}
              />
              <div className="flex flex-wrap items-center gap-2">
                {step.status ? (
                  <StatusBadge status={step.status} />
                ) : (
                  <span className="text-sm text-foreground">{step.label}</span>
                )}
                <span className="text-xs tabular-nums text-muted-foreground">{formatDate(step.at)}</span>
              </div>
              {step.estimated && <p className="mt-0.5 text-xs text-muted-foreground">{t('estimated')}</p>}
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}
