import { Skeleton } from '@/components/ui/skeleton';
import { CardSkeleton, FieldRowSkeleton, HeaderSkeleton, LoadingPage, vary } from '../_components/page-skeleton';

// Products with their variants underneath, as the inventory lists them.
const GROUPS = [2, 1, 2, 2];
const GRID = 'grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_repeat(3,minmax(0,1fr))_5rem] items-center gap-4 px-4';

function Actions({ count = 3 }: { count?: number }) {
  return (
    <div className="flex justify-end gap-3">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="size-4" />
      ))}
    </div>
  );
}

/** Header, then products and their variants: a table from `sm`, cards below. */
export default function InventoryLoading() {
  return (
    <LoadingPage>
      <HeaderSkeleton actions={['w-36', 'w-40']} />

      <CardSkeleton className="hidden overflow-hidden sm:block">
        <div className={`${GRID} border-b border-border bg-muted/60 py-3.5`}>
          {['w-28', 'w-10', 'w-20', 'w-24', 'w-24'].map((width, i) => (
            <Skeleton key={i} className={`h-3 bg-border/70 ${width}`} />
          ))}
        </div>
        {GROUPS.map((variants, g) => (
          <div key={g}>
            <div className={`${GRID} h-11 ${g > 0 ? 'border-t border-border' : ''}`}>
              <div className="col-span-5 flex items-center gap-2">
                <Skeleton className={`h-3.5 ${vary(g, ['w-36', 'w-28', 'w-44'])}`} />
                <Skeleton className="h-3 w-8" />
              </div>
              <Actions />
            </div>
            {Array.from({ length: variants }, (_, v) => (
              <div key={v} className={`${GRID} h-11 border-t border-border`}>
                <Skeleton className={`ms-4 h-3.5 ${vary(v + g, ['w-20', 'w-16', 'w-24'])}`} />
                <Skeleton className="h-3 w-12" />
                {[0, 1, 2].map((n) => (
                  <Skeleton key={n} className="ms-auto h-3.5 w-6" />
                ))}
                <Actions />
              </div>
            ))}
          </div>
        ))}
      </CardSkeleton>

      <div className="space-y-4 sm:hidden">
        {GROUPS.slice(0, 2).map((variants, g) => (
          <CardSkeleton key={g} className="overflow-hidden">
            <div className="flex items-start justify-between gap-3 bg-muted/40 p-4">
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-8" />
              </div>
              <Actions />
            </div>
            {Array.from({ length: variants }, (_, v) => (
              <div key={v} className="space-y-3 border-t border-border p-4">
                <div className="flex items-center justify-between">
                  <Skeleton className="h-4 w-16" />
                  <Actions />
                </div>
                <FieldRowSkeleton label="w-8" value="w-12" />
                <FieldRowSkeleton label="w-20" value="w-6" />
                <FieldRowSkeleton label="w-24" value="w-6" />
                <FieldRowSkeleton label="w-20" value="w-6" />
              </div>
            ))}
          </CardSkeleton>
        ))}
      </div>
    </LoadingPage>
  );
}
