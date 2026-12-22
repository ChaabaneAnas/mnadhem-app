'use client';

import { useState, useTransition } from 'react';
import { unstable_rethrow } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ResponsiveSheet } from '@/components/ui/responsive-modal';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Link, useRouter } from '@/i18n/navigation';
import { isRtl } from '@/i18n/routing';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
import { formatDateTime, formatShortDate, formatTND } from '@/lib/format';
import { StatePill } from '../_components/bits';
import { changeWorkspace, recordCash, saveNote } from '../actions';
import { PLANS, tnd, type Plan, type WorkspaceDetail } from '../_lib';

type Mode = null | 'cash' | 'extend' | 'plan' | 'price';

/**
 * One workspace over the list: who they are, what they paid, and every change
 * an admin can make. A side sheet on wide screens, a bottom drawer on phones;
 * closing it drops `?ws=` from the URL.
 */
export function WorkspaceSheet({ workspace: initial, closeHref }: { workspace: WorkspaceDetail; closeHref: string }) {
  const t = useTranslations('admin.panel');
  const router = useRouter();
  const locale = useLocale();
  const close = () => router.push(closeHref, { scroll: false });
  const ta = useTranslations('admin');
  const tb = useTranslations('billing');
  const getError = useErrorMessage();
  const [ws, setWs] = useState(initial);
  const [mode, setMode] = useState<Mode>(null);
  const [busy, start] = useTransition();
  const [note, setNote] = useState(initial.adminNote ?? '');

  // One small form at a time, opened from the buttons.
  const [plan, setPlan] = useState<Plan>(initial.plan);
  const [months, setMonths] = useState(1);
  const [days, setDays] = useState('7'); // text, so a minus sign can be typed
  const [price, setPrice] = useState(initial.customMonthlyMillimes === null ? '' : String(initial.customMonthlyMillimes / 1000));
  const [reason, setReason] = useState('');
  const [reference, setReference] = useState('');

  const run = (task: () => Promise<WorkspaceDetail>, done: string) =>
    start(async () => {
      try {
        const next = await task();
        setWs(next);
        setPrice(next.customMonthlyMillimes === null ? '' : String(next.customMonthlyMillimes / 1000));
        setDays('7');
        setMode(null);
        setReason('');
        setReference('');
        toast({ variant: 'success', title: done });
      } catch (err) {
        // An expired console pass redirects to the code page: not an error to show.
        unstable_rethrow(err);
        toast({ variant: 'destructive', title: getError(err) });
      }
    });

  const open = (m: Mode) => {
    setMode((cur) => (cur === m ? null : m));
    setReason('');
  };

  function submit(e: { preventDefault(): void }) {
    e.preventDefault();
    if (mode === 'cash') run(() => recordCash(ws.id, { plan, months, reference: reference.trim() || undefined }), t('cashRecorded'));
    if (mode === 'extend') run(() => changeWorkspace(ws.id, { kind: 'extend', days: Number(days), reason }), t('extended'));
    if (mode === 'plan') run(() => changeWorkspace(ws.id, { kind: 'plan', plan, reason }), t('planChanged'));
    if (mode === 'price') {
      const value = price.trim() === '' ? null : Math.round(Number(price.replace(',', '.')) * 1000);
      if (value !== null && (!Number.isFinite(value) || value < 0)) return toast({ variant: 'destructive', title: t('priceInvalid') });
      run(() => changeWorkspace(ws.id, { kind: 'custom-price', monthlyMillimes: value, reason }), t('priceSaved'));
    }
  }

  const reasonField = (
    <div className="space-y-1.5">
      <Label htmlFor="change-reason">{t('reason')}</Label>
      <Input id="change-reason" required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('reasonPlaceholder')} />
    </div>
  );
  const planSelect = (
    <div className="space-y-1.5">
      <Label htmlFor="panel-plan">{tb('planLabel')}</Label>
      <Select value={plan} onValueChange={(v) => setPlan(v as Plan)}>
        <SelectTrigger id="panel-plan" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PLANS.map((p) => (
            <SelectItem key={p} value={p}>{tb(`plan.${p}`)}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <ResponsiveSheet title={ws.name} onClose={close} side={isRtl(locale) ? 'left' : 'right'}>
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{ws.name}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            <span dir="ltr">{ws.slug}</span> · {ta(`kind.${ws.kind}`)} · {ta('since', { date: formatShortDate(ws.createdAt) })}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {ws.owners.map((o) => o.name || o.email).join(', ')}
            {ws.pickupPhone && (
              <>
                {' · '}
                <a href={`tel:${ws.pickupPhone}`} dir="ltr" className="font-medium text-accent hover:underline">{ws.pickupPhone}</a>
              </>
            )}
          </p>
        </div>
        <Button variant="ghost" size="icon-sm" onClick={close} aria-label={t('close')} className="shrink-0 text-muted-foreground hover:text-foreground">
          <X aria-hidden />
        </Button>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">

      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div><dt className="text-xs text-muted-foreground">{t('state')}</dt><dd className="mt-1"><StatePill state={ws.lifecycle} /></dd></div>
        <div><dt className="text-xs text-muted-foreground">{t('paidUntil')}</dt><dd className="mt-0.5 font-medium tabular-nums">{formatShortDate(ws.paidUntil)}</dd></div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('plan')}</dt>
          <dd className="mt-0.5 font-medium">
            {ws.planName}
            {ws.customMonthlyMillimes !== null && <span className="block text-xs font-normal text-muted-foreground">{t('customPrice', { amount: formatTND(tnd(ws.customMonthlyMillimes)) })}</span>}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('orders')}</dt>
          <dd className="mt-0.5 font-medium tabular-nums">{ws.ordersThisMonth}{ws.ordersAllowed !== null && <span className="font-normal text-muted-foreground"> / {ws.ordersAllowed}</span>}</dd>
        </div>
        <div><dt className="text-xs text-muted-foreground">{t('lifetime')}</dt><dd className="mt-0.5 font-medium tabular-nums">{formatTND(tnd(ws.lifetimeMillimes))}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{t('stores')}</dt><dd className="mt-0.5 font-medium">{ws.stores.length}</dd></div>
      </dl>

      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => open('cash')} aria-expanded={mode === 'cash'}>{t('recordCash')}</Button>
          <Button size="sm" variant="outline" onClick={() => open('extend')} aria-expanded={mode === 'extend'}>{t('extend')}</Button>
          <Button size="sm" variant="outline" onClick={() => open('plan')} aria-expanded={mode === 'plan'}>{t('changePlan')}</Button>
          <Button size="sm" variant="outline" onClick={() => open('price')} aria-expanded={mode === 'price'}>{t('setPrice')}</Button>
        </div>
        {mode && (
          <form onSubmit={submit} className="space-y-3 rounded-md border border-border bg-muted p-3">
            {mode === 'cash' && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  {planSelect}
                  <div className="space-y-1.5">
                    <Label htmlFor="panel-months">{tb('periodLabel')}</Label>
                    <Input id="panel-months" type="number" min={1} max={36} value={months} onChange={(e) => setMonths(Number(e.target.value))} />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="panel-ref">{t('cashNote')}</Label>
                  <Input id="panel-ref" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} />
                </div>
                <p className="text-xs text-muted-foreground">{t('cashHint')}</p>
              </>
            )}
            {mode === 'extend' && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="panel-days">{t('days')}</Label>
                  <Input id="panel-days" type="number" required min={-366} max={366} value={days} onChange={(e) => setDays(e.target.value)} />
                </div>
                {reasonField}
              </>
            )}
            {mode === 'plan' && (
              <>
                {planSelect}
                <p className="text-xs text-muted-foreground">{t('planHint')}</p>
                {reasonField}
              </>
            )}
            {mode === 'price' && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="panel-price">{t('pricePerMonth')}</Label>
                  <Input id="panel-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder={t('pricePlaceholder')} />
                </div>
                <p className="text-xs text-muted-foreground">{t('priceHint')}</p>
                {reasonField}
              </>
            )}
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={busy}>{t('save')}</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setMode(null)}>{t('cancel')}</Button>
            </div>
          </form>
        )}
        <p className="text-[11px] text-muted-foreground">{t('audited')}</p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(() => saveNote(ws.id, note), t('noteSaved'));
        }}
        className="space-y-1.5"
      >
        <Label htmlFor="panel-note">{t('note')}</Label>
        <Textarea id="panel-note" dir="auto" rows={3} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} />
        <Button type="submit" size="sm" variant="outline" disabled={busy || note === (ws.adminNote ?? '')}>{t('saveNote')}</Button>
      </form>

      <section>
        <h3 className="mb-2 text-xs font-semibold text-muted-foreground">{t('payments')}</h3>
        {ws.payments.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noPayments')}</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border text-sm">
            {ws.payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="min-w-0">
                  {formatShortDate(p.createdAt)} · {tb(`plan.${p.plan}`)} · {tb('months', { count: p.months })}
                  <span className="block text-xs text-muted-foreground">{tb(`method.${p.method}`)} · {tb(`status.${p.status}`)}</span>
                </span>
                <b className="font-semibold tabular-nums">{formatTND(tnd(p.amountMillimes))}</b>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-xs font-semibold text-muted-foreground">{t('activity')}</h3>
          <Link href={`/admin/audit?workspaceId=${ws.id}`} className="text-xs font-medium text-accent hover:underline">{t('allActivity')}</Link>
        </div>
        {ws.adminActions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noActivity')}</p>
        ) : (
          <ol className="space-y-2 text-sm">
            {ws.adminActions.slice(0, 8).map((a) => (
              <li key={a.id}>
                <span className="text-xs tabular-nums text-muted-foreground">{formatDateTime(a.createdAt)}</span>{' '}
                {ta(`audit.kind.${a.action}`)}
                {a.reason && <span className="block text-xs text-muted-foreground"><bdi>“{a.reason}”</bdi></span>}
              </li>
            ))}
          </ol>
        )}
      </section>
      </div>
    </ResponsiveSheet>
  );
}
