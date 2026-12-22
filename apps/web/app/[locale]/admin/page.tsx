import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { adminRequest } from '@/lib/api';
import { formatDateTime, formatShortDate, formatTND } from '@/lib/format';
import { PageHeader, StatePill } from './_components/bits';
import { actionSummary } from './_components/action-summary';
import { tnd, type Overview, type QueuePayment } from './_lib';

export async function generateMetadata() {
  const t = await getTranslations('admin.nav');
  return { title: t('overview') };
}

const METHOD_COLOR = { BANK_TRANSFER: 'bg-chart-1', D17: 'bg-chart-3', CASH: 'bg-chart-5' } as const;

export default async function AdminOverviewPage() {
  const t = await getTranslations('admin');
  const tm = await getTranslations('billing.method');
  const [o, pending] = await Promise.all([
    adminRequest<Overview>('/admin/overview'),
    adminRequest<QueuePayment[]>('/admin/payments?status=PENDING'),
  ]);
  const recent = await Promise.all(o.recentActions.map(actionSummary));
  const methodTotal = o.byMethod.reduce((s, m) => s + m.amountMillimes, 0);

  const figures = [
    { label: t('overview.collected'), value: formatTND(tnd(o.collectedMillimes)), note: t('overview.payments', { count: o.collectedCount }), tone: 'text-accent' },
    { label: t('overview.monthly'), value: formatTND(tnd(o.monthlyMillimes)), note: t('overview.monthlyNote') },
    { label: t('overview.paying'), value: String(o.paying) },
    { label: t('overview.trial'), value: String(o.trial), note: o.trialConversion === null ? undefined : t('overview.conversion', { pct: Math.round(o.trialConversion * 100) }) },
    { label: t('overview.ending'), value: String(o.ending), note: t('overview.endingNote'), tint: o.ending > 0 ? 'border-warning-line bg-warning-soft' : undefined },
    { label: t('overview.readOnly'), value: String(o.readOnly), note: t('overview.readOnlyNote'), tint: o.readOnly > 0 ? 'border-danger-line bg-danger-soft' : undefined },
  ];

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader title={t('nav.overview')} subtitle={t('overview.subtitle')} />

      <section aria-label={t('overview.figures')} className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {figures.map((f) => (
          <div
            key={f.label}
            className={`rounded-lg border p-4 ${'tint' in f && f.tint ? f.tint : 'border-border bg-card'}`}
          >
            <p className="text-xs text-muted-foreground">{f.label}</p>
            <p className={`mt-1.5 text-xl font-semibold tabular-nums ${f.tone ?? 'text-foreground'}`}>{f.value}</p>
            {f.note && <p className="mt-0.5 text-[11px] text-muted-foreground">{f.note}</p>}
          </div>
        ))}
      </section>

      <div className="flex flex-wrap items-start gap-5">
        <section className="min-w-0 flex-[3_1_480px] rounded-lg border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold">{t('overview.waiting', { count: pending.length })}</h2>
            <Link href="/admin/review" className="text-sm font-medium text-accent hover:underline">{t('overview.openQueue')}</Link>
          </div>
          {pending.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">{t('review.empty')}</p>
          ) : (
            <ul className="divide-y divide-border">
              {pending.slice(0, 5).map((p) => (
                <li key={p.id}>
                  <Link href={`/admin/review?id=${p.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm hover:bg-muted/50">
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{p.workspace.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {tm(p.method)} · <span dir="ltr">{p.reference}</span> · {formatShortDate(p.createdAt)}
                      </span>
                    </span>
                    <span className="font-semibold tabular-nums">{formatTND(tnd(p.amountMillimes))}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="min-w-0 flex-[2_1_320px] rounded-lg border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold">{t('overview.endingSoon')}</h2>
            <Link href="/admin/subscriptions?view=ending" className="text-sm font-medium text-accent hover:underline">{t('overview.seeAll')}</Link>
          </div>
          {o.endingSoon.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">{t('overview.nothingEnding')}</p>
          ) : (
            <ul className="divide-y divide-border">
              {o.endingSoon.map((r) => (
                <li key={r.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <Link href={`/admin/subscriptions?ws=${r.id}`} className="min-w-0 flex-1 hover:underline">
                    <span className="font-medium">{r.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {r.planName} · {t('overview.until', { date: formatShortDate(r.paidUntil) })}
                    </span>
                  </Link>
                  <StatePill state={r.lifecycle} />
                  {r.phone && (
                    <a href={`tel:${r.phone}`} className="text-xs font-medium text-accent hover:underline">{t('call')}</a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="flex flex-wrap items-start gap-5">
        <section className="min-w-0 flex-[1_1_380px] rounded-lg border border-border bg-card p-4">
          <h2 className="mb-3 text-sm font-semibold">{t('overview.byMethod')}</h2>
          {methodTotal === 0 ? (
            <p className="text-sm text-muted-foreground">{t('overview.noPayments')}</p>
          ) : (
            <>
              <div
                className="flex h-3 overflow-hidden rounded-full bg-muted"
                role="img"
                aria-label={o.byMethod.map((m) => `${tm(m.method)} ${Math.round((m.amountMillimes / methodTotal) * 100)}%`).join(', ')}
              >
                {o.byMethod.map((m) => (
                  <div key={m.method} className={METHOD_COLOR[m.method]} style={{ width: `${(m.amountMillimes / methodTotal) * 100}%` }} />
                ))}
              </div>
              <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
                {o.byMethod.map((m) => (
                  <li key={m.method} className="flex items-center gap-1.5">
                    <span className={`h-2.5 w-2.5 rounded-sm ${METHOD_COLOR[m.method]}`} aria-hidden />
                    <b className="font-semibold text-foreground">{formatTND(tnd(m.amountMillimes))}</b> {tm(m.method)}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="min-w-0 flex-[1_1_380px] rounded-lg border border-border bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">{t('overview.latestActions')}</h2>
            <Link href="/admin/audit" className="text-sm font-medium text-accent hover:underline">{t('overview.seeAll')}</Link>
          </div>
          {o.recentActions.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('audit.empty')}</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {o.recentActions.map((a, i) => (
                <li key={a.id}>
                  <span className="text-xs tabular-nums text-muted-foreground">{formatDateTime(a.createdAt)}</span>{' '}
                  {recent[i]}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
