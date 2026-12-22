'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { unstable_rethrow } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { Link } from '@/i18n/navigation';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
import { formatDateTime, formatShortDate, formatTND } from '@/lib/format';
import { reviewPayment } from '../actions';
import { tnd, type QueuePayment } from '../_lib';

/**
 * Pending payments, oldest first, with everything needed to decide beside
 * each: what to look for in the bank, what confirming will change, and the
 * workspace's last payments.
 */
export function ReviewClient({ pending, initialId }: { pending: QueuePayment[]; initialId?: string }) {
  const t = useTranslations('admin.review');
  const ta = useTranslations('admin');
  const tb = useTranslations('billing');
  const tc = useTranslations('common');
  const getError = useErrorMessage();
  const [selectedId, setSelectedId] = useState(initialId ?? pending[0]?.id);
  const [rejecting, setRejecting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, startBusy] = useTransition();

  // The details can be off screen: under the list on a phone, or above a long list scrolled down.
  const details = useRef<HTMLElement>(null);
  const showDetails = () => details.current?.scrollIntoView();
  useEffect(() => {
    if (initialId) showDetails();
  }, [initialId]);

  // After a decision the reviewed payment leaves the list: move on to the next one.
  const selected = pending.find((p) => p.id === selectedId) ?? pending[0];
  useEffect(() => {
    setRejecting(false);
    setConfirming(false);
    setReason('');
  }, [selected?.id]);

  function decide(decision: 'confirm' | 'reject') {
    if (!selected) return;
    setConfirming(false);
    const next = pending[pending.indexOf(selected) + 1]?.id;
    startBusy(async () => {
      try {
        await reviewPayment(selected.id, decision, decision === 'reject' ? reason.trim() || undefined : undefined);
        toast({ variant: 'success', title: decision === 'confirm' ? t('confirmed') : t('rejected') });
        setSelectedId(next);
      } catch (err) {
        // An expired console pass redirects to the code page: not an error to show.
        unstable_rethrow(err);
        toast({ variant: 'destructive', title: getError(err) });
      }
    });
  }

  if (!selected)
    return (
      <div className="p-4 sm:p-6 lg:p-8">
        <h1 className="text-xl font-semibold">{t('title')}</h1>
        <p className="mt-6 rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">{t('empty')}</p>
      </div>
    );

  const ws = selected.workspace;
  const planChanges = selected.plan !== ws.plan;

  return (
    <div className="flex min-h-svh flex-wrap">
      <aside aria-label={t('listLabel')} className="w-full border-b border-border bg-card md:w-80 md:flex-none md:border-e md:border-b-0">
        <div className="border-b border-border p-4">
          <h1 className="text-lg font-semibold">{t('title')}</h1>
          <p className="text-xs text-muted-foreground">{t('count', { count: pending.length })}</p>
        </div>
        <ul className="divide-y divide-border">
          {pending.map((p) => {
            const active = p.id === selected.id;
            return (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(p.id);
                    showDetails();
                  }}
                  aria-current={active ? 'true' : undefined}
                  className={`block w-full border-s-[3px] px-4 py-3 text-start text-sm transition-colors ${active ? 'border-accent bg-muted' : 'border-transparent hover:bg-muted/50'}`}
                >
                  <span className="flex justify-between gap-2">
                    <span dir="auto" className="truncate font-medium">{p.workspace.name}</span>
                    <span className="font-semibold tabular-nums">{formatTND(tnd(p.amountMillimes))}</span>
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {tb(`method.${p.method}`)} · {tb('months', { count: p.months })} · {formatShortDate(p.createdAt)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      <section ref={details} aria-label={ws.name} className="min-w-0 flex-[999_1_480px] space-y-5 p-4 sm:p-6 lg:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs text-muted-foreground">
              {t('declaredBy', {
                method: tb(`method.${selected.method}`),
                date: formatDateTime(selected.createdAt),
                who: selected.declaredBy?.name || selected.declaredBy?.email || '—',
              })}
            </p>
            <h2 className="mt-1 text-2xl font-semibold">{ws.name}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {ta(`kind.${ws.kind}`)} · {ta('storeCount', { count: ws.stores })} · {ta('since', { date: formatShortDate(ws.createdAt) })}
              {ws.pickupPhone && (
                <>
                  {' · '}
                  <a href={`tel:${ws.pickupPhone}`} dir="ltr" className="font-medium text-accent hover:underline">{ws.pickupPhone}</a>
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setRejecting((v) => !v)} aria-expanded={rejecting}>
              {t('notReceived')}
            </Button>
            <Button disabled={busy} onClick={() => setConfirming(true)}>
              {t('confirm', { amount: formatTND(tnd(selected.amountMillimes)) })}
            </Button>
          </div>
        </div>

        {confirming && (
          <ResponsiveModal title={t('confirmTitle')} onClose={() => setConfirming(false)}>
            <p className="text-sm text-pretty">
              {t('confirmBody', {
                name: ws.name,
                amount: formatTND(tnd(selected.amountMillimes)),
                date: formatShortDate(selected.paidUntilAfter),
              })}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setConfirming(false)}>{tc('cancel')}</Button>
              <Button onClick={() => decide('confirm')}>
                {t('confirm', { amount: formatTND(tnd(selected.amountMillimes)) })}
              </Button>
            </div>
          </ResponsiveModal>
        )}

        {rejecting && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              decide('reject');
            }}
            className="flex flex-wrap items-end gap-2 rounded-lg border border-border bg-card p-4"
          >
            <div className="min-w-0 flex-[1_1_280px] space-y-1.5">
              <Label htmlFor="reject-reason">{t('rejectReason')}</Label>
              <Input id="reject-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder={t('rejectPlaceholder')} />
            </div>
            <Button type="submit" variant="destructive" disabled={busy}>{t('markNotReceived')}</Button>
          </form>
        )}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="rounded-lg border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">{t('lookFor')}</p>
            <p dir="ltr" className="mt-1.5 font-mono text-lg font-semibold select-all rtl:text-right">{selected.reference}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t('expected', { amount: formatTND(tnd(selected.amountMillimes)) })}</p>
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">{t('afterConfirm')}</p>
            <p className="mt-1.5 text-lg font-semibold tabular-nums">
              {formatShortDate(ws.paidUntil)} <span className="font-normal text-muted-foreground rtl:inline-block rtl:rotate-180">→</span>{' '}
              <span className="text-accent">{formatShortDate(selected.paidUntilAfter)}</span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {tb(`plan.${selected.plan}`)} · {tb('months', { count: selected.months })}
              {planChanges && ` · ${t('planChange', { from: tb(`plan.${ws.plan}`), to: tb(`plan.${selected.plan}`) })}`}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">{t('ordersThisMonth')}</p>
            <p className="mt-1.5 text-lg font-semibold tabular-nums">
              {ws.ordersThisMonth}
              {ws.ordersAllowed !== null && <span className="text-sm font-normal text-muted-foreground"> / {ws.ordersAllowed}</span>}
            </p>
            {planChanges && (
              <p className="mt-1 text-xs text-muted-foreground">
                {ws.newPlanOrdersAllowed === null
                  ? t('newPlanUnlimited', { plan: tb(`plan.${selected.plan}`) })
                  : t('newPlanAllows', { plan: tb(`plan.${selected.plan}`), count: ws.newPlanOrdersAllowed })}
              </p>
            )}
          </div>
        </div>

        <section className="rounded-lg border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h3 className="text-sm font-semibold">{t('history')}</h3>
            <Link href={`/admin/subscriptions?ws=${ws.id}`} className="text-sm font-medium text-accent hover:underline">{t('openWorkspace')}</Link>
          </div>
          {selected.history.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">{t('firstPayment')}</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {selected.history.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
                  <span className="tabular-nums text-muted-foreground">{formatShortDate(h.createdAt)}</span>
                  <span className="min-w-0 flex-1">
                    {tb(`plan.${h.plan}`)} · {tb('months', { count: h.months })} · {tb(`method.${h.method}`)}
                  </span>
                  <span className="font-medium tabular-nums">{formatTND(tnd(h.amountMillimes))}</span>
                  <span className="w-24 text-end text-xs text-muted-foreground">{tb(`status.${h.status}`)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </section>
    </div>
  );
}
