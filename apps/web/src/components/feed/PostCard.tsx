import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil, Trash2 } from 'lucide-react';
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
import { Spinner } from '@/components/ui/spinner';
import { api, apiErrorMessage } from '@/lib/api';
import { CATEGORY_META, canManagePost, formatFeedTimestamp } from '@/lib/journal';
import type { Post } from '@/types/api';
import { CommentsSection } from '@/components/comments/CommentsSection';
import { PostImageGallery } from './PostImageGallery';
import { ReactionBar } from './ReactionBar';

export function PostCard({ post }: { post: Post }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const editable = canManagePost(post, user);
  const meta = CATEGORY_META[post.category];
  const CategoryIcon = meta.icon;
  const edited = new Date(post.updatedAt).getTime() - new Date(post.createdAt).getTime() > 1500;

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/posts/${post.id}`),
    onSuccess: () => {
      setConfirmOpen(false);
      queryClient.removeQueries({ queryKey: ['post', post.id] });
      void queryClient.invalidateQueries({ queryKey: ['feed'] });
      void queryClient.invalidateQueries({ queryKey: ['stats'] });
      void queryClient.invalidateQueries({ queryKey: ['filters'] });
      toast.success('Entry removed from the journal.');
    },
    onError: (error) => {
      toast.error(apiErrorMessage(error));
    },
  });

  return (
    <article className="border-b border-border/85 pb-10 pt-9 first:pt-1 sm:pb-12" aria-labelledby={`post-title-${post.id}`}>
      <div className="flex items-start gap-3.5">
        <Avatar name={post.author.fullName} seed={post.author.id} size="md" src={post.author.avatarUrl} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-[14px] font-semibold leading-snug text-foreground">{post.author.fullName}</span>
            <span className="text-[12px] text-muted-foreground">{post.author.relationship}</span>
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[12px] text-muted-foreground">
            <time dateTime={post.createdAt}>{formatFeedTimestamp(post.createdAt)}</time>
            {edited && (
              <>
                <span aria-hidden="true">·</span>
                <span>Edited</span>
              </>
            )}
          </p>
        </div>

        {editable && (
          <div className="-mr-2 -mt-1.5 flex shrink-0 items-center gap-0.5">
            <Link
              to={`/journal/${post.id}/edit`}
              aria-label={`Edit ${post.title}`}
              title="Edit entry"
              className="inline-flex size-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/[0.055] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 sm:size-9"
            >
              <Pencil className="size-[16px]" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              aria-label={`Delete ${post.title}`}
              title="Delete entry"
              className="inline-flex size-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[#f4e5e0] hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 sm:size-9"
            >
              <Trash2 className="size-[16px]" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      <div className="mt-5 sm:pl-[54px]">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em]" style={{ color: meta.accent }}>
          <CategoryIcon className="size-3.5" aria-hidden="true" />
          {meta.label}
        </p>
        <h2
          id={`post-title-${post.id}`}
          className="mt-2.5 text-balance font-display text-[27px] font-semibold leading-[1.12] tracking-[-0.018em] text-foreground sm:text-[32px]"
        >
          {post.title}
        </h2>
        <p className="mt-3.5 whitespace-pre-wrap break-words text-[15.5px] leading-[1.72] text-[#343a35] sm:text-[16px]">
          {post.content}
        </p>

        {post.images.length > 0 && (
          <div className="mt-6">
            <PostImageGallery images={post.images} title={post.title} />
          </div>
        )}

        <div className="mt-5">
          <ReactionBar postId={post.id} reactions={post.reactions} />
        </div>

        <CommentsSection postId={post.id} commentCount={post.commentCount} />
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={(open) => !deleteMutation.isPending && setConfirmOpen(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this entry?</AlertDialogTitle>
            <AlertDialogDescription>
              “{post.title}” will be removed from the journal for everyone, along with its photos and reactions. This
              cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Keep entry</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              onClick={(event) => {
                event.preventDefault();
                deleteMutation.mutate();
              }}
            >
              {deleteMutation.isPending && <Spinner />}
              {deleteMutation.isPending ? 'Removing…' : 'Remove entry'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}
