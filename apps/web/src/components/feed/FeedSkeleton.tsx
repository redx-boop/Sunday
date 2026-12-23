import { Skeleton } from '@/components/ui/skeleton';

export function FeedSkeleton() {
  return (
    <div aria-label="Loading journal entries" role="status" className="space-y-10 pt-2">
      <span className="sr-only">
        Loading journal entries…
      </span>
      {[0, 1].map((item) => (
        <div key={item} className={item === 0 ? '' : 'border-t border-border/80 pt-10'}>
          <div className="flex items-center gap-3.5">
            <Skeleton className="size-10 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-36" />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
          <div className="mt-5 space-y-3 sm:pl-[54px]">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-8 w-[82%] rounded-lg" />
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-[92%]" />
            <Skeleton className="h-3.5 w-[64%]" />
            <Skeleton className="mt-5 aspect-[16/9] w-full rounded-xl" />
            <div className="flex gap-2 pt-1">
              {[0, 1, 2, 3, 4, 5].map((pill) => (
                <Skeleton key={pill} className="h-9 w-11 rounded-full" />
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
