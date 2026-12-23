import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { CircleAlert, Feather, PenLine, SlidersHorizontal, Sun, X } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { FeedFiltersFields, type FilterDraft } from '@/components/feed/FeedFiltersFields';
import { FeedSkeleton } from '@/components/feed/FeedSkeleton';
import { PostCard } from '@/components/feed/PostCard';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { api, apiErrorMessage } from '@/lib/api';
import {
  canWrite,
  CATEGORY_META,
  endOfLocalDayIso,
  isDateInput,
  pluralize,
  startOfLocalDayIso,
} from '@/lib/journal';
import { queryKeys } from '@/lib/query-client';
import { cn } from '@/lib/utils';
import type { AuthorFilter, Category, FeedPage, FiltersResponse } from '@/types/api';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE_SIZE = 8;

function shortDay(value: string): string {
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(new Date(year, month - 1, day));
}

export default function JournalPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  const rawCategory = searchParams.get('category');
  const category = rawCategory && rawCategory in CATEGORY_META ? (rawCategory as Category) : undefined;
  const rawAuthor = searchParams.get('author');
  const authorId = rawAuthor && UUID_PATTERN.test(rawAuthor) ? rawAuthor : undefined;
  const rawFrom = searchParams.get('from');
  const from = isDateInput(rawFrom) ? rawFrom : undefined;
  const rawTo = searchParams.get('to');
  const to = isDateInput(rawTo) ? rawTo : undefined;

  const draft: FilterDraft = useMemo(() => ({ category, authorId, from, to }), [category, authorId, from, to]);
  const activeCount = [category, authorId, from, to].filter(Boolean).length;

  function updateFilters(patch: Partial<FilterDraft>) {
    let nextCategory = 'category' in patch ? patch.category : category;
    let nextAuthor = 'authorId' in patch ? patch.authorId : authorId;
    let nextFrom = 'from' in patch ? patch.from : from;
    let nextTo = 'to' in patch ? patch.to : to;

    if (nextFrom && nextTo && nextFrom > nextTo) {
      if ('from' in patch) nextTo = undefined;
      else nextFrom = undefined;
    }

    const next = new URLSearchParams(searchParams);
    const setOrDelete = (key: string, value: string | undefined) => {
      if (value) next.set(key, value);
      else next.delete(key);
    };
    setOrDelete('category', nextCategory);
    setOrDelete('author', nextAuthor);
    setOrDelete('from', nextFrom);
    setOrDelete('to', nextTo);
    setSearchParams(next, { replace: true });
  }

  function clearFilters() {
    setSearchParams(new URLSearchParams(), { replace: true });
  }

  const filtersQuery = useQuery({
    queryKey: queryKeys.filters(),
    queryFn: () => api.get<FiltersResponse>('/posts/filters'),
    staleTime: 60_000,
  });
  const authors: AuthorFilter[] = filtersQuery.data?.authors ?? [];

  const apiFilters = useMemo(
    () => ({
      category: category ?? '',
      authorId: authorId ?? '',
      from: startOfLocalDayIso(from) ?? '',
      to: endOfLocalDayIso(to) ?? '',
    }),
    [category, authorId, from, to],
  );

  const feedQuery = useInfiniteQuery({
    queryKey: queryKeys.feed(apiFilters),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams();
      query.set('limit', String(PAGE_SIZE));
      if (category) query.set('category', category);
      if (authorId) query.set('authorId', authorId);
      if (apiFilters.from) query.set('from', apiFilters.from);
      if (apiFilters.to) query.set('to', apiFilters.to);
      if (pageParam) query.set('cursor', pageParam);
      return api.get<FeedPage>(`/posts?${query.toString()}`);
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  const posts = useMemo(() => feedQuery.data?.pages.flatMap((page) => page.items) ?? [], [feedQuery.data]);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = feedQuery;

  useEffect(() => {
    const node = loadMoreRef.current;
    if (!node || !hasNextPage || isFetchingNextPage) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void fetchNextPage();
      },
      { rootMargin: '500px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, posts.length]);

  const authorName = authorId ? (authors.find((author) => author.id === authorId)?.fullName ?? 'Selected storyteller') : null;

  const chips: { key: string; label: string; onRemove: () => void }[] = [];
  if (category) {
    chips.push({ key: 'category', label: CATEGORY_META[category].label, onRemove: () => updateFilters({ category: undefined }) });
  }
  if (authorId) {
    chips.push({ key: 'author', label: authorName ?? 'Storyteller', onRemove: () => updateFilters({ authorId: undefined }) });
  }
  if (from && to) {
    chips.push({ key: 'range', label: `${shortDay(from)} – ${shortDay(to)}`, onRemove: () => updateFilters({ from: undefined, to: undefined }) });
  } else if (from) {
    chips.push({ key: 'from', label: `From ${shortDay(from)}`, onRemove: () => updateFilters({ from: undefined }) });
  } else if (to) {
    chips.push({ key: 'to', label: `Until ${shortDay(to)}`, onRemove: () => updateFilters({ to: undefined }) });
  }

  const showBlankState = !feedQuery.isPending && !feedQuery.isError && posts.length === 0;
  const canPublish = canWrite(user?.role);

  return (
    <div className="mx-auto w-full max-w-[1180px] px-5 pb-8 pt-7 sm:px-8 sm:pt-9 lg:px-10 lg:pt-12 xl:px-14">
      <header className="border-b border-border pb-7 sm:pb-8">
        <div className="flex items-start justify-between gap-6">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.19em] text-[#a7783f]">
              <Sun className="size-3.5" aria-hidden="true" />
              The family journal
            </p>
            <h1 className="mt-3 text-balance font-display text-[38px] font-medium leading-[1.02] tracking-[-0.026em] text-foreground sm:text-[46px]">
              Stories from the road.
            </h1>
            <p className="mt-3.5 max-w-xl text-[15px] leading-relaxed text-muted-foreground">
              Notes, snapshots, and small moments from the family trip. Newest first.
            </p>
          </div>
          {canPublish && (
            <Button asChild size="lg" className="hidden shrink-0 sm:inline-flex">
              <Link to="/journal/new">
                <PenLine aria-hidden="true" />
                New entry
              </Link>
            </Button>
          )}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2.5 xl:hidden">
          <Button variant="outline" onClick={() => setFilterSheetOpen(true)} className="h-10">
            <SlidersHorizontal aria-hidden="true" />
            Filters
            {activeCount > 0 && (
              <span className="ml-0.5 inline-flex size-5 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground">
                {activeCount}
              </span>
            )}
          </Button>
          {canPublish && (
            <Button asChild className="h-10 sm:hidden">
              <Link to="/journal/new">
                <PenLine aria-hidden="true" />
                New entry
              </Link>
            </Button>
          )}
        </div>
      </header>

      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-5" aria-label="Active filters">
          {chips.map((chip) => (
            <span
              key={chip.key}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-card/70 py-1 pl-3 pr-1 text-[12.5px] font-medium text-foreground/85"
            >
              {chip.label}
              <button
                type="button"
                onClick={chip.onRemove}
                aria-label={`Remove filter: ${chip.label}`}
                className="inline-flex size-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={clearFilters}
            className="ml-1 rounded-md px-2 py-1 text-[12.5px] font-medium text-primary underline-offset-4 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            Clear all
          </button>
        </div>
      )}

      <div className="grid gap-12 pt-7 xl:grid-cols-[minmax(0,1fr)_272px] xl:gap-14 xl:pt-9">
        <section aria-label="Journal entries" className="min-w-0 max-w-[720px]">
          <p className="sr-only" role="status">
            {feedQuery.isPending
              ? 'Loading journal entries'
              : `${pluralize(posts.length, 'entry', 'entries')} loaded${hasNextPage ? ', more available' : ''}`}
          </p>

          {feedQuery.isPending && <FeedSkeleton />}

          {feedQuery.isError && posts.length === 0 && (
            <div role="alert" className="rounded-2xl border border-[#e5cbc3] bg-[#fbf3f0] px-6 py-10 text-center">
              <span className="mx-auto inline-flex size-11 items-center justify-center rounded-full bg-[#f4e2dc] text-destructive">
                <CircleAlert className="size-5" aria-hidden="true" />
              </span>
              <h2 className="mt-4 font-display text-[24px] font-semibold text-foreground">We could not open the journal.</h2>
              <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">{apiErrorMessage(feedQuery.error)}</p>
              <Button variant="outline" className="mt-5" onClick={() => void feedQuery.refetch()}>
                Try again
              </Button>
            </div>
          )}

          {posts.length > 0 && (
            <div>
              {posts.map((post) => (
                <PostCard key={post.id} post={post} />
              ))}
            </div>
          )}

          {showBlankState && activeCount === 0 && (
            <div className="rounded-2xl border border-dashed border-[#d3c9ba] bg-card/45 px-6 py-14 text-center sm:py-16">
              <span className="mx-auto inline-flex size-12 items-center justify-center rounded-full bg-secondary text-primary">
                <Feather className="size-5" aria-hidden="true" />
              </span>
              <h2 className="mt-5 font-display text-[28px] font-semibold leading-tight tracking-[-0.015em] text-foreground">
                The first page is still blank.
              </h2>
              <p className="mx-auto mt-2.5 max-w-sm text-[15px] leading-relaxed text-muted-foreground">
                {canPublish
                  ? 'Start with a moment from today. A photograph and a few lines are enough.'
                  : 'When the family shares a story from the trip, it will appear here.'}
              </p>
              {canPublish && (
                <Button asChild size="lg" className="mt-6">
                  <Link to="/journal/new">
                    <PenLine aria-hidden="true" />
                    Write the first entry
                  </Link>
                </Button>
              )}
            </div>
          )}

          {showBlankState && activeCount > 0 && (
            <div className="rounded-2xl border border-dashed border-[#d3c9ba] bg-card/45 px-6 py-14 text-center sm:py-16">
              <span className="mx-auto inline-flex size-12 items-center justify-center rounded-full bg-secondary text-primary">
                <SlidersHorizontal className="size-5" aria-hidden="true" />
              </span>
              <h2 className="mt-5 font-display text-[28px] font-semibold leading-tight tracking-[-0.015em] text-foreground">
                Nothing on this page yet.
              </h2>
              <p className="mx-auto mt-2.5 max-w-sm text-[15px] leading-relaxed text-muted-foreground">
                No entries match these filters. Try another subject, a different storyteller, or a wider date range.
              </p>
              <Button variant="outline" size="lg" className="mt-6" onClick={clearFilters}>
                Clear filters
              </Button>
            </div>
          )}

          {hasNextPage && (
            <div ref={loadMoreRef} className="flex flex-col items-center gap-3 py-8">
              {feedQuery.isError && (
                <p className="text-center text-sm text-destructive">The next page could not be loaded. {apiErrorMessage(feedQuery.error)}</p>
              )}
              <Button variant="outline" onClick={() => void fetchNextPage()} disabled={isFetchingNextPage} className="min-w-[190px]">
                {isFetchingNextPage ? (
                  <>
                    <Spinner />
                    Loading entries…
                  </>
                ) : (
                  'Load more entries'
                )}
              </Button>
            </div>
          )}

          {!hasNextPage && posts.length > 0 && !feedQuery.isPending && (
            <div className="flex items-center gap-3 py-9 text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground/65">
              <span className="h-px flex-1 bg-border" />
              You’re all caught up
              <span className="h-px flex-1 bg-border" />
            </div>
          )}
        </section>

        <aside className="hidden xl:block" aria-label="Filter entries">
          <div className="sticky top-10 rounded-2xl border border-border bg-card/55 p-5">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="size-4 text-[#a7783f]" aria-hidden="true" />
              <h2 className="font-display text-[22px] font-semibold leading-none tracking-[-0.012em] text-foreground">Refine the journal</h2>
            </div>
            <p className="mt-2.5 text-[13px] leading-relaxed text-muted-foreground">
              Follow a subject, a storyteller, or a particular stretch of days.
            </p>
            <div className="mt-5">
              <FeedFiltersFields value={draft} authors={authors} onChange={updateFilters} idPrefix="desktop" />
            </div>
            <button
              type="button"
              onClick={clearFilters}
              disabled={activeCount === 0}
              className={cn(
                'mt-5 w-full rounded-lg border border-border px-3 py-2 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                activeCount === 0
                  ? 'cursor-default border-transparent text-muted-foreground/40'
                  : 'text-foreground/80 hover:bg-muted/70',
              )}
            >
              Clear filters
            </button>
          </div>
        </aside>
      </div>

      <Sheet open={filterSheetOpen} onOpenChange={setFilterSheetOpen}>
        <SheetContent className="flex flex-col">
          <SheetHeader>
            <SheetTitle>Refine the journal</SheetTitle>
            <SheetDescription>Follow a subject, a storyteller, or a particular stretch of days.</SheetDescription>
          </SheetHeader>
          <div className="mt-1 flex-1">
            <FeedFiltersFields value={draft} authors={authors} onChange={updateFilters} idPrefix="mobile" />
          </div>
          <div className="mt-auto grid gap-2 border-t border-border pt-5">
            <Button size="lg" onClick={() => setFilterSheetOpen(false)}>
              Show entries
            </Button>
            <Button variant="ghost" onClick={clearFilters} disabled={activeCount === 0}>
              Clear filters
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
