import { useMemo, useState, type FormEvent } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { CircleAlert, Heart, MessageCircle, Pencil, Reply, Send, Trash2 } from 'lucide-react';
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
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { api, apiErrorMessage } from '@/lib/api';
import {
  canDeleteComment,
  canEditComment,
  formatDateTime,
  formatRelativeTime,
  pluralize,
} from '@/lib/journal';
import { queryKeys } from '@/lib/query-client';
import { cn } from '@/lib/utils';
import type { Comment, CommentLikeState, CommentPage, FeedPage, Post } from '@/types/api';

const MAX_COMMENT_LENGTH = 3000;

type CommentPages = InfiniteData<CommentPage>;

function updateCommentTree(comment: Comment, id: string, updater: (comment: Comment) => Comment): Comment {
  if (comment.id === id) {
    const next = updater(comment);
    return { ...next, replies: next.replies ?? comment.replies };
  }
  if (comment.replies.length === 0) return comment;
  return { ...comment, replies: comment.replies.map((reply) => updateCommentTree(reply, id, updater)) };
}

function updateCommentPages(
  data: CommentPages | undefined,
  id: string,
  updater: (comment: Comment) => Comment,
): CommentPages | undefined {
  if (!data) return data;
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map((comment) => updateCommentTree(comment, id, updater)),
    })),
  };
}

interface CommentsSectionProps {
  postId: string;
  commentCount: number;
}

export function CommentsSection({ postId, commentCount }: CommentsSectionProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [body, setBody] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [replyError, setReplyError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Comment | null>(null);

  const commentsQuery = useInfiniteQuery({
    queryKey: queryKeys.comments(postId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ limit: '20' });
      if (pageParam) query.set('cursor', pageParam);
      return api.get<CommentPage>(`/posts/${postId}/comments?${query.toString()}`);
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 15_000,
  });

  const comments = useMemo(
    () => commentsQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [commentsQuery.data],
  );

  function updatePostCommentCount(updater: (current: number) => number): void {
    queryClient.setQueriesData<InfiniteData<FeedPage>>({ queryKey: ['feed'] }, (data) => {
      if (!data) return data;
      return {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: page.items.map((post) => (post.id === postId ? { ...post, commentCount: updater(post.commentCount) } : post)),
        })),
      };
    });
    queryClient.setQueryData<Post>(['post', postId], (post) =>
      post ? { ...post, commentCount: updater(post.commentCount) } : post,
    );
  }

  const createMutation = useMutation({
    mutationFn: (input: { body: string; parentId?: string }) =>
      api.post<Comment>(`/posts/${postId}/comments`, input),
    onSuccess: (created, variables) => {
      if (variables.parentId) {
        setReplyBody('');
        setReplyError(null);
        setReplyingTo(null);
      } else {
        setBody('');
        setFormError(null);
      }
      updatePostCommentCount((current) => current + 1);
      void queryClient.invalidateQueries({ queryKey: queryKeys.comments(postId) });
      toast.success(variables.parentId ? 'Reply posted.' : 'Comment posted.');
      void created;
    },
    onError: (error, variables) => {
      const message = apiErrorMessage(error);
      if (variables.parentId) setReplyError(message);
      else setFormError(message);
      toast.error(message);
    },
  });

  const editMutation = useMutation({
    mutationFn: (input: { commentId: string; body: string }) =>
      api.patch<Comment>(`/comments/${input.commentId}`, { body: input.body }),
    onSuccess: () => {
      setEditingId(null);
      setEditBody('');
      setEditError(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.comments(postId) });
      toast.success('Comment updated.');
    },
    onError: (error) => {
      setEditError(apiErrorMessage(error));
      toast.error(apiErrorMessage(error));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (commentId: string) =>
      api.delete<{ postId: string; commentCount: number }>(`/comments/${commentId}`),
    onSuccess: (result) => {
      setConfirmDelete(null);
      updatePostCommentCount(() => result.commentCount);
      void queryClient.invalidateQueries({ queryKey: queryKeys.comments(postId) });
      toast.success('Comment deleted.');
    },
    onError: (error) => {
      toast.error(apiErrorMessage(error));
    },
  });

  const likeMutation = useMutation({
    mutationFn: (input: { commentId: string; like: boolean }) =>
      input.like
        ? api.put<CommentLikeState>(`/comments/${input.commentId}/like`)
        : api.delete<CommentLikeState>(`/comments/${input.commentId}/like`),
    onMutate: async ({ commentId, like }) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.comments(postId) });
      const previous = queryClient.getQueryData<CommentPages>(queryKeys.comments(postId));
      queryClient.setQueryData<CommentPages>(queryKeys.comments(postId), (data) =>
        updateCommentPages(data, commentId, (comment) => {
          const wasLiked = comment.likedByMe;
          const delta = like ? (wasLiked ? 0 : 1) : wasLiked ? -1 : 0;
          return { ...comment, likedByMe: like, likeCount: Math.max(0, comment.likeCount + delta) };
        }),
      );
      return { previous };
    },
    onError: (error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(queryKeys.comments(postId), context.previous);
      toast.error(apiErrorMessage(error));
    },
    onSuccess: (state, { commentId }) => {
      queryClient.setQueryData<CommentPages>(queryKeys.comments(postId), (data) =>
        updateCommentPages(data, commentId, (comment) => ({
          ...comment,
          likeCount: state.likeCount,
          likedByMe: state.likedByMe,
        })),
      );
    },
  });

  function submitRoot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = body.trim();
    if (!trimmed) {
      setFormError('Write a comment first.');
      return;
    }
    if (trimmed.length > MAX_COMMENT_LENGTH) {
      setFormError(`Comments must be 1 to ${MAX_COMMENT_LENGTH} characters.`);
      return;
    }
    setFormError(null);
    createMutation.mutate({ body: trimmed });
  }

  function submitReply(event: FormEvent<HTMLFormElement>, parentId: string) {
    event.preventDefault();
    const trimmed = replyBody.trim();
    if (!trimmed) {
      setReplyError('Write a reply first.');
      return;
    }
    if (trimmed.length > MAX_COMMENT_LENGTH) {
      setReplyError(`Comments must be 1 to ${MAX_COMMENT_LENGTH} characters.`);
      return;
    }
    setReplyError(null);
    createMutation.mutate({ body: trimmed, parentId });
  }

  function submitEdit(event: FormEvent<HTMLFormElement>, commentId: string) {
    event.preventDefault();
    const trimmed = editBody.trim();
    if (!trimmed) {
      setEditError('Write a comment first.');
      return;
    }
    if (trimmed.length > MAX_COMMENT_LENGTH) {
      setEditError(`Comments must be 1 to ${MAX_COMMENT_LENGTH} characters.`);
      return;
    }
    setEditError(null);
    editMutation.mutate({ commentId, body: trimmed });
  }

  function startReply(comment: Comment) {
    setReplyingTo(comment.id);
    setReplyBody('');
    setReplyError(null);
    setEditingId(null);
  }

  function startEdit(comment: Comment) {
    setEditingId(comment.id);
    setEditBody(comment.body);
    setEditError(null);
    setReplyingTo(null);
  }

  function renderComment(comment: Comment, depth: number): React.ReactNode {
    const edited = new Date(comment.updatedAt).getTime() - new Date(comment.createdAt).getTime() > 1500;
    const mine = canEditComment(comment, user);
    const canDelete = canDeleteComment(comment, user);
    const isLiking = likeMutation.isPending && likeMutation.variables?.commentId === comment.id;
    const isDeleting = deleteMutation.isPending && deleteMutation.variables === comment.id;
    const isEditing = editingId === comment.id;
    const isReplying = replyingTo === comment.id;

    return (
      <div key={comment.id} className="min-w-0">
        <div className="flex items-start gap-3">
          <Avatar name={comment.author.fullName} seed={comment.author.id} size="sm" src={comment.author.avatarUrl} className="mt-0.5" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="text-[13px] font-semibold leading-snug text-foreground">{comment.author.fullName}</span>
              <span className="text-[11.5px] text-muted-foreground">{comment.author.relationship}</span>
              <span className="text-[11.5px] text-muted-foreground/75" aria-hidden="true">
                ·
              </span>
              <time
                dateTime={comment.createdAt}
                title={formatDateTime(comment.createdAt)}
                className="text-[11.5px] text-muted-foreground/90"
              >
                {formatRelativeTime(comment.createdAt)}
              </time>
              {edited && (
                <>
                  <span className="text-[11.5px] text-muted-foreground/60" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[11.5px] text-muted-foreground/80">Edited</span>
                </>
              )}
            </div>

            {isEditing ? (
              <form className="mt-2" onSubmit={(event) => submitEdit(event, comment.id)}>
                <Textarea
                  aria-label="Edit comment"
                  value={editBody}
                  onChange={(event) => {
                    setEditBody(event.target.value);
                    if (editError) setEditError(null);
                  }}
                  rows={2}
                  maxLength={MAX_COMMENT_LENGTH}
                  aria-invalid={editError ? true : undefined}
                  className="min-h-[80px] text-[14px]"
                  autoFocus
                />
                {editError && (
                  <p role="alert" className="mt-1.5 text-[12.5px] text-destructive">
                    {editError}
                  </p>
                )}
                <div className="mt-2 flex items-center gap-2">
                  <Button type="submit" size="sm" disabled={editMutation.isPending}>
                    {editMutation.isPending && <Spinner />}
                    Save
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditingId(null);
                      setEditError(null);
                    }}
                    disabled={editMutation.isPending}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            ) : (
              <p className="mt-1 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-[#343a35]">
                {comment.body}
              </p>
            )}

            {!isEditing && (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[12px] text-muted-foreground">
                <button
                  type="button"
                  onClick={() => likeMutation.mutate({ commentId: comment.id, like: !comment.likedByMe })}
                  disabled={isLiking}
                  aria-pressed={comment.likedByMe}
                  aria-label={`${comment.likedByMe ? 'Unlike' : 'Like'} comment by ${comment.author.fullName}`}
                  title={comment.likedByMe ? 'Remove like' : 'Like this comment'}
                  className={cn(
                    'inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-60',
                    comment.likedByMe ? 'text-[#a5453a] hover:bg-[#f4e5e0]' : 'hover:bg-foreground/[0.05] hover:text-foreground',
                  )}
                >
                  <Heart className={cn('size-3.5', comment.likedByMe && 'fill-current')} aria-hidden="true" />
                  {comment.likeCount > 0 && <span className="tabular-nums">{comment.likeCount}</span>}
                  {comment.likeCount === 0 && <span>Like</span>}
                </button>
                <button
                  type="button"
                  onClick={() => startReply(comment)}
                  aria-label={`Reply to ${comment.author.fullName}`}
                  className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12px] font-medium transition-colors hover:bg-foreground/[0.05] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  <Reply className="size-3.5" aria-hidden="true" />
                  Reply
                </button>
                {mine && (
                  <button
                    type="button"
                    onClick={() => startEdit(comment)}
                    aria-label="Edit your comment"
                    className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12px] font-medium transition-colors hover:bg-foreground/[0.05] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                  >
                    <Pencil className="size-3.5" aria-hidden="true" />
                    Edit
                  </button>
                )}
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(comment)}
                    aria-label={`Delete comment by ${comment.author.fullName}`}
                    disabled={isDeleting}
                    className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12px] font-medium transition-colors hover:bg-[#f4e5e0] hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-60"
                  >
                    {isDeleting ? <Spinner className="size-3.5" /> : <Trash2 className="size-3.5" aria-hidden="true" />}
                    Delete
                  </button>
                )}
              </div>
            )}

            {isReplying && (
              <form className="mt-2.5" onSubmit={(event) => submitReply(event, comment.id)}>
                <Textarea
                  aria-label={`Reply to ${comment.author.fullName}`}
                  placeholder={`Reply to ${comment.author.fullName}…`}
                  value={replyBody}
                  onChange={(event) => {
                    setReplyBody(event.target.value);
                    if (replyError) setReplyError(null);
                  }}
                  rows={2}
                  maxLength={MAX_COMMENT_LENGTH}
                  aria-invalid={replyError ? true : undefined}
                  className="min-h-[78px] text-[14px]"
                  autoFocus
                />
                {replyError && (
                  <p role="alert" className="mt-1.5 text-[12.5px] text-destructive">
                    {replyError}
                  </p>
                )}
                <div className="mt-2 flex items-center gap-2">
                  <Button type="submit" size="sm" disabled={createMutation.isPending}>
                    {createMutation.isPending && <Spinner />}
                    Reply
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setReplyingTo(null);
                      setReplyError(null);
                    }}
                    disabled={createMutation.isPending}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>

        {comment.replies.length > 0 && (
          <div className={cn('mt-4 space-y-4 border-l-2 border-border/75', depth === 0 ? 'ml-[15px] pl-4 sm:ml-[19px] sm:pl-5' : 'ml-3 pl-3')}>
            {comment.replies.map((reply) => renderComment(reply, depth + 1))}
          </div>
        )}
      </div>
    );
  }

  return (
    <section id={`comments-${postId}`} aria-label="Comments" className="mt-5 border-t border-border/70 pt-5">
      <div className="mb-3 flex items-center gap-2 text-[13px] font-medium text-foreground/80">
        <MessageCircle className="size-4 text-[#a7783f]" aria-hidden="true" />
        {commentCount > 0 ? pluralize(commentCount, 'comment') : 'Comments'}
      </div>

      {user && (
        <form onSubmit={submitRoot} className="flex items-start gap-3">
          <Avatar name={user.fullName} seed={user.id} size="sm" src={user.avatarUrl} className="mt-1" />
          <div className="min-w-0 flex-1">
            <label htmlFor={`comment-input-${postId}`} className="sr-only">
              Write a comment
            </label>
            <Textarea
              id={`comment-input-${postId}`}
              placeholder="Add a kind note for the family…"
              value={body}
              onChange={(event) => {
                setBody(event.target.value);
                if (formError) setFormError(null);
              }}
              rows={2}
              maxLength={MAX_COMMENT_LENGTH}
              aria-invalid={formError ? true : undefined}
              className="min-h-[78px] text-[14px]"
            />
            {formError && (
              <p role="alert" className="mt-1.5 text-[12.5px] text-destructive">
                {formError}
              </p>
            )}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span
                className={cn(
                  'text-[11.5px] tabular-nums text-muted-foreground/75',
                  body.length > MAX_COMMENT_LENGTH - 400 && 'text-destructive',
                )}
                aria-live="polite"
              >
                {body.length > MAX_COMMENT_LENGTH - 400 ? `${body.length} / ${MAX_COMMENT_LENGTH}` : ''}
              </span>
              <Button type="submit" size="sm" disabled={createMutation.isPending}>
                {createMutation.isPending ? <Spinner /> : <Send aria-hidden="true" />}
                {createMutation.isPending ? 'Posting…' : 'Post comment'}
              </Button>
            </div>
          </div>
        </form>
      )}

      <div className="mt-5">
        {commentsQuery.isPending && (
          <div className="space-y-4" aria-label="Loading comments">
            {[0, 1].map((item) => (
              <div key={item} className="flex items-start gap-3">
                <Skeleton className="size-8 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3.5 w-32" />
                  <Skeleton className="h-4 w-11/12" />
                </div>
              </div>
            ))}
          </div>
        )}

        {commentsQuery.isError && comments.length === 0 && (
          <div role="alert" className="flex flex-col items-start gap-2 rounded-xl border border-[#e5cbc3] bg-[#fbf3f0] px-4 py-3 text-[13px] text-[#863426]">
            <span className="flex items-start gap-2">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {apiErrorMessage(commentsQuery.error)}
            </span>
            <Button variant="outline" size="sm" onClick={() => void commentsQuery.refetch()}>
              Try again
            </Button>
          </div>
        )}

        {!commentsQuery.isPending && !commentsQuery.isError && comments.length === 0 && (
          <p className="rounded-xl border border-dashed border-[#d3c9ba] bg-card/40 px-4 py-5 text-center text-[13px] leading-relaxed text-muted-foreground">
            No comments yet. Start the conversation.
          </p>
        )}

        {comments.length > 0 && <div className="space-y-5">{comments.map((comment) => renderComment(comment, 0))}</div>}

        {commentsQuery.hasNextPage && (
          <div className="mt-5 flex justify-center">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void commentsQuery.fetchNextPage()}
              disabled={commentsQuery.isFetchingNextPage}
            >
              {commentsQuery.isFetchingNextPage ? (
                <>
                  <Spinner />
                  Loading comments…
                </>
              ) : (
                'Load more comments'
              )}
            </Button>
          </div>
        )}
      </div>

      <AlertDialog open={confirmDelete !== null} onOpenChange={(open) => !open && !deleteMutation.isPending && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this comment?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDelete
                ? `“${confirmDelete.body.slice(0, 90)}${confirmDelete.body.length > 90 ? '…' : ''}” will be removed, along with any replies under it. This cannot be undone.`
                : 'This cannot be undone.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Keep comment</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (confirmDelete) deleteMutation.mutate(confirmDelete.id);
              }}
            >
              {deleteMutation.isPending && <Spinner />}
              {deleteMutation.isPending ? 'Deleting…' : 'Delete comment'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
