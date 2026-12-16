import { getTranslations } from 'next-intl/server';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Shown the moment a sidebar link is clicked, while the next page loads on the
 * server, so the click answers at once. Generic on purpose: every section
 * opens with a title and a list.
 */
export default async function DashboardLoading() {
  const t = await getTranslations('common');
  return (
    <div className="p-4 sm:p-6 lg:p-8" role="status" aria-live="polite">
      <span className="sr-only">{t('loading')}</span>
      <div className="mb-6 space-y-2" aria-hidden>
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </div>
      <div className="overflow-hidden rounded-lg border border-border bg-card" aria-hidden>
        <Skeleton className="h-10 rounded-none border-b border-border" />
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-border px-4 py-4 last:border-b-0">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="hidden h-4 w-32 sm:block" />
            <Skeleton className="h-5 w-20" />
          </div>
        ))}
      </div>
    </div>
  );
}
