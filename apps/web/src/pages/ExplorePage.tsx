import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ArrowUpRight, BookOpen, CircleAlert, PenLine } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { api, apiErrorMessage } from '@/lib/api';
import { canWrite, CATEGORY_META, CATEGORY_ORDER, pluralize } from '@/lib/journal';
import { queryKeys } from '@/lib/query-client';
import type { StatsResponse } from '@/types/api';

export default function ExplorePage() {
  const { user } = useAuth();
  const statsQuery = useQuery({
    queryKey: queryKeys.stats(),
    queryFn: () => api.get<StatsResponse>('/posts/stats'),
  });
  const stats = statsQuery.data;
  const canPublish = canWrite(user?.role);

  return (
    <div className="mx-auto w-full max-w-[1120px] px-5 pb-10 pt-7 sm:px-8 sm:pt-9 lg:px-10 lg:pt-12 xl:px-14">
      <header className="max-w-2xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.19em] text-[#a7783f]">Explore the journal</p>
        <h1 className="mt-3 text-balance font-display text-[38px] font-medium leading-[1.03] tracking-[-0.026em] text-foreground sm:text-[46px]">
          Find a thread to follow.
        </h1>
        <p className="mt-3.5 max-w-xl text-[15px] leading-relaxed text-muted-foreground">
          Every trip collects a few different stories. Browse by subject, or see who has been writing lately.
        </p>
      </header>

      {statsQuery.isError && (
        <div role="alert" className="mt-8 flex flex-col items-start gap-3 rounded-2xl border border-[#e5cbc3] bg-[#fbf3f0] px-5 py-4 text-sm text-[#863426] sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-start gap-2.5">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {apiErrorMessage(statsQuery.error)}
          </span>
          <Button variant="outline" size="sm" onClick={() => void statsQuery.refetch()}>
            Try again
          </Button>
        </div>
      )}

      <dl className="mt-8 grid grid-cols-3 divide-x divide-border border-y border-border py-6 sm:mt-10 sm:max-w-2xl">
        {[
          { label: 'Entries', value: stats?.totalPosts },
          { label: 'Photographs', value: stats?.totalPhotos },
          { label: 'Storytellers', value: stats?.storytellers },
        ].map((item, index) => (
          <div key={item.label} className={index === 0 ? 'pr-5' : 'px-5 sm:px-8'}>
            <dt className="text-[10px] font-semibold uppercase tracking-[0.17em] text-muted-foreground/80 sm:text-[11px]">{item.label}</dt>
            <dd className="mt-2 font-display text-[32px] font-medium leading-none tracking-[-0.02em] text-foreground sm:text-[38px]">
              {statsQuery.isPending ? <Skeleton className="h-8 w-10" /> : (item.value ?? 0)}
            </dd>
          </div>
        ))}
      </dl>

      <section aria-labelledby="subjects-heading" className="mt-12 sm:mt-14">
        <div className="flex items-end justify-between gap-4 border-b border-foreground/15 pb-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.19em] text-muted-foreground/80">01 · Subjects</p>
            <h2 id="subjects-heading" className="mt-1.5 font-display text-[28px] font-semibold leading-tight tracking-[-0.015em] text-foreground sm:text-[32px]">
              Browse by subject
            </h2>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 sm:gap-x-10">
          {CATEGORY_ORDER.map((category, index) => {
            const meta = CATEGORY_META[category];
            const Icon = meta.icon;
            const count = stats?.categories.find((item) => item.category === category)?.count;
            return (
              <Link
                key={category}
                to={`/journal?category=${category}`}
                className="group flex items-start gap-4 border-b border-border py-5 transition-colors hover:bg-card/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 sm:px-2 sm:py-6"
              >
                <span className="mt-1 hidden w-6 shrink-0 font-display text-[13px] tabular-nums text-muted-foreground/60 sm:block">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-full transition-transform duration-200 group-hover:-translate-y-0.5"
                  style={{ backgroundColor: `${meta.accent}14`, color: meta.accent }}
                >
                  <Icon className="size-[18px]" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-3">
                    <span className="font-display text-[22px] font-semibold leading-tight tracking-[-0.012em] text-foreground">{meta.label}</span>
                    <ArrowUpRight
                      className="size-4 shrink-0 text-muted-foreground/45 transition-[transform,color] duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary"
                      aria-hidden="true"
                    />
                  </span>
                  <span className="mt-1 block text-[13.5px] leading-relaxed text-muted-foreground">{meta.description}</span>
                  <span className="mt-2.5 block text-[11px] font-medium uppercase tracking-[0.13em] text-muted-foreground/75">
                    {statsQuery.isPending ? 'Loading…' : pluralize(count ?? 0, 'entry', 'entries')}
                  </span>
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="storytellers-heading" className="mt-12 sm:mt-16">
        <div className="border-b border-foreground/15 pb-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.19em] text-muted-foreground/80">02 · People</p>
          <h2 id="storytellers-heading" className="mt-1.5 font-display text-[28px] font-semibold leading-tight tracking-[-0.015em] text-foreground sm:text-[32px]">
            The storytellers
          </h2>
        </div>

        {statsQuery.isPending && (
          <div className="grid gap-x-10 sm:grid-cols-2">
            {[0, 1].map((item) => (
              <div key={item} className="flex items-center gap-3.5 border-b border-border py-5">
                <Skeleton className="size-11 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-3 w-24" />
                </div>
              </div>
            ))}
          </div>
        )}

        {stats && stats.authors.length > 0 && (
          <div className="grid sm:grid-cols-2 sm:gap-x-10">
            {stats.authors.map((author) => (
              <Link
                key={author.id}
                to={`/journal?author=${author.id}`}
                className="group flex items-center gap-3.5 border-b border-border py-4 transition-colors hover:bg-card/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 sm:px-2 sm:py-5"
              >
                <Avatar name={author.fullName} seed={author.id} size="lg" src={author.avatarUrl} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-foreground">{author.fullName}</span>
                  <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
                    {author.relationship} · {pluralize(author.postCount, 'entry', 'entries')}
                  </span>
                </span>
                <ArrowRight
                  className="size-4 shrink-0 text-muted-foreground/45 transition-[transform,color] duration-200 group-hover:translate-x-0.5 group-hover:text-primary"
                  aria-hidden="true"
                />
              </Link>
            ))}
          </div>
        )}

        {stats && stats.authors.length === 0 && (
          <div className="mt-6 flex flex-col items-start gap-5 rounded-2xl border border-dashed border-[#d3c9ba] bg-card/45 px-6 py-9 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-4">
              <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary text-primary">
                <BookOpen className="size-5" aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-display text-[23px] font-semibold leading-tight text-foreground">No stories yet.</h3>
                <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">
                  {canPublish
                    ? 'The first entry will introduce the storytellers of this trip.'
                    : 'When the family starts writing, their names will appear here.'}
                </p>
              </div>
            </div>
            {canPublish && (
              <Button asChild size="lg" className="shrink-0">
                <Link to="/journal/new">
                  <PenLine aria-hidden="true" />
                  Write the first entry
                </Link>
              </Button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
