import { Skeleton } from '@/components/ui/skeleton';
import {
  CardSkeleton,
  HeaderSkeleton,
  LoadingPage,
  TableSkeleton,
  vary,
} from '../_components/page-skeleton';

/** Header, status tabs, then the table (from `sm`) or the cards, as the orders page draws them. */
export default function OrdersLoading() {
  return (
    <LoadingPage>
      <HeaderSkeleton actions={['w-40']} />
      <div className="mb-4 flex gap-1 overflow-hidden rounded-lg bg-muted p-1 sm:w-fit">
        {['w-40', 'w-24', 'w-24', 'w-28', 'w-36', 'w-24', 'w-16', 'w-24', 'w-20'].map((width, i) => (
          <Skeleton key={i} className={`h-7 shrink-0 bg-border/60 ${width} ${i > 2 ? 'max-lg:hidden' : ''}`} />
        ))}
      </div>

      <CardSkeleton className="hidden overflow-hidden sm:block">
        <TableSkeleton
          grid="grid-cols-[1rem_7.5rem_minmax(0,1.3fr)_minmax(0,1.5fr)_5.5rem_minmax(0,1fr)_8rem_3rem_4rem_1rem]"
          columns={10}
          rows={8}
          rowClassName="h-[66px]"
          cell={(c, r) => {
            switch (c) {
              case 0:
                return <Skeleton className="size-4 rounded" />;
              case 1:
                return <Skeleton className="h-3.5 w-28" />;
              case 2:
                return (
                  <div className="space-y-1.5">
                    <Skeleton className={`h-3.5 ${vary(r, ['w-28', 'w-32', 'w-24'])}`} />
                    <Skeleton className="h-3 w-20" />
                  </div>
                );
              case 3:
                return <Skeleton className={`h-3.5 ${vary(r, ['w-32', 'w-28', 'w-full'])}`} />;
              case 4:
                return <Skeleton className={`h-3.5 ${vary(r, ['w-20', 'w-14', 'w-16'])}`} />;
              case 5:
                return (
                  <div className="space-y-1.5">
                    <Skeleton className="h-3.5 w-16" />
                    <Skeleton className="h-3 w-20" />
                  </div>
                );
              case 6:
                return <Skeleton className={`h-5 rounded-full ${vary(r, ['w-24', 'w-20', 'w-24', 'w-16'])}`} />;
              case 7:
                return <Skeleton className="h-3 w-8" />;
              case 8:
                return <Skeleton className="h-3.5 w-16" />;
              default:
                return <Skeleton className="h-3.5 w-4" />;
            }
          }}
        />
      </CardSkeleton>

      <div className="space-y-3 sm:hidden">
        {Array.from({ length: 7 }, (_, i) => (
          <CardSkeleton key={i} className="flex items-start gap-3 px-3 py-2.5">
            <Skeleton className="mt-0.5 size-4 shrink-0 rounded" />
            <div className="min-w-0 flex-1">
              <div className="flex justify-between gap-3">
                <Skeleton className={`h-4 ${vary(i, ['w-28', 'w-32', 'w-24'])}`} />
                <Skeleton className="h-4 w-20" />
              </div>
              <div className="flex h-11 items-center justify-between gap-3">
                <Skeleton className="h-3.5 w-28" />
                <Skeleton className={`h-5 rounded-full ${vary(i, ['w-24', 'w-20', 'w-16'])}`} />
              </div>
              <Skeleton className={`h-3 ${vary(i, ['w-40', 'w-48', 'w-32'])}`} />
            </div>
            <Skeleton className="size-4 shrink-0" />
          </CardSkeleton>
        ))}
      </div>
    </LoadingPage>
  );
}
