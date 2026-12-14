'use client';

import { useTranslations } from 'next-intl';
import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useErrorMessage } from '@/lib/api-error';

/** Shown in place of any dashboard page that fails to load; the sidebar stays usable. */
export default function DashboardError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  const tc = useTranslations('common');
  const getError = useErrorMessage();

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <div
        role="alert"
        className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400"
      >
        <AlertCircle size={16} className="shrink-0" />
        <span className="min-w-0 flex-1">{getError(error)}</span>
        <Button size="sm" variant="outline" onClick={unstable_retry} className="text-foreground">
          {tc('retry')}
        </Button>
      </div>
    </div>
  );
}
