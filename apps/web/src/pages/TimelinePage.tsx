import { useMemo, useState, type FormEvent } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { CalendarDays, CircleAlert, Clock, MapPin, Pencil, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthProvider';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { api, apiErrorMessage } from '@/lib/api';
import {
  endOfLocalDayIso,
  formatFullDate,
  formatTimeOfDay,
  isDateInput,
  pluralize,
  startOfLocalDayIso,
} from '@/lib/journal';
import { queryKeys } from '@/lib/query-client';
import type { TimelineEvent, TimelinePage } from '@/types/api';

function toLocalInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

interface EventDraft {
  id: string | null;
  title: string;
  description: string;
  location: string;
  startsAt: string;
}

export default function TimelinePage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = user?.role === 'ADMIN';

  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const validFrom = isDateInput(from) ? from : '';
  const validTo = isDateInput(to) ? to : '';
  const apiFilters = useMemo(
    () => ({ from: startOfLocalDayIso(validFrom) ?? '', to: endOfLocalDayIso(validTo) ?? '' }),
    [validFrom, validTo],
  );
  const activeCount = [validFrom, validTo].filter(Boolean).length;

  const timelineQuery = useInfiniteQuery({
    queryKey: queryKeys.timeline(apiFilters),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ limit: '20' });
      if (apiFilters.from) query.set('from', apiFilters.from);
      if (apiFilters.to) query.set('to', apiFilters.to);
      if (pageParam) query.set('cursor', pageParam);
      return api.get<TimelinePage>(`/timeline?${query.toString()}`);
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
  const events = useMemo(() => timelineQuery.data?.pages.flatMap((page) => page.items) ?? [], [timelineQuery.data]);

  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<TimelineEvent | null>(null);

  const createMutation = useMutation({
    mutationFn: (payload: { title: string; description: string; location: string; startsAt: string }) =>
      api.post<TimelineEvent>('/timeline', payload),
    onSuccess: () => {
      setDraft(null);
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: ['timeline'] });
      toast.success('Activity added to the timeline.');
    },
    onError: (error) => setFormError(apiErrorMessage(error)),
  });

  const updateMutation = useMutation({
    mutationFn: (input: { id: string; title: string; description: string; location: string; startsAt: string }) =>
      api.patch<TimelineEvent>(`/timeline/${input.id}`, {
        title: input.title,
        description: input.description,
        location: input.location,
        startsAt: input.startsAt,
      }),
    onSuccess: (_data, input) => {
      setDraft(null);
      setFormError(null);
      queryClient.setQueryData<InfiniteData<TimelinePage>>(['timeline', apiFilters], (data) =>
        data
          ? {
              ...data,
              pages: data.pages.map((page) => ({
                ...page,
                items: page.items.map((event) => (event.id === input.id ? { ...event, ...input } : event)),
              })),
            }
          : data,
      );
      void queryClient.invalidateQueries({ queryKey: ['timeline'] });
      toast.success('Activity updated.');
    },
    onError: (error) => setFormError(apiErrorMessage(error)),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/timeline/${id}`),
    onSuccess: () => {
      setConfirmDelete(null);
      void queryClient.invalidateQueries({ queryKey: ['timeline'] });
      toast.success('Activity removed from the timeline.');
    },
    onError: (error) => toast.error(apiErrorMessage(error)),
  });

  function openCreate() {
    setFormError(null);
    setDraft({ id: null, title: '', description: '', location: '', startsAt: '' });
  }

  function openEdit(event: TimelineEvent) {
    setFormError(null);
    setDraft({
      id: event.id,
      title: event.title,
      description: event.description,
      location: event.location,
      startsAt: toLocalInput(event.startsAt),
    });
  }

  function submitDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const title = draft.title.trim().replace(/\s+/g, ' ');
    const description = draft.description.trim();
    const location = draft.location.trim().replace(/\s+/g, ' ');
    const startsAt = fromLocalInput(draft.startsAt);
    if (title.length < 2 || title.length > 120) {
      setFormError('Title must be 2 to 120 characters.');
      return;
    }
    if (!description || description.length > 2000) {
      setFormError('Description must be 1 to 2000 characters.');
      return;
    }
    if (!location || location.length > 120) {
      setFormError('Location must be 1 to 120 characters.');
      return;
    }
    if (!startsAt) {
      setFormError('Choose a date and time for this activity.');
      return;
    }
    setFormError(null);
    if (draft.id) {
      updateMutation.mutate({ id: draft.id, title, description, location, startsAt });
    } else {
      createMutation.mutate({ title, description, location, startsAt });
    }
  }

  const saving = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="mx-auto w-full max-w-[1080px] px-5 pb-10 pt-7 sm:px-8 sm:pt-9 lg:px-10 lg:pt-12 xl:px-14">
      <header className="flex flex-wrap items-end justify-between gap-5">
        <div className="max-w-2xl">
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.19em] text-[#a7783f]">
            <CalendarDays className="size-3.5" aria-hidden="true" />
            Trip timeline
          </p>
          <h1 className="mt-3 text-balance font-display text-[38px] font-medium leading-[1.02] tracking-[-0.026em] text-foreground sm:text-[46px]">
            The shape of the trip.
          </h1>
          <p className="mt-3.5 text-[15px] leading-relaxed text-muted-foreground">
            Activities and plans in order, from the first morning to the ferry home.
          </p>
        </div>
        {isAdmin && (
          <Button onClick={openCreate}>
            <Plus aria-hidden="true" />
            New activity
          </Button>
        )}
      </header>

      <section aria-label="Filter timeline" className="mt-7 grid gap-3 rounded-2xl border border-border bg-card/55 p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div>
          <label htmlFor="timeline-from" className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.13em] text-muted-foreground/85">
            From
          </label>
          <Input id="timeline-from" type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
        </div>
        <div>
          <label htmlFor="timeline-to" className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.13em] text-muted-foreground/85">
            To
          </label>
          <Input id="timeline-to" type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
        </div>
        <Button
          variant="ghost"
          onClick={() => {
            setFrom('');
            setTo('');
          }}
          disabled={activeCount === 0}
        >
          <X aria-hidden="true" />
          Clear
        </Button>
      </section>

      <div className="mt-8">
        {timelineQuery.isPending && (
          <div className="space-y-4" aria-label="Loading timeline">
            {[0, 1, 2].map((item) => (
              <div key={item} className="flex gap-4">
                <Skeleton className="size-11 shrink-0 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-16 w-full rounded-xl" />
                </div>
              </div>
            ))}
          </div>
        )}

        {timelineQuery.isError && events.length === 0 && (
          <div role="alert" className="flex flex-col items-start gap-2 rounded-xl border border-[#e5cbc3] bg-[#fbf3f0] px-4 py-4 text-[13px] text-[#863426]">
            <span className="flex items-start gap-2">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {apiErrorMessage(timelineQuery.error)}
            </span>
            <Button variant="outline" size="sm" onClick={() => void timelineQuery.refetch()}>
              Try again
            </Button>
          </div>
        )}

        {!timelineQuery.isPending && !timelineQuery.isError && events.length === 0 && (
          <div className="rounded-2xl border border-dashed border-[#d3c9ba] bg-card/45 px-6 py-14 text-center">
            <span className="mx-auto inline-flex size-12 items-center justify-center rounded-full bg-secondary text-primary">
              <CalendarDays className="size-5" aria-hidden="true" />
            </span>
            <h2 className="mt-4 font-display text-[26px] font-semibold leading-tight text-foreground">
              {activeCount > 0 ? 'Nothing planned in these dates.' : 'The timeline is empty.'}
            </h2>
            <p className="mx-auto mt-2 max-w-sm text-[14px] leading-relaxed text-muted-foreground">
              {activeCount > 0
                ? 'Try a wider date range to see more of the trip.'
                : isAdmin
                  ? 'Add the first activity so the family can see the plan.'
                  : 'Family admins will add activities and plans here.'}
            </p>
            {activeCount > 0 ? (
              <Button
                variant="outline"
                className="mt-5"
                onClick={() => {
                  setFrom('');
                  setTo('');
                }}
              >
                Clear dates
              </Button>
            ) : (
              isAdmin && (
                <Button className="mt-5" onClick={openCreate}>
                  <Plus aria-hidden="true" />
                  Add the first activity
                </Button>
              )
            )}
          </div>
        )}

        {events.length > 0 && (
          <ol className="relative ml-2 border-l-2 border-border/80 pl-6 sm:ml-4 sm:pl-8">
            {events.map((event) => (
              <li key={event.id} className="relative pb-8 last:pb-0">
                <span
                  aria-hidden="true"
                  className="absolute -left-[35px] top-1.5 inline-flex size-4 items-center justify-center rounded-full border-2 border-background bg-[#c9954f] sm:-left-[43px]"
                />
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] font-semibold uppercase tracking-[0.13em] text-[#a7783f]">
                      <span>{formatFullDate(event.startsAt)}</span>
                      <span aria-hidden="true" className="text-muted-foreground/50">
                        ·
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium normal-case tracking-normal text-muted-foreground">
                        <Clock className="size-3" aria-hidden="true" />
                        {formatTimeOfDay(event.startsAt)}
                      </span>
                    </p>
                    <h2 className="mt-1.5 text-balance font-display text-[24px] font-semibold leading-[1.15] tracking-[-0.012em] text-foreground">
                      {event.title}
                    </h2>
                    <p className="mt-1 inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                      <MapPin className="size-3.5 text-[#a7783f]" aria-hidden="true" />
                      {event.location}
                    </p>
                  </div>
                  {isAdmin && (
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => openEdit(event)}
                        aria-label={`Edit activity ${event.title}`}
                        title="Edit activity"
                        className="inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/[0.055] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                      >
                        <Pencil className="size-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(event)}
                        aria-label={`Delete activity ${event.title}`}
                        title="Delete activity"
                        className="inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[#f4e5e0] hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
                <p className="mt-2.5 whitespace-pre-wrap break-words rounded-xl border border-border bg-card/60 px-4 py-3 text-[14px] leading-relaxed text-[#343a35]">
                  {event.description}
                </p>
                <p className="mt-1.5 text-[11.5px] text-muted-foreground/80">Added by {event.createdBy.fullName}</p>
              </li>
            ))}
          </ol>
        )}

        {timelineQuery.hasNextPage && (
          <div className="mt-8 flex justify-center">
            <Button
              variant="outline"
              onClick={() => void timelineQuery.fetchNextPage()}
              disabled={timelineQuery.isFetchingNextPage}
            >
              {timelineQuery.isFetchingNextPage ? (
                <>
                  <Spinner />
                  Loading activities…
                </>
              ) : (
                'Load more activities'
              )}
            </Button>
          </div>
        )}

        {events.length > 0 && !timelineQuery.hasNextPage && !timelineQuery.isPending && (
          <p className="mt-8 text-center text-[12px] text-muted-foreground/75">
            {pluralize(events.length, 'activity', 'activities')} on the timeline.
          </p>
        )}
      </div>

      <Dialog open={draft !== null} onOpenChange={(open) => !open && !saving && setDraft(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{draft?.id ? 'Edit activity' : 'New activity'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitDraft} noValidate className="space-y-4">
            <div>
              <label htmlFor="event-title" className="mb-1.5 block text-[13px] font-medium text-foreground/85">
                Title
              </label>
              <Input
                id="event-title"
                value={draft?.title ?? ''}
                onChange={(event) => {
                  if (draft) setDraft({ ...draft, title: event.target.value });
                  if (formError) setFormError(null);
                }}
                maxLength={120}
                placeholder="Sunrise at the harbour"
                autoFocus
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="event-location" className="mb-1.5 block text-[13px] font-medium text-foreground/85">
                  Location
                </label>
                <Input
                  id="event-location"
                  value={draft?.location ?? ''}
                  onChange={(event) => {
                    if (draft) setDraft({ ...draft, location: event.target.value });
                    if (formError) setFormError(null);
                  }}
                  maxLength={120}
                  placeholder="Old Harbour, Cascais"
                />
              </div>
              <div>
                <label htmlFor="event-starts" className="mb-1.5 block text-[13px] font-medium text-foreground/85">
                  Date and time
                </label>
                <Input
                  id="event-starts"
                  type="datetime-local"
                  value={draft?.startsAt ?? ''}
                  onChange={(event) => {
                    if (draft) setDraft({ ...draft, startsAt: event.target.value });
                    if (formError) setFormError(null);
                  }}
                />
              </div>
            </div>
            <div>
              <label htmlFor="event-description" className="mb-1.5 block text-[13px] font-medium text-foreground/85">
                Description
              </label>
              <Textarea
                id="event-description"
                value={draft?.description ?? ''}
                onChange={(event) => {
                  if (draft) setDraft({ ...draft, description: event.target.value });
                  if (formError) setFormError(null);
                }}
                rows={4}
                maxLength={2000}
                placeholder="Warm pastries on the pier while the boats came back in."
              />
            </div>
            {formError && (
              <p role="alert" className="text-[13px] text-destructive">
                {formError}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setDraft(null)} disabled={saving}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Spinner />}
                {draft?.id ? 'Save changes' : 'Add to timeline'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDelete !== null} onOpenChange={(open) => !open && !deleteMutation.isPending && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this activity?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDelete ? `“${confirmDelete.title}”` : 'This activity'} will be removed from the trip timeline for
              everyone. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Keep activity</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (confirmDelete) deleteMutation.mutate(confirmDelete.id);
              }}
            >
              {deleteMutation.isPending && <Spinner />}
              Remove activity
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
