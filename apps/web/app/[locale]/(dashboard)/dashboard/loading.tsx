import { Skeleton } from '@/components/ui/skeleton';
import { CardSkeleton, HeaderSkeleton, LoadingPage, vary } from '../_components/page-skeleton';

// The chart's bars, in percent of its height.
const BARS = [20, 0, 70, 45, 55, 72, 0];

/** Header, the four figures, the order chart, then recent orders beside stock. */
export default function DashboardLoading() {
  return (
    <LoadingPage>
      <HeaderSkeleton actions={['w-36', 'w-40']} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <CardSkeleton key={i} className="p-5">
            <div className="flex items-start justify-between">
              <Skeleton className="h-3 w-28" />
              <Skeleton className="size-8 rounded-lg" />
            </div>
            <Skeleton className={`mt-3 h-8 ${vary(i, ['w-12', 'w-36', 'w-36', 'w-16'])}`} />
            <Skeleton className="mt-2 h-3 w-32" />
          </CardSkeleton>
        ))}
      </div>

      <CardSkeleton className="mt-4 p-5">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="mt-1.5 h-3 w-48" />
        <div className="mt-4 flex h-[220px] items-end gap-[3%] border-b border-border px-[1.5%] pb-7">
          {BARS.map((height, i) => (
            <Skeleton key={i} className="flex-1 rounded-sm" style={{ height: `${height}%` }} />
          ))}
        </div>
      </CardSkeleton>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {[0, 1].map((card) => (
          <CardSkeleton key={card} className="overflow-hidden">
            <div className="flex h-[46px] items-center justify-between gap-2 border-b border-border px-4">
              <Skeleton className="h-4 w-36" />
              <Skeleton className={card ? 'h-8 w-48' : 'h-3.5 w-28'} />
            </div>
            {Array.from({ length: 5 }, (_, r) => (
              <div
                key={r}
                className="flex h-[67px] items-center justify-between gap-4 border-b border-border px-4 last:border-b-0"
              >
                <div className="space-y-1.5">
                  <Skeleton className="h-3.5 w-32" />
                  <Skeleton className={`h-3 ${vary(r, ['w-28', 'w-36', 'w-24'])}`} />
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <Skeleton className="h-5 w-24 rounded-full" />
                  <Skeleton className="h-3 w-16" />
                </div>
              </div>
            ))}
          </CardSkeleton>
        ))}
      </div>
    </LoadingPage>
  );
}
