import { Skeleton } from '@/components/ui/skeleton';
import { CardSkeleton, LoadingPage } from '../_components/page-skeleton';

/** Inside the settings layout, so its menu stays put: a section's title and its form. */
export default function SettingsLoading() {
  return (
    <LoadingPage padded={false}>
      {/* The sections' own padding and width */}
      <div className="max-w-2xl p-4 sm:p-6 lg:p-8">
        <div className="mb-6">
          <Skeleton className="h-7 w-32" />
          <Skeleton className="mt-1.5 h-4 w-64 max-w-full" />
        </div>
        <CardSkeleton className="space-y-5 p-6">
          {[0, 1].map((i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-9 w-full" />
            </div>
          ))}
          <Skeleton className="h-3 w-full max-w-md" />
          <Skeleton className="h-8 w-44" />
        </CardSkeleton>
      </div>
    </LoadingPage>
  );
}
