import { getTranslations } from 'next-intl/server';
import { apiRequest } from '@/lib/api';
import { formatShortDate, formatTND } from '@/lib/format';
import { settingsAccess } from '../_components/settings-access';
import { RenewForm } from './renew-form';
import type { Billing, SubscriptionState } from './actions';

export async function generateMetadata() {
  const t = await getTranslations('billing');
  return { title: t('title') };
}

const STATE_TONE: Record<SubscriptionState, string> = {
  ACTIVE: 'border-success-line bg-success-soft text-accent',
  ENDING: 'border-warning-line bg-warning-soft text-warning',
  GRACE: 'border-caution-line bg-caution-soft text-caution',
  READ_ONLY: 'border-danger-line bg-danger-soft text-danger',
};

/** The workspace's prepaid subscription: where it stands, renewing it, and what was paid. */
export default async function BillingPage() {
  const t = await getTranslations('billing');
  const [billing, access] = await Promise.all([apiRequest<Billing>('/billing'), settingsAccess()]);
  const over = billing.ordersAllowed !== null && billing.ordersThisMonth > billing.ordersAllowed;
  const pending = billing.payments.some((p) => p.status === 'PENDING');

  return (
    <div className="max-w-2xl space-y-6 p-4 sm:p-6 lg:p-8">
      <div>
        <h1 className="text-xl font-semibold text-foreground">{t('title')}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">{t('subtitle')}</p>
      </div>

      <section className="rounded-lg border border-border bg-card p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold text-foreground">{billing.planName}</h2>
          <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${STATE_TONE[billing.state]}`}>
            {t(`state.${billing.state}`)}
          </span>
        </div>
        <dl className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">{t('paidUntil')}</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-foreground">{formatShortDate(billing.paidUntil)}</dd>
            <dd className="text-xs text-muted-foreground">
              {billing.daysLeft > 0 ? t('daysLeft', { count: billing.daysLeft }) : t('daysAgo', { count: -billing.daysLeft })}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('ordersThisMonth')}</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-foreground">
              {billing.ordersAllowed === null
                ? billing.ordersThisMonth
                : `${billing.ordersThisMonth} / ${billing.ordersAllowed}`}
            </dd>
            {over && <dd className="text-xs text-warning">{t('overLimit')}</dd>}
          </div>
        </dl>
      </section>

      <section className="rounded-lg border border-border bg-card p-5">
        <h2 className="mb-1 text-sm font-semibold text-foreground">{t('renewTitle')}</h2>
        {!access.manager ? (
          <p className="text-sm text-muted-foreground">{t('managersOnly')}</p>
        ) : pending ? (
          <p className="text-sm text-muted-foreground">{t('pendingNote')}</p>
        ) : (
          <>
            {billing.planLocked && <p className="text-sm text-muted-foreground">{t('planLocked')}</p>}
            <RenewForm currentPlan={billing.plan} prices={billing.prices} payTo={billing.payTo} />
          </>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold text-foreground">{t('history')}</h2>
        {billing.payments.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-5 text-sm text-muted-foreground">{t('noPayments')}</p>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
            {billing.payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
                <span className="tabular-nums text-muted-foreground">{formatShortDate(p.createdAt)}</span>
                <span className="min-w-0 flex-1 text-foreground">
                  {t(`plan.${p.plan}`)} · {t('months', { count: p.months })}
                  <span className="block text-xs text-muted-foreground">
                    {t(`method.${p.method}`)}
                    {p.reference && <span dir="ltr"> · {p.reference}</span>}
                  </span>
                </span>
                <span className="font-medium tabular-nums text-foreground">{formatTND(p.amountMillimes / 1000)}</span>
                <span className="w-24 text-end text-xs text-muted-foreground">{t(`status.${p.status}`)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
