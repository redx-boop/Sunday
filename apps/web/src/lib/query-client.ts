import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
        return failureCount < 1;
      },
    },
    mutations: {
      retry: false,
    },
  },
});

export const queryKeys = {
  feed: (filters: Record<string, string | undefined>) => ['feed', filters] as const,
  post: (id: string) => ['post', id] as const,
  filters: () => ['filters'] as const,
  stats: () => ['stats'] as const,
  family: () => ['family'] as const,
  account: () => ['account', 'self'] as const,
  comments: (postId: string) => ['comments', postId] as const,
  notifications: () => ['notifications', 'list'] as const,
  notificationsUnread: () => ['notifications', 'unread'] as const,
  galleryPhotos: (filters: Record<string, string | undefined>) => ['gallery', 'photos', filters] as const,
  galleryAlbums: () => ['gallery', 'albums'] as const,
  galleryUploaders: () => ['gallery', 'uploaders'] as const,
  polls: () => ['polls'] as const,
  timeline: (filters: Record<string, string | undefined>) => ['timeline', filters] as const,
  announcements: () => ['announcements'] as const,
};
