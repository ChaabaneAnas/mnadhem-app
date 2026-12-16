'use client';

import { useLocale, useTranslations } from 'next-intl';
import { AlertCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useErrorMessage } from '@/lib/api-error';

/**
 * The side panel an order opens in over the list. Closing goes back in history,
 * which returns to the list exactly as it was.
 */
export function OrderDetailsSheet({
  reference,
  error,
  children,
}: {
  reference?: string;
  /** An API error code, shown in place of the details. */
  error?: string;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('orderDetails');
  const getError = useErrorMessage();
  return (
    <Sheet open onOpenChange={(open) => !open && router.back()}>
      <SheetContent
        // The panel opens from the reading end: the right in French, the left in Arabic.
        side={locale === 'ar' ? 'left' : 'right'}
        aria-describedby={undefined}
        className="w-full gap-0 overflow-y-auto sm:max-w-lg"
      >
        <SheetHeader className="border-b border-border pe-12">
          <SheetTitle className="font-mono text-base">
            {reference ? t('title', { reference }) : t('back')}
          </SheetTitle>
        </SheetHeader>
        <div className="p-4">
          {error ? (
            <p
              role="alert"
              className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400"
            >
              <AlertCircle size={15} className="shrink-0" />
              {getError(error)}
            </p>
          ) : (
            children
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
