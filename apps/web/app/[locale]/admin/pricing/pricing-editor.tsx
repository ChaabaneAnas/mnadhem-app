'use client';

import { useEffect, useState, useTransition } from 'react';
import { unstable_rethrow } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
import { formatShortDate, formatTND } from '@/lib/format';
import { PageHeader } from '../_components/bits';
import { discardDraft, saveDraft, scheduleDraft, unschedule } from '../actions';
import { quote, tnd, type PeriodOption, type PlanPrice, type PriceListDraft, type PriceListVersion } from '../_lib';

const toForm = (v: PriceListVersion): PriceListDraft => ({
  plans: v.plans.map((p) => ({ ...p })),
  periods: v.periods.map((p) => ({ ...p })),
  trialDays: v.trialDays,
  graceDays: v.graceDays,
  warnDays: v.warnDays,
});

/** Today in Tunisia, as a date input holds it. */
const tunisToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Tunis' });

/**
 * Prices are edited as a draft, then scheduled for a date. Payments declared
 * from that date use it; time already paid, and payments already declared,
 * keep the price they had.
 */
export function PricingEditor({ versions }: { versions: PriceListVersion[] }) {
  const t = useTranslations('admin.pricing');
  const tc = useTranslations('admin');
  const tm = useTranslations('common');
  const getError = useErrorMessage();
  const live = versions.find((v) => v.status === 'LIVE')!;
  const draft = versions.find((v) => v.status === 'DRAFT');
  const saved = draft ?? live;
  const [form, setForm] = useState<PriceListDraft>(() => toForm(saved));
  const [date, setDate] = useState(tunisToday);
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, start] = useTransition();

  // After saving, scheduling or discarding, start again from what is stored now.
  useEffect(() => setForm(toForm(saved)), [saved.id, saved.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(saved));

  const setPlan = (i: number, patch: Partial<PlanPrice>) =>
    setForm((f) => ({ ...f, plans: f.plans.map((p, j) => (j === i ? { ...p, ...patch } : p)) }));
  const setPeriod = (i: number, patch: Partial<PeriodOption>) =>
    setForm((f) => ({ ...f, periods: f.periods.map((p, j) => (j === i ? { ...p, ...patch } : p)) }));

  const run = (task: () => Promise<void>, done: string) =>
    start(async () => {
      try {
        await task();
        toast({ variant: 'success', title: done });
      } catch (err) {
        // An expired console pass redirects to the code page: not an error to show.
        unstable_rethrow(err);
        toast({ variant: 'destructive', title: getError(err) });
      }
    });

  function schedule() {
    setConfirming(false);
    // Today means now; a later day starts at its midnight in Tunisia.
    const at = date === tunisToday() ? new Date() : new Date(`${date}T00:00:00+01:00`);
    run(async () => {
      if (dirty || !draft) await saveDraft(form);
      await scheduleDraft(at.toISOString(), reason.trim() || undefined);
      setReason('');
    }, t('scheduled'));
  }

  const changedPlans = form.plans.filter((p) => live.plans.find((l) => l.plan === p.plan)?.monthlyMillimes !== p.monthlyMillimes);
  const num = (v: string) => (v.trim() === '' ? 0 : Math.max(0, Math.round(Number(v.replace(',', '.')) || 0)));

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title={tc('nav.pricing')}
        subtitle={draft ? t('editingDraft', { version: draft.version, live: live.version }) : t('editingFrom', { live: live.version, date: live.effectiveFrom ? formatShortDate(live.effectiveFrom) : '—' })}
      >
        {draft && (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => run(discardDraft, t('discarded'))}>
            {t('discard')}
          </Button>
        )}
        <Button variant="outline" size="sm" disabled={busy || !dirty} onClick={() => run(() => saveDraft(form), t('saved'))}>
          {t('saveDraft')}
        </Button>
      </PageHeader>

      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-0 flex-[3_1_600px] space-y-5">
          <section className="rounded-lg border border-border bg-card">
            <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">{t('plans')}</h2>
            <Table className="min-w-[600px]">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col" className="w-[18%]">{t('planName')}</TableHead>
                  <TableHead scope="col" className="w-[25%]">{t('perMonth')}</TableHead>
                  <TableHead scope="col" className="w-[42%]">{t('ordersPerMonth')}</TableHead>
                  <TableHead scope="col" className="w-[15%]">{t('shown')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {form.plans.map((p, i) => {
                  const was = live.plans.find((l) => l.plan === p.plan)?.monthlyMillimes;
                  return (
                    <TableRow key={p.plan} className="hover:bg-transparent">
                      <TableCell className="font-medium">{p.name}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Input
                            aria-label={t('perMonthOf', { plan: p.name })}
                            inputMode="decimal"
                            value={String(tnd(p.monthlyMillimes))}
                            onChange={(e) => setPlan(i, { monthlyMillimes: num(e.target.value) * 1000 })}
                            className={was !== p.monthlyMillimes ? 'border-warning-line bg-warning-soft' : undefined}
                          />
                          <span className="text-xs text-muted-foreground">DT</span>
                        </div>
                      </TableCell>
                      <TableCell className="[&:has([role=checkbox])]:pe-6">
                        <div className="flex items-center gap-3">
                          <Input
                            aria-label={t('ordersOf', { plan: p.name })}
                            inputMode="numeric"
                            disabled={p.orders === null}
                            value={p.orders === null ? '' : String(p.orders)}
                            placeholder={t('noLimit')}
                            onChange={(e) => setPlan(i, { orders: Math.max(1, num(e.target.value)) })}
                          />
                          <div className="flex items-center gap-2">
                            <Checkbox id={`no-limit-${p.plan}`} checked={p.orders === null} onCheckedChange={(v) => setPlan(i, { orders: v === true ? null : 300 })} />
                            <Label htmlFor={`no-limit-${p.plan}`} className="text-xs font-normal whitespace-nowrap text-muted-foreground">{t('noLimit')}</Label>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Checkbox aria-label={t('shownOf', { plan: p.name })} checked={p.visible} onCheckedChange={(v) => setPlan(i, { visible: v === true })} />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            {changedPlans.length > 0 && (
              <p className="border-t border-warning-line bg-warning-soft px-4 py-2.5 text-xs text-warning">
                {t('grandfather', { plans: changedPlans.map((p) => p.name).join(', ') })}
              </p>
            )}
          </section>

          <section className="rounded-lg border border-border bg-card">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold">{t('periods')}</h2>
                <p className="text-xs text-muted-foreground">{t('rounding')}</p>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={form.periods.length >= 12}
                onClick={() => setForm((f) => ({ ...f, periods: [...f.periods, { months: Math.min(36, Math.max(...f.periods.map((p) => p.months), 0) + 1), discountPct: 0, offered: true }] }))}
              >
                <Plus size={14} aria-hidden />
                {t('addPeriod')}
              </Button>
            </div>
            <Table className="min-w-[600px]">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col" className="w-[14%]">{t('months')}</TableHead>
                  <TableHead scope="col" className="w-[16%]">{t('discount')}</TableHead>
                  {form.plans.map((p) => (
                    <TableHead key={p.plan} scope="col" className="w-[14%] text-end">{p.name}</TableHead>
                  ))}
                  <TableHead scope="col" className="w-[11%]">{t('offered')}</TableHead>
                  <TableHead scope="col" className="w-[10%] text-end">
                    <span className="sr-only">{t('remove')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {form.periods.map((period, i) => (
                  <TableRow key={i} className="hover:bg-transparent">
                    <TableCell>
                      <Input aria-label={t('monthsOf', { n: i + 1 })} type="number" min={1} max={36} value={period.months} onChange={(e) => setPeriod(i, { months: Math.min(36, Math.max(1, num(e.target.value))) })} />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <Input aria-label={t('discountOf', { months: period.months })} type="number" min={0} max={90} value={period.discountPct} onChange={(e) => setPeriod(i, { discountPct: Math.min(90, num(e.target.value)) })} />
                        <span className="text-xs text-muted-foreground">%</span>
                      </div>
                    </TableCell>
                    {form.plans.map((p) => (
                      <TableCell key={p.plan} className="text-end tabular-nums">
                        {formatTND(tnd(quote(p.monthlyMillimes, period.months, period.discountPct)))}
                      </TableCell>
                    ))}
                    <TableCell>
                      <Checkbox aria-label={t('offeredOf', { months: period.months })} checked={period.offered} onCheckedChange={(v) => setPeriod(i, { offered: v === true })} />
                    </TableCell>
                    <TableCell className="text-end">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t('removeOf', { months: period.months })}
                        disabled={form.periods.length <= 1}
                        onClick={() => setForm((f) => ({ ...f, periods: f.periods.filter((_, j) => j !== i) }))}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>

          <section className="grid grid-cols-1 gap-4 rounded-lg border border-border bg-card p-4 sm:grid-cols-3">
            <h2 className="text-sm font-semibold sm:col-span-3">{t('rules')}</h2>
            {(['trialDays', 'graceDays', 'warnDays'] as const).map((k) => (
              <div key={k} className="space-y-1.5">
                <Label htmlFor={`rule-${k}`}>{t(`rule.${k}`)}</Label>
                <div className="flex items-center gap-2">
                  <Input id={`rule-${k}`} type="number" min={0} max={k === 'trialDays' ? 90 : 60} value={form[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: num(e.target.value) }))} />
                  <span className="text-xs text-muted-foreground">{t('days')}</span>
                </div>
              </div>
            ))}
          </section>
        </div>

        <aside className="min-w-0 flex-[1_1_300px] space-y-5 lg:max-w-sm">
          <section className="space-y-3 rounded-lg border border-border bg-card p-4">
            <h2 className="text-sm font-semibold">{t('scheduleTitle')}</h2>
            <div className="space-y-1.5">
              <Label htmlFor="schedule-date">{t('startsOn')}</Label>
              <Input id="schedule-date" type="date" value={date} min={tunisToday()} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="schedule-reason">{t('why')}</Label>
              <Input id="schedule-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            <p className="text-xs text-muted-foreground">{t('scheduleHint')}</p>
            <Button className="w-full" disabled={busy || !date || (!dirty && !draft)} onClick={() => setConfirming(true)}>
              {t('schedule')}
            </Button>
            {confirming && (
              <ResponsiveModal title={t('confirmTitle')} onClose={() => setConfirming(false)}>
                <p className="text-sm text-pretty">
                  {date === tunisToday() ? t('confirmNow') : t('confirmFrom', { date: formatShortDate(`${date}T12:00:00+01:00`) })}
                </p>
                {changedPlans.length > 0 ? (
                  <ul className="mt-3 divide-y divide-border rounded-md border border-border text-sm">
                    {changedPlans.map((p) => (
                      <li key={p.plan} className="flex justify-between gap-3 px-3 py-2">
                        <span>{p.name}</span>
                        <span className="tabular-nums">
                          {t('priceChange', {
                            from: formatTND(tnd(live.plans.find((l) => l.plan === p.plan)?.monthlyMillimes ?? 0)),
                            to: formatTND(tnd(p.monthlyMillimes)),
                          })}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">{t('confirmSamePrices')}</p>
                )}
                <div className="mt-5 flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setConfirming(false)}>{tm('cancel')}</Button>
                  <Button onClick={schedule}>{t('schedule')}</Button>
                </div>
              </ResponsiveModal>
            )}
          </section>

          <section className="rounded-lg border border-border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold">{t('versions')}</h2>
            <ol className="space-y-3 text-sm">
              {versions.map((v) => (
                <li key={v.id} className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">
                      v{v.version} · {t(`status.${v.status}`)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {v.effectiveFrom ? t('from', { date: formatShortDate(v.effectiveFrom) }) : t('notScheduled')} · {t('paymentCount', { count: v.payments })}
                    </p>
                  </div>
                  {v.status === 'SCHEDULED' && (
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => run(() => unschedule(v.id), t('unscheduled'))}>
                      {t('unschedule')}
                    </Button>
                  )}
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}
