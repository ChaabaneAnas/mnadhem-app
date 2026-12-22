'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
import { shipmentCarrier } from '@/lib/carriers';
import { formatTND } from '@/lib/format';
import { remitShipments, setShipmentRemitted } from '../actions';

export interface AwaitingShipment {
  id: string;
  trackingNumber: string | null;
  courier: string;
  courierAccount: { name: string } | null;
  collectedCash: string | number | null;
  order: {
    reference: string;
    customerName: string;
    wilaya: string;
    codAmount: string | number;
  };
}

export function RemittanceTable({ shipments }: { shipments: AwaitingShipment[] }) {
  const t = useTranslations('remittance');
  const to = useTranslations('orders');
  const getError = useErrorMessage();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, startTransition] = useTransition();

  const allSelected = shipments.length > 0 && selected.size === shipments.length;
  const headerState = allSelected ? true : selected.size > 0 ? 'indeterminate' : false;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected((prev) =>
      prev.size === shipments.length ? new Set() : new Set(shipments.map((s) => s.id)),
    );
  }

  function markSelectedPaid() {
    const ids = [...selected];
    startTransition(async () => {
      try {
        const { remitted, skipped } = await remitShipments(ids);
        setSelected(new Set());
        if (skipped === 0) {
          toast({ variant: 'success', title: t('paidDone', { count: remitted }) });
        } else {
          toast({
            variant: 'warning',
            title: remitted > 0 ? t('paidPartial', { done: remitted, skipped }) : t('paidNone'),
            description: t('skippedReason'),
          });
        }
      } catch (err) {
        // The selection is kept so the merchant can retry the same parcels.
        toast({ variant: 'destructive', title: getError(err) });
      }
    });
  }

  function markOnePaid({ id, order }: AwaitingShipment) {
    startTransition(async () => {
      try {
        await setShipmentRemitted(id, true);
        setSelected((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        toast({
          variant: 'success',
          title: t('paidDone', { count: 1 }),
          description: order.reference,
          action: { label: t('undo'), onClick: () => undoPaid(id, order.reference) },
        });
      } catch (err) {
        toast({ variant: 'destructive', title: getError(err) });
      }
    });
  }

  function undoPaid(id: string, reference: string) {
    startTransition(async () => {
      try {
        await setShipmentRemitted(id, false);
        toast({ title: t('undone', { reference }) });
      } catch (err) {
        toast({ variant: 'destructive', title: getError(err) });
      }
    });
  }

  if (shipments.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-card p-8 text-center">
        <p className="text-sm text-muted-foreground">{t('allSettled')}</p>
      </div>
    );
  }

  const amountOf = (s: AwaitingShipment) => Number(s.collectedCash ?? s.order.codAmount);
  const selectedTotal = shipments
    .filter((s) => selected.has(s.id))
    .reduce((sum, s) => sum + amountOf(s), 0);

  const markRowButton = (s: AwaitingShipment, variant: 'ghost' | 'outline') => (
    <Button
      variant={variant}
      size="sm"
      className="text-xs"
      disabled={pending}
      onClick={() => markOnePaid(s)}
      aria-label={`${t('markPaidRow')} ${s.order.reference}`}
    >
      {t('markPaidRow')}
    </Button>
  );

  return (
    <div className="rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <span className="text-sm text-muted-foreground">
          {selected.size > 0
            ? t('selectedSummary', { count: selected.size, amount: formatTND(selectedTotal) })
            : t('selectPrompt')}
        </span>
        <Button
          size="sm"
          className="text-xs"
          disabled={selected.size === 0 || pending}
          onClick={markSelectedPaid}
        >
          {pending ? t('marking') : t('markPaid')}
        </Button>
      </div>

      {/* Phones: one card per parcel, so the amount and the button stay in view. */}
      <div className="sm:hidden">
        <label className="flex items-center gap-3 border-b border-border px-4 py-3 text-sm text-muted-foreground">
          <Checkbox checked={headerState} onCheckedChange={toggleAll} />
          {t('selectAll')}
        </label>
        <ul className="divide-y divide-border">
          {shipments.map((s) => (
            <li
              key={s.id}
              className={`flex items-start gap-3 p-4 ${selected.has(s.id) ? 'bg-muted/40' : ''}`}
            >
              <Checkbox
                checked={selected.has(s.id)}
                onCheckedChange={() => toggle(s.id)}
                aria-label={s.order.reference}
                className="mt-0.5"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="break-all text-sm font-medium text-foreground">
                    {s.order.reference}
                  </span>
                  <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                    {formatTND(amountOf(s))}
                  </span>
                </div>
                <p className="mt-1 text-sm text-foreground">{s.order.customerName}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {s.order.wilaya} · {shipmentCarrier(s)}
                  {s.trackingNumber && (
                    <>
                      {' · '}
                      <span className="font-mono">{s.trackingNumber}</span>
                    </>
                  )}
                </p>
                <div className="mt-3">{markRowButton(s, 'outline')}</div>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="hidden sm:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox checked={headerState} onCheckedChange={toggleAll} aria-label={t('selectAll')} />
              </TableHead>
              <TableHead className="text-start">{t('colReference')}</TableHead>
              <TableHead className="text-start">{t('colCarrier')}</TableHead>
              <TableHead className="text-start">{t('colTracking')}</TableHead>
              <TableHead className="text-start">{t('colCustomer')}</TableHead>
              <TableHead className="text-start">{t('colWilaya')}</TableHead>
              <TableHead className="text-start">{t('colAmount')}</TableHead>
              <TableHead className="w-24"><span className="sr-only">{to('colActions')}</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shipments.map((s) => (
              <TableRow key={s.id} data-state={selected.has(s.id) ? 'selected' : undefined}>
                <TableCell>
                  <Checkbox
                    checked={selected.has(s.id)}
                    onCheckedChange={() => toggle(s.id)}
                    aria-label={s.order.reference}
                  />
                </TableCell>
                <TableCell className="font-medium">{s.order.reference}</TableCell>
                <TableCell>{shipmentCarrier(s)}</TableCell>
                <TableCell className="font-mono text-xs">{s.trackingNumber ?? '—'}</TableCell>
                <TableCell>{s.order.customerName}</TableCell>
                <TableCell>{s.order.wilaya}</TableCell>
                <TableCell className="tabular-nums">
                  {formatTND(amountOf(s))}
                </TableCell>
                <TableCell>{markRowButton(s, 'ghost')}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
