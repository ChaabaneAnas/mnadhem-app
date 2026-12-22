import { getTranslations } from 'next-intl/server';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Link } from '@/i18n/navigation';
import { adminRequest } from '@/lib/api';
import { formatShortDate, formatTND } from '@/lib/format';
import { cn } from '@/lib/utils';
import { PageHeader, PendingPill, StatePill } from '../_components/bits';
import { tnd, VIEWS, type SubscriptionsPage, type WorkspaceDetail } from '../_lib';
import { Filters, ViewTabs } from './controls';
import { ExportButton } from './export-button';
import { WorkspaceSheet } from './workspace-panel';

export async function generateMetadata() {
  const t = await getTranslations('admin.nav');
  return { title: t('subscriptions') };
}

type Params = { view?: string; q?: string; plan?: string; kind?: string; page?: string; ws?: string };

export default async function SubscriptionsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const t = await getTranslations('admin.subscriptions');
  const ta = await getTranslations('admin');
  const tb = await getTranslations('billing');

  const filters = new URLSearchParams();
  for (const k of ['view', 'q', 'plan', 'kind', 'page'] as const) if (params[k]) filters.set(k, params[k]!);
  const [list, detail] = await Promise.all([
    adminRequest<SubscriptionsPage>(`/admin/subscriptions?${filters}`),
    params.ws ? adminRequest<WorkspaceDetail>(`/admin/workspaces/${encodeURIComponent(params.ws)}`).catch(() => null) : null,
  ]);
  const view = (VIEWS as readonly string[]).includes(params.view ?? '') ? params.view! : 'all';
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));

  /** The current URL with some parameters changed; `undefined` removes one. */
  const href = (change: Partial<Params>) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...params, ...change })) if (v) next.set(k, v);
    const s = next.toString();
    return `/admin/subscriptions${s ? `?${s}` : ''}`;
  };

  return (
    <div className="space-y-4 p-4 sm:p-6 lg:p-8">
      <PageHeader title={ta('nav.subscriptions')} subtitle={t('subtitle', { count: list.counts.all ?? 0 })}>
        <ExportButton query={filters.toString()} />
      </PageHeader>

      <ViewTabs view={view} counts={list.counts} />
      <Filters q={params.q} plan={params.plan} kind={params.kind} />

      <div id="subscriptions-panel" role="tabpanel" aria-label={ta('nav.subscriptions')}>
        {list.rows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <>
            {/* Phones: who, where they stand and until when, without scrolling a table sideways. */}
            <ul className="space-y-3 md:hidden">
              {list.rows.map((r) => (
                <li key={r.id}>
                  <Link href={href({ ws: r.id })} className="block rounded-lg border border-border bg-card px-4 py-3 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                    <span className="flex items-start justify-between gap-3">
                      <bdi className="min-w-0 font-medium wrap-break-word">{r.name}</bdi>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <StatePill state={r.lifecycle} />
                        {r.pendingPayment && <PendingPill label={t('toCheck')} />}
                      </span>
                    </span>
                    <span className="mt-1 block text-xs tabular-nums text-muted-foreground">
                      {r.planName} · {ta('overview.until', { date: formatShortDate(r.paidUntil) })} · {t('col.orders')}: {r.ordersThisMonth}
                      {r.ordersAllowed !== null && ` / ${r.ordersAllowed}`}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <div className="hidden rounded-lg border border-border bg-card md:block">
              <Table className="min-w-[820px]">
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">{t('col.workspace')}</TableHead>
                    <TableHead scope="col">{t('col.plan')}</TableHead>
                    <TableHead scope="col">{t('col.state')}</TableHead>
                    <TableHead scope="col">{t('col.paidUntil')}</TableHead>
                    <TableHead scope="col">{t('col.orders')}</TableHead>
                    <TableHead scope="col" className="text-end">{t('col.lifetime')}</TableHead>
                    <TableHead scope="col">{t('col.lastMethod')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.rows.map((r) => {
                    const over = r.ordersAllowed !== null && r.ordersThisMonth > r.ordersAllowed;
                    const open = params.ws === r.id;
                    return (
                      <TableRow key={r.id} data-state={open ? 'selected' : undefined}>
                        <TableHead scope="row" className="h-auto min-w-40 py-2.5 text-sm font-medium tracking-normal whitespace-normal normal-case text-foreground">
                          <Link href={href({ ws: r.id })} aria-current={open ? 'true' : undefined} className="hover:underline">{r.name}</Link>
                          <span className="block text-[11px] font-normal text-muted-foreground">
                            <span dir="ltr">{r.slug}</span> · {ta(`kind.${r.kind}`)}
                            {r.kind === 'FULFILLMENT' && ` · ${ta('storeCount', { count: r.stores })}`}
                          </span>
                        </TableHead>
                        <TableCell>
                          {r.planName}
                          {r.customMonthlyMillimes !== null && <span className="block text-[11px] text-muted-foreground">{t('custom')}</span>}
                        </TableCell>
                        <TableCell>
                          <span className="flex flex-wrap gap-1">
                            <StatePill state={r.lifecycle} />
                            {r.pendingPayment && <PendingPill label={t('toCheck')} />}
                          </span>
                        </TableCell>
                        <TableCell className="tabular-nums">{formatShortDate(r.paidUntil)}</TableCell>
                        <TableCell className="tabular-nums">
                          {r.ordersThisMonth}
                          {r.ordersAllowed !== null && <span className={cn(over ? 'font-medium text-warning' : 'text-muted-foreground')}> / {r.ordersAllowed}</span>}
                        </TableCell>
                        <TableCell className="text-end tabular-nums">{formatTND(tnd(r.lifetimeMillimes))}</TableCell>
                        <TableCell className="text-muted-foreground">{r.lastMethod ? tb(`method.${r.lastMethod}`) : '—'}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </div>

      {pages > 1 && (
        <nav aria-label={t('pages')} className="flex items-center justify-between text-sm text-muted-foreground">
          <span>{t('pageOf', { page: list.page, pages })}</span>
          <span className="flex gap-2">
            {list.page > 1 && (
              <Button asChild variant="outline" size="sm">
                <Link href={href({ page: String(list.page - 1) })}>{t('previous')}</Link>
              </Button>
            )}
            {list.page < pages && (
              <Button asChild variant="outline" size="sm">
                <Link href={href({ page: String(list.page + 1) })}>{t('next')}</Link>
              </Button>
            )}
          </span>
        </nav>
      )}

      {detail && <WorkspaceSheet key={detail.id} workspace={detail} closeHref={href({ ws: undefined })} />}
    </div>
  );
}
