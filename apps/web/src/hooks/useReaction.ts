import { useMutation, useQueryClient, type InfiniteData, type QueryKey } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, apiErrorMessage } from '@/lib/api';
import { REACTION_META } from '@/lib/journal';
import type { FeedPage, Post, ReactionEmoji, ReactionState } from '@/types/api';

export interface ReactionAction {
  emoji: ReactionEmoji;
  /** True when the person tapped their current reaction again to remove it. */
  remove: boolean;
}

/** Applies a reaction change to a local summary without mutating the original. */
export function applyReactionChange(current: ReactionState, nextEmoji: ReactionEmoji | null): ReactionState {
  const previous = current.mine;
  const base =
    current.summary.length > 0
      ? current.summary
      : REACTION_META.map((meta) => ({ emoji: meta.emoji, count: 0 }));
  const summary = base.map((item) => {
    let count = item.count;
    if (item.emoji === previous) count -= 1;
    if (item.emoji === nextEmoji) count += 1;
    return { ...item, count: Math.max(0, count) };
  });
  return { summary, mine: nextEmoji };
}

type PostUpdater = (post: Post) => Post;

export function updatePostInCaches(queryClient: ReturnType<typeof useQueryClient>, postId: string, updater: PostUpdater): void {
  queryClient.setQueriesData<InfiniteData<FeedPage>>({ queryKey: ['feed'] }, (data) => {
    if (!data) return data;
    return {
      ...data,
      pages: data.pages.map((page) => ({
        ...page,
        items: page.items.map((post) => (post.id === postId ? updater(post) : post)),
      })),
    };
  });
  queryClient.setQueryData<Post>(['post', postId], (post) => (post ? updater(post) : post));
}

function findPost(queryClient: ReturnType<typeof useQueryClient>, postId: string): Post | undefined {
  const detail = queryClient.getQueryData<Post>(['post', postId]);
  if (detail) return detail;
  const feeds = queryClient.getQueriesData<InfiniteData<FeedPage>>({ queryKey: ['feed'] });
  for (const [, data] of feeds) {
    for (const page of data?.pages ?? []) {
      const found = page.items.find((post) => post.id === postId);
      if (found) return found;
    }
  }
  return undefined;
}

export function useReactToPost(postId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (action: ReactionAction) =>
      action.remove
        ? api.delete<ReactionState>(`/posts/${postId}/reaction`)
        : api.put<ReactionState>(`/posts/${postId}/reaction`, { emoji: action.emoji }),

    onMutate: async (action) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: ['feed'] }),
        queryClient.cancelQueries({ queryKey: ['post', postId] }),
      ]);

      const previousFeed = queryClient.getQueriesData<InfiniteData<FeedPage>>({ queryKey: ['feed'] });
      const previousPost = queryClient.getQueryData<Post>(['post', postId]);
      const nextEmoji = action.remove ? null : action.emoji;

      updatePostInCaches(queryClient, postId, (post) => ({
        ...post,
        reactions: applyReactionChange(post.reactions, nextEmoji),
      }));

      return { previousFeed: previousFeed as Array<[QueryKey, InfiniteData<FeedPage> | undefined]>, previousPost };
    },

    onError: (error, _action, context) => {
      if (context?.previousFeed) {
        for (const [key, data] of context.previousFeed) queryClient.setQueryData(key, data);
      }
      if (context?.previousPost) queryClient.setQueryData(['post', postId], context.previousPost);
      toast.error(apiErrorMessage(error));
    },

    onSuccess: (serverState) => {
      // Replace the optimistic state with the server's authoritative totals.
      updatePostInCaches(queryClient, postId, (post) => ({ ...post, reactions: serverState }));
    },
  });
}

/** Reads the viewer's current reaction before a click so the mutation knows whether to add, change or remove. */
export function useReactionAction(postId: string) {
  const queryClient = useQueryClient();
  const mutation = useReactToPost(postId);

  function react(emoji: ReactionEmoji) {
    if (mutation.isPending) return;
    const current = findPost(queryClient, postId)?.reactions.mine ?? null;
    mutation.mutate({ emoji, remove: current === emoji });
  }

  return { react, isPending: mutation.isPending };
}
