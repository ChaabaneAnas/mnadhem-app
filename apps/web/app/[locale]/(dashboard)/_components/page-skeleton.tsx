import { getTranslations } from 'next-intl/server';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/**
 * Building blocks for each section's loading.tsx. Every skeleton copies its
 * page's real layout (same padding, header, cards and rows), so the content
 * lands where its placeholder was instead of jumping.
 */

/** The page's padding, announced once to screen readers; the shapes are hidden from them. */
export async function LoadingPage({ children, padded = true }: { children: React.ReactNode; padded?: boolean }) {
  const t = await getTranslations('common');
  return (
    <div className={cn(padded && 'p-4 sm:p-6 lg:p-8')} role="status" aria-live="polite">
      <span className="sr-only">{t('loading')}</span>
      <div aria-hidden>{children}</div>
    </div>
  );
}

/** Title, subtitle and the action buttons on the right (their widths), as every section opens. */
export function HeaderSkeleton({ actions = [] }: { actions?: string[] }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <Skeleton className="h-7 w-36" />
        <Skeleton className="mt-1.5 h-4 w-56 max-w-full" />
      </div>
      {actions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {actions.map((width, i) => (
            <Skeleton key={i} className={cn('h-8', width)} />
          ))}
        </div>
      )}
    </div>
  );
}

/** A card, as the pages draw them. */
export function CardSkeleton({ className, children }: { className?: string; children?: React.ReactNode }) {
  return <div className={cn('rounded-lg border border-border bg-card', className)}>{children}</div>;
}

/** A label above its value, as in the cards on phones. */
export function FieldRowSkeleton({ label = 'w-20', value = 'w-28' }: { label?: string; value?: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <Skeleton className={cn('h-3.5', label)} />
      <Skeleton className={cn('h-3.5', value)} />
    </div>
  );
}

/**
 * A table: a header strip, then `rows` rows laid out on `grid` (a Tailwind
 * grid-cols class), each cell drawn by `cell(column, row)`.
 */
export function TableSkeleton({
  grid,
  columns,
  rows,
  rowClassName,
  cell,
}: {
  grid: string;
  columns: number;
  rows: number;
  rowClassName?: string;
  cell: (column: number, row: number) => React.ReactNode;
}) {
  return (
    <>
      <div className={cn('grid items-center gap-4 border-b border-border bg-muted/60 px-4 py-3.5', grid)}>
        {Array.from({ length: columns }, (_, c) => (
          <Skeleton key={c} className="h-3 w-16 max-w-full bg-border/70" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div
          key={r}
          className={cn('grid items-center gap-4 border-b border-border px-4 last:border-b-0', grid, rowClassName)}
        >
          {Array.from({ length: columns }, (_, c) => (
            <div key={c} className="min-w-0">
              {cell(c, r)}
            </div>
          ))}
        </div>
      ))}
    </>
  );
}

/** Varies placeholder widths row to row, so a list does not read as a solid block. */
export const vary = (row: number, widths: string[]) => widths[row % widths.length];
