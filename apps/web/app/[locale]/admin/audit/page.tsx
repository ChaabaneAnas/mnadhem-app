import { getTranslations } from 'next-intl/server';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { adminRequest } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { PageHeader } from '../_components/bits';
import { actionSummary } from '../_components/action-summary';
import type { AdminAction } from '../_lib';
import { ActionFilter } from './action-filter';

export async function generateMetadata() {
  const t = await getTranslations('admin.nav');
  return { title: t('audit') };
}

type Params = { workspaceId?: string; action?: string; before?: string };

/** Every admin change, newest first, 100 at a time. Entries are never edited or deleted. */
export default async function AuditPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const t = await getTranslations('admin.audit');
  const tn = await getTranslations('admin.nav');
  const query = new URLSearchParams();
  for (const k of ['workspaceId', 'action', 'before'] as const) if (params[k]) query.set(k, params[k]!);
  const rows = await adminRequest<AdminAction[]>(`/admin/audit?${query}`);
  const sentences = await Promise.all(rows.map(actionSummary));

  const older = new URLSearchParams(query);
  const last = rows.at(-1);
  if (rows.length === 100 && last) older.set('before', last.createdAt);

  return (
    <div className="space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader title={tn('audit')} subtitle={t('subtitle')} />

      <div className="flex flex-wrap items-end gap-2">
        <ActionFilter value={params.action} />
        {(params.workspaceId || params.action || params.before) && (
          <Button asChild variant="ghost">
            <Link href="/admin/audit">{t('clear')}</Link>
          </Button>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">{t('empty')}</p>
      ) : (
        <ol className="divide-y divide-border rounded-lg border border-border bg-card">
          {rows.map((a, i) => (
            <li key={a.id} className="flex flex-wrap gap-x-4 gap-y-1 px-4 py-3 text-sm">
              <span className="shrink-0 sm:w-36 text-xs tabular-nums text-muted-foreground">{formatDateTime(a.createdAt)}</span>
              {/* On a phone the entry takes its own full line, under when and who. */}
              <span className="min-w-0 flex-1 max-sm:order-last max-sm:basis-full">
                {sentences[i]}
                {a.reason && <span className="block text-xs text-muted-foreground"><bdi>“{a.reason}”</bdi></span>}
              </span>
              <span className="text-xs text-muted-foreground max-sm:flex-1">{a.actor?.name || a.actor?.email || a.actorId}</span>
              {a.workspace?.id && (
                <Link href={`/admin/subscriptions?ws=${a.workspace.id}`} className="text-xs font-medium text-accent hover:underline">{t('open')}</Link>
              )}
            </li>
          ))}
        </ol>
      )}

      {rows.length === 100 && (
        <Button asChild variant="outline" size="sm">
          <Link href={`/admin/audit?${older}`}>{t('older')}</Link>
        </Button>
      )}
    </div>
  );
}
