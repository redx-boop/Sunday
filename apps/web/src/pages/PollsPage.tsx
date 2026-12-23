import { useState, type FormEvent } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { BarChart3, CircleAlert, Clock, Pencil, Plus, Trash2, X } from 'lucide-react';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { api, apiErrorMessage } from '@/lib/api';
import { formatDateTime, pluralize } from '@/lib/journal';
import { queryKeys } from '@/lib/query-client';
import { cn } from '@/lib/utils';
import type { Poll, PollPage } from '@/types/api';

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 10;

function toLocalInput(iso: string | null): string {
  if (!iso) return '';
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

interface PollDraft {
  id: string | null;
  question: string;
  description: string;
  options: string[];
  expiresAt: string;
}

export default function PollsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = user?.role === 'ADMIN';

  const pollsQuery = useInfiniteQuery({
    queryKey: queryKeys.polls(),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ limit: '10' });
      if (pageParam) query.set('cursor', pageParam);
      return api.get<PollPage>(`/polls?${query.toString()}`);
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
  const polls = pollsQuery.data?.pages.flatMap((page) => page.items) ?? [];

  const [draft, setDraft] = useState<PollDraft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Poll | null>(null);

  function patchPollInCache(updated: Poll): void {
    queryClient.setQueryData<InfiniteData<PollPage>>(queryKeys.polls(), (data) =>
      data
        ? {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              items: page.items.map((poll) => (poll.id === updated.id ? updated : poll)),
            })),
          }
        : data,
    );
  }

  const voteMutation = useMutation({
    mutationFn: (input: { pollId: string; optionId: string }) =>
      api.post<Poll>(`/polls/${input.pollId}/vote`, { optionId: input.optionId }),
    onSuccess: (poll) => {
      patchPollInCache(poll);
      void queryClient.invalidateQueries({ queryKey: queryKeys.polls() });
      toast.success('Vote counted.');
    },
    onError: (error) => {
      toast.error(apiErrorMessage(error));
      void queryClient.invalidateQueries({ queryKey: queryKeys.polls() });
    },
  });

  const createMutation = useMutation({
    mutationFn: (payload: { question: string; description?: string; options: string[]; expiresAt?: string }) =>
      api.post<Poll>('/polls', payload),
    onSuccess: () => {
      setDraft(null);
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.polls() });
      toast.success('Poll published.');
    },
    onError: (error) => setFormError(apiErrorMessage(error)),
  });

  const updateMutation = useMutation({
    mutationFn: (input: { id: string; question: string; description: string; expiresAt: string | null }) =>
      api.patch<Poll>(`/polls/${input.id}`, {
        question: input.question,
        description: input.description,
        expiresAt: input.expiresAt,
      }),
    onSuccess: () => {
      setDraft(null);
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.polls() });
      toast.success('Poll updated.');
    },
    onError: (error) => setFormError(apiErrorMessage(error)),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/polls/${id}`),
    onSuccess: () => {
      setConfirmDelete(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.polls() });
      toast.success('Poll deleted.');
    },
    onError: (error) => toast.error(apiErrorMessage(error)),
  });

  function openCreate() {
    setFormError(null);
    setDraft({ id: null, question: '', description: '', options: ['', ''], expiresAt: '' });
  }

  function openEdit(poll: Poll) {
    setFormError(null);
    setDraft({
      id: poll.id,
      question: poll.question,
      description: poll.description ?? '',
      options: poll.options.map((option) => option.label),
      expiresAt: toLocalInput(poll.expiresAt),
    });
  }

  function submitDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const question = draft.question.trim().replace(/\s+/g, ' ');
    const description = draft.description.trim();
    if (question.length < 3) {
      setFormError('Question must be 3 to 200 characters.');
      return;
    }
    if (question.length > 200) {
      setFormError('Question must be 3 to 200 characters.');
      return;
    }
    if (description.length > 500) {
      setFormError('Description can be at most 500 characters.');
      return;
    }
    const expiresIso = draft.expiresAt ? fromLocalInput(draft.expiresAt) : null;
    if (draft.expiresAt && !expiresIso) {
      setFormError('Enter a valid closing time.');
      return;
    }
    if (draft.id) {
      if (expiresIso && new Date(expiresIso).getTime() <= Date.now()) {
        setFormError('The closing time must be in the future.');
        return;
      }
      setFormError(null);
      updateMutation.mutate({
        id: draft.id,
        question,
        description,
        expiresAt: expiresIso,
      });
      return;
    }

    const options = draft.options.map((option) => option.trim()).filter(Boolean);
    if (options.length < MIN_OPTIONS) {
      setFormError('Add at least two options.');
      return;
    }
    if (options.length > MAX_OPTIONS) {
      setFormError('A poll can have at most 10 options.');
      return;
    }
    if (options.some((option) => option.length > 120)) {
      setFormError('Each option must be 1 to 120 characters.');
      return;
    }
    const seen = new Set<string>();
    for (const option of options) {
      const key = option.toLowerCase();
      if (seen.has(key)) {
        setFormError('Each option must be different.');
        return;
      }
      seen.add(key);
    }
    if (expiresIso && new Date(expiresIso).getTime() <= Date.now()) {
      setFormError('The closing time must be in the future.');
      return;
    }
    setFormError(null);
    createMutation.mutate({
      question,
      ...(description ? { description } : {}),
      options,
      ...(expiresIso ? { expiresAt: expiresIso } : {}),
    });
  }

  function updateOption(index: number, value: string) {
    if (!draft) return;
    setDraft({ ...draft, options: draft.options.map((option, itemIndex) => (itemIndex === index ? value : option)) });
    if (formError) setFormError(null);
  }

  const saving = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="mx-auto w-full max-w-[1080px] px-5 pb-10 pt-7 sm:px-8 sm:pt-9 lg:px-10 lg:pt-12 xl:px-14">
      <header className="flex flex-wrap items-end justify-between gap-5">
        <div className="max-w-2xl">
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.19em] text-[#a7783f]">
            <BarChart3 className="size-3.5" aria-hidden="true" />
            Family polls
          </p>
          <h1 className="mt-3 text-balance font-display text-[38px] font-medium leading-[1.02] tracking-[-0.026em] text-foreground sm:text-[46px]">
            Decide it together.
          </h1>
          <p className="mt-3.5 text-[15px] leading-relaxed text-muted-foreground">
            Quick family votes about the trip. Everyone gets one vote per poll.
          </p>
        </div>
        {isAdmin && (
          <Button onClick={openCreate}>
            <Plus aria-hidden="true" />
            New poll
          </Button>
        )}
      </header>

      <div className="mt-8">
        {pollsQuery.isPending && (
          <div className="grid gap-5 lg:grid-cols-2" aria-label="Loading polls">
            {[0, 1].map((item) => (
              <Skeleton key={item} className="h-64 rounded-2xl" />
            ))}
          </div>
        )}

        {pollsQuery.isError && polls.length === 0 && (
          <div role="alert" className="flex flex-col items-start gap-2 rounded-xl border border-[#e5cbc3] bg-[#fbf3f0] px-4 py-4 text-[13px] text-[#863426]">
            <span className="flex items-start gap-2">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {apiErrorMessage(pollsQuery.error)}
            </span>
            <Button variant="outline" size="sm" onClick={() => void pollsQuery.refetch()}>
              Try again
            </Button>
          </div>
        )}

        {!pollsQuery.isPending && !pollsQuery.isError && polls.length === 0 && (
          <div className="rounded-2xl border border-dashed border-[#d3c9ba] bg-card/45 px-6 py-14 text-center">
            <span className="mx-auto inline-flex size-12 items-center justify-center rounded-full bg-secondary text-primary">
              <BarChart3 className="size-5" aria-hidden="true" />
            </span>
            <h2 className="mt-4 font-display text-[26px] font-semibold leading-tight text-foreground">No polls yet.</h2>
            <p className="mx-auto mt-2 max-w-sm text-[14px] leading-relaxed text-muted-foreground">
              {isAdmin
                ? 'Ask the family a question with a few choices. Results update live.'
                : 'When a family admin asks a question, you can vote here.'}
            </p>
            {isAdmin && (
              <Button className="mt-5" onClick={openCreate}>
                <Plus aria-hidden="true" />
                Create the first poll
              </Button>
            )}
          </div>
        )}

        {polls.length > 0 && (
          <ul className="grid gap-5 lg:grid-cols-2">
            {polls.map((poll) => {
              const voted = poll.myVoteOptionId !== null;
              const closed = poll.status === 'closed';
              const showResults = voted || closed;
              const voting = voteMutation.isPending && voteMutation.variables?.pollId === poll.id;
              return (
                <li key={poll.id} className="flex min-w-0 flex-col rounded-2xl border border-border bg-card/70 p-5 sm:p-6">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={closed ? 'muted' : voted ? 'sage' : 'ochre'}>
                          {closed ? 'Closed' : voted ? 'Voted' : 'Open'}
                        </Badge>
                        {poll.expiresAt && !closed && (
                          <span className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground">
                            <Clock className="size-3" aria-hidden="true" />
                            Closes {formatDateTime(poll.expiresAt)}
                          </span>
                        )}
                      </div>
                      <h2 className="mt-2.5 text-balance font-display text-[24px] font-semibold leading-[1.15] tracking-[-0.012em] text-foreground">
                        {poll.question}
                      </h2>
                      {poll.description && (
                        <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted-foreground">{poll.description}</p>
                      )}
                    </div>
                    {isAdmin && (
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => openEdit(poll)}
                          aria-label={`Edit poll ${poll.question}`}
                          title="Edit poll"
                          className="inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/[0.055] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                        >
                          <Pencil className="size-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(poll)}
                          aria-label={`Delete poll ${poll.question}`}
                          title="Delete poll"
                          className="inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[#f4e5e0] hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex-1 space-y-2">
                    {poll.options.map((option) => {
                      const chosen = poll.myVoteOptionId === option.id;
                      return showResults ? (
                        <div
                          key={option.id}
                          className={cn(
                            'relative overflow-hidden rounded-lg border px-3 py-2.5',
                            chosen ? 'border-primary/40 bg-secondary/60' : 'border-border bg-background/40',
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn('absolute inset-y-0 left-0 transition-[width] duration-500', chosen ? 'bg-primary/15' : 'bg-foreground/[0.055]')}
                            style={{ width: `${option.percentage}%` }}
                          />
                          <span className="relative flex items-center justify-between gap-3 text-[14px]">
                            <span className={cn('min-w-0 break-words', chosen && 'font-semibold text-foreground')}>
                              {option.label}
                              {chosen && <span className="ml-2 text-[11px] font-medium uppercase tracking-[0.1em] text-primary">Your vote</span>}
                            </span>
                            <span className="shrink-0 text-[12.5px] tabular-nums text-muted-foreground">
                              {option.voteCount} · {option.percentage}%
                            </span>
                          </span>
                        </div>
                      ) : (
                        <button
                          key={option.id}
                          type="button"
                          disabled={voting}
                          onClick={() => voteMutation.mutate({ pollId: poll.id, optionId: option.id })}
                          className="flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-background/40 px-3 py-2.5 text-left text-[14px] text-foreground transition-colors hover:border-[#cfc7b9] hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-60"
                        >
                          <span className="min-w-0 break-words">{option.label}</span>
                          {voting && <Spinner className="size-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-[12px] text-muted-foreground">
                    <span>
                      {pluralize(poll.totalVotes, 'vote')} · Asked by {poll.createdBy.fullName}
                    </span>
                    {!showResults && <span>Choose one answer.</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {pollsQuery.hasNextPage && (
          <div className="mt-8 flex justify-center">
            <Button variant="outline" onClick={() => void pollsQuery.fetchNextPage()} disabled={pollsQuery.isFetchingNextPage}>
              {pollsQuery.isFetchingNextPage ? (
                <>
                  <Spinner />
                  Loading polls…
                </>
              ) : (
                'Load more polls'
              )}
            </Button>
          </div>
        )}
      </div>

      <Dialog open={draft !== null} onOpenChange={(open) => !open && !saving && setDraft(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{draft?.id ? 'Edit poll' : 'New poll'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitDraft} noValidate className="space-y-4">
            <div>
              <label htmlFor="poll-question" className="mb-1.5 block text-[13px] font-medium text-foreground/85">
                Question
              </label>
              <Input
                id="poll-question"
                value={draft?.question ?? ''}
                onChange={(event) => {
                  if (draft) setDraft({ ...draft, question: event.target.value });
                  if (formError) setFormError(null);
                }}
                maxLength={200}
                placeholder="Where should we eat on the last night?"
                autoFocus
              />
            </div>
            <div>
              <label htmlFor="poll-description" className="mb-1.5 block text-[13px] font-medium text-foreground/85">
                Description <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <Textarea
                id="poll-description"
                value={draft?.description ?? ''}
                onChange={(event) => {
                  if (draft) setDraft({ ...draft, description: event.target.value });
                  if (formError) setFormError(null);
                }}
                rows={2}
                maxLength={500}
                placeholder="Pick one place. We will book a table on Friday."
              />
            </div>

            {!draft?.id && draft && (
              <div>
                <p className="mb-1.5 text-[13px] font-medium text-foreground/85">Answer options</p>
                <ul className="space-y-2">
                  {draft.options.map((option, index) => (
                    <li key={index} className="flex items-center gap-2">
                      <label htmlFor={`poll-option-${index}`} className="sr-only">
                        Option {index + 1}
                      </label>
                      <Input
                        id={`poll-option-${index}`}
                        value={option}
                        onChange={(event) => updateOption(index, event.target.value)}
                        maxLength={120}
                        placeholder={`Option ${index + 1}`}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setDraft({ ...draft, options: draft.options.filter((_, itemIndex) => itemIndex !== index) });
                          if (formError) setFormError(null);
                        }}
                        disabled={draft.options.length <= MIN_OPTIONS}
                        aria-label={`Remove option ${index + 1}`}
                        title="Remove option"
                        className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[#f4e5e0] hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-35"
                      >
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
                {draft.options.length < MAX_OPTIONS && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="mt-2"
                    onClick={() => setDraft({ ...draft, options: [...draft.options, ''] })}
                  >
                    <Plus aria-hidden="true" />
                    Add option
                  </Button>
                )}
              </div>
            )}

            <div>
              <label htmlFor="poll-expires" className="mb-1.5 block text-[13px] font-medium text-foreground/85">
                {draft?.id ? 'Closes at' : 'Closing time'}{' '}
                <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <Input
                id="poll-expires"
                type="datetime-local"
                value={draft?.expiresAt ?? ''}
                onChange={(event) => {
                  if (draft) setDraft({ ...draft, expiresAt: event.target.value });
                  if (formError) setFormError(null);
                }}
              />
              <p className="mt-1 text-[11.5px] text-muted-foreground">
                {draft?.id ? 'Leave empty to keep the poll open.' : 'Leave empty for a poll that stays open.'}
              </p>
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
                {draft?.id ? 'Save changes' : 'Publish poll'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDelete !== null} onOpenChange={(open) => !open && !deleteMutation.isPending && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this poll?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDelete ? `“${confirmDelete.question}”` : 'This poll'} and all of its votes will be removed. This
              cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Keep poll</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (confirmDelete) deleteMutation.mutate(confirmDelete.id);
              }}
            >
              {deleteMutation.isPending && <Spinner />}
              Delete poll
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
