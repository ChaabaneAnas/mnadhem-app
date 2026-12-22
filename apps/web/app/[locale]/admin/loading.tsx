import { Skeleton } from '@/components/ui/skeleton';
import { CardSkeleton, HeaderSkeleton, LoadingPage } from '../(dashboard)/_components/page-skeleton';

/** One shape for every console page: a title, then rows. */
export default function AdminLoading() {
  return (
    <LoadingPage>
      <HeaderSkeleton />
      <CardSkeleton className="divide-y divide-border">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center justify-between gap-4 p-4">
            <Skeleton className="h-4 w-48 max-w-full" />
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </CardSkeleton>
    </LoadingPage>
  );
}
