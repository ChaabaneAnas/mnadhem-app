'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/hooks/use-toast';
import { useRouter } from '@/i18n/navigation';
import { errorCode, useErrorMessage } from '@/lib/api-error';
import { formatTND } from '@/lib/format';
import { declarePayment, type Billing, type Plan } from './actions';

type Method = 'BANK_TRANSFER' | 'D17';

/**
 * Pick a plan and a period, pay by transfer or D17 outside the app, then give
 * the reference here. The subscription moves once we confirm the payment.
 */
export function RenewForm({ currentPlan, prices, payTo }: Pick<Billing, 'prices' | 'payTo'> & { currentPlan: Plan }) {
  const t = useTranslations('billing');
  const getError = useErrorMessage();
  const router = useRouter();
  const [plan, setPlan] = useState<Plan>((prices.find((p) => p.plan === currentPlan) ?? prices[0])?.plan ?? 'STARTER');
  const [months, setMonths] = useState(prices[0]?.periods.at(-1)?.months ?? 1);
  const [method, setMethod] = useState<Method>(payTo.rib ? 'BANK_TRANSFER' : 'D17');
  const [reference, setReference] = useState('');
  const [saving, startSaving] = useTransition();

  const periods = prices.find((p) => p.plan === plan)?.periods ?? [];
  const chosen = periods.find((p) => p.months === months);
  const payee = method === 'BANK_TRANSFER' ? payTo.rib : payTo.d17;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!chosen) return;
    startSaving(async () => {
      try {
        await declarePayment({ plan, months, method, reference: reference.trim(), amountMillimes: chosen.amountMillimes });
        toast({ variant: 'success', title: t('declared') });
      } catch (err) {
        toast({ variant: 'destructive', title: getError(err) });
        if (errorCode(err) === 'PRICE_CHANGED') router.refresh();
      }
    });
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="renew-plan">{t('planLabel')}</Label>
          <Select value={plan} onValueChange={(v) => setPlan(v as Plan)}>
            <SelectTrigger id="renew-plan" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {prices.map((p) => (
                <SelectItem key={p.plan} value={p.plan}>
                  {p.name} ·{' '}
                  {p.orders === null ? t('unlimitedOrders') : t('ordersPerMonth', { count: p.orders })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="renew-period">{t('periodLabel')}</Label>
          <Select value={String(months)} onValueChange={(v) => setMonths(Number(v))}>
            <SelectTrigger id="renew-period" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {periods.map((p) => (
                <SelectItem key={p.months} value={String(p.months)}>
                  {t('months', { count: p.months })}
                  {p.discount > 0 && ` · ${t('discount', { percent: Math.round(p.discount * 100) })}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="rounded-md border border-border bg-muted/40 px-4 py-3">
        <p className="text-xs text-muted-foreground">{t('total')}</p>
        <p className="text-xl font-semibold tabular-nums text-foreground">
          {chosen ? formatTND(chosen.amountMillimes / 1000) : '—'}
        </p>
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-1.5 text-sm font-medium text-foreground">{t('methodLabel')}</legend>
        <RadioGroup value={method} onValueChange={(v) => setMethod(v as typeof method)} className="flex flex-wrap gap-2">
          {(['BANK_TRANSFER', 'D17'] as const).map((m) => (
            <Label
              key={m}
              htmlFor={`method-${m}`}
              className={`cursor-pointer rounded-md border px-3 py-2 font-normal ${
                method === m ? 'border-foreground text-foreground' : 'border-border text-muted-foreground'
              }`}
            >
              <RadioGroupItem id={`method-${m}`} value={m} />
              {t(`method.${m}`)}
            </Label>
          ))}
        </RadioGroup>
        <p className="text-sm text-muted-foreground">
          {payee ? (
            <>
              {t(method === 'BANK_TRANSFER' ? 'payToRib' : 'payToD17')}{' '}
              <span dir="ltr" className="font-mono font-medium text-foreground select-all">{payee}</span>
            </>
          ) : (
            t('payToMissing')
          )}
        </p>
      </fieldset>

      <div className="space-y-1.5">
        <Label htmlFor="renew-reference">{t('referenceLabel')}</Label>
        <Input
          id="renew-reference"
          dir="ltr"
          required
          minLength={3}
          maxLength={120}
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          className="text-sm rtl:text-right"
        />
        <p className="text-xs text-muted-foreground">{t('referenceHint')}</p>
      </div>

      <Button type="submit" size="sm" disabled={saving || !chosen} className="rounded-md text-xs font-medium">
        {saving ? t('sending') : t('declare')}
      </Button>
    </form>
  );
}
