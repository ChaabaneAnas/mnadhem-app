import { Skeleton } from '@/components/ui/skeleton';
import { CardSkeleton, HeaderSkeleton, LoadingPage, TableSkeleton, vary } from '../_components/page-skeleton';

/** Header, the total awaiting payment, then the parcels: a table from `sm`, cards below. */
export default function RemittanceLoading() {
  return (
    <LoadingPage>
      <HeaderSkeleton />
      <CardSkeleton className="mb-4 p-5">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="mt-3 h-8 w-44" />
        <Skeleton className="mt-2.5 h-3 w-40" />
      </CardSkeleton>

      <CardSkeleton className="overflow-hidden">
        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <Skeleton className="h-4 w-72 max-w-full" />
          <Skeleton className="h-8 w-36" />
        </div>
        <div className="hidden border-t border-border sm:block">
          <TableSkeleton
            grid="grid-cols-[1rem_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,0.8fr)_6rem]"
            columns={8}
            rows={8}
            rowClassName="h-[49px]"
            cell={(c, r) =>
              c === 0 ? (
                <Skeleton className="size-4 rounded" />
              ) : c === 7 ? (
                <Skeleton className="ms-auto h-3.5 w-20" />
              ) : (
                <Skeleton className={`h-3.5 ${vary(r + c, ['w-24', 'w-16', 'w-20', 'w-28'])}`} />
              )
            }
          />
        </div>
        <div className="sm:hidden">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="flex gap-3 border-t border-border p-4">
              <Skeleton className="size-4 shrink-0 rounded" />
              <div className="flex-1 space-y-2">
                <div className="flex justify-between">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-4 w-14" />
                </div>
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-3 w-48" />
                <Skeleton className="mt-1 h-8 w-28" />
              </div>
            </div>
          ))}
        </div>
      </CardSkeleton>
    </LoadingPage>
  );
}
