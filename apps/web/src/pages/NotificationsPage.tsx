import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Bell, CircleAlert, Megaphone, Trash2 } from 'lucide-react';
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
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { api, apiErrorMessage } from '@/lib/api';
import { formatRelativeTime } from '@/lib/journal';
import { queryKeys } from '@/lib/query-client';
import { cn } from '@/lib/utils';
import type { Announcement, AnnouncementPage, AppNotification, NotificationPage } from '@/types/api';

function notificationText(notification: AppNotification): string {
  const actor = notification.actor?.fullName ?? 'A family member';
  switch (notification.type) {
    case 'COMMENT_ON_POST':
      return `${actor} commented on your entry`;
    case 'REPLY_TO_COMMENT':
      return `${actor} replied to your comment`;
    case 'REACTION_ON_POST':
      return `${actor} reacted to your entry`;
    case 'ANNOUNCEMENT':
      return `${actor} shared an announcement`;
    default:
      return 'New activity';
  }
}

export default function NotificationsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = user?.role === 'ADMIN';

  const notificationsQuery = useInfiniteQuery({
    queryKey: queryKeys.notifications(),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ limit: '20' });
      if (pageParam) query.set('cursor', pageParam);
      return api.get<NotificationPage>(`/notifications?${query.toString()}`);
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  const announcementsQuery = useInfiniteQuery({
    queryKey: queryKeys.announcements(),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ limit: '10' });
      if (pageParam) query.set('cursor', pageParam);
      return api.get<AnnouncementPage>(`/announcements?${query.toString()}`);
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  const notifications = notificationsQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const unreadCount = notificationsQuery.data?.pages[0]?.unreadCount ?? 0;
  const announcements = announcementsQuery.data?.pages.flatMap((page) => page.items) ?? [];

  const markReadMutation = useMutation({
    mutationFn: (id: string) => api.patch<{ unreadCount: number }>(`/notifications/${id}/read`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notificationsUnread() });
    },
    onError: (error) => toast.error(apiErrorMessage(error)),
  });

  const markAllMutation = useMutation({
    mutationFn: () => api.post<{ unreadCount: number }>('/notifications/read-all'),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notificationsUnread() });
      toast.success('All caught up.');
    },
    onError: (error) => toast.error(apiErrorMessage(error)),
  });

  const [announcementOpen, setAnnouncementOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Announcement | null>(null);

  const createAnnouncementMutation = useMutation({
    mutationFn: (payload: { title: string; body: string }) => api.post<Announcement>('/announcements', payload),
    onSuccess: () => {
      setAnnouncementOpen(false);
      setTitle('');
      setBody('');
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.announcements() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notificationsUnread() });
      toast.success('Announcement shared with the family.');
    },
    onError: (error) => setFormError(apiErrorMessage(error)),
  });

  const deleteAnnouncementMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/announcements/${id}`),
    onSuccess: () => {
      setConfirmDelete(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.announcements() });
      toast.success('Announcement removed.');
    },
    onError: (error) => toast.error(apiErrorMessage(error)),
  });

  function submitAnnouncement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();
    if (trimmedTitle.length < 2) {
      setFormError('Give the announcement a title (at least 2 characters).');
      return;
    }
    if (trimmedTitle.length > 120) {
      setFormError('The title can be at most 120 characters.');
      return;
    }
    if (!trimmedBody) {
      setFormError('Write a short message for the family.');
      return;
    }
    if (trimmedBody.length > 2000) {
      setFormError('The message can be at most 2000 characters.');
      return;
    }
    setFormError(null);
    createAnnouncementMutation.mutate({ title: trimmedTitle, body: trimmedBody });
  }

  return (
    <div className="mx-auto w-full max-w-[1080px] px-5 pb-10 pt-7 sm:px-8 sm:pt-9 lg:px-10 lg:pt-12 xl:px-14">
      <header className="flex flex-wrap items-end justify-between gap-5">
        <div className="max-w-2xl">
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.19em] text-[#a7783f]">
            <Bell className="size-3.5" aria-hidden="true" />
            Family updates
          </p>
          <h1 className="mt-3 text-balance font-display text-[38px] font-medium leading-[1.02] tracking-[-0.026em] text-foreground sm:text-[46px]">
            What the family has been up to.
          </h1>
          <p className="mt-3.5 text-[15px] leading-relaxed text-muted-foreground">
            Comments, replies, reactions and announcements in one place.
          </p>
        </div>
        {unreadCount > 0 && (
          <Button
            variant="outline"
            onClick={() => markAllMutation.mutate()}
            disabled={markAllMutation.isPending}
          >
            {markAllMutation.isPending && <Spinner />}
            Mark all as read
          </Button>
        )}
      </header>

      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-12">
        <section aria-labelledby="notifications-heading" className="min-w-0">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-foreground/15 pb-3">
            <h2 id="notifications-heading" className="font-display text-[26px] font-semibold leading-tight tracking-[-0.015em] text-foreground">
              Your notifications
            </h2>
            {unreadCount > 0 && (
              <span className="text-[11px] font-semibold uppercase tracking-[0.13em] text-[#a5453a]">
                {unreadCount} unread
              </span>
            )}
          </div>

          {notificationsQuery.isPending && (
            <div className="space-y-4 pt-5" aria-label="Loading notifications">
              {[0, 1, 2].map((item) => (
                <div key={item} className="flex items-start gap-3">
                  <Skeleton className="size-9 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3 w-24" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {notificationsQuery.isError && notifications.length === 0 && (
            <div role="alert" className="mt-5 flex flex-col items-start gap-2 rounded-xl border border-[#e5cbc3] bg-[#fbf3f0] px-4 py-3 text-[13px] text-[#863426]">
              <span className="flex items-start gap-2">
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {apiErrorMessage(notificationsQuery.error)}
              </span>
              <Button variant="outline" size="sm" onClick={() => void notificationsQuery.refetch()}>
                Try again
              </Button>
            </div>
          )}

          {!notificationsQuery.isPending && !notificationsQuery.isError && notifications.length === 0 && (
            <p className="mt-5 rounded-xl border border-dashed border-[#d3c9ba] bg-card/45 px-4 py-8 text-center text-[13.5px] leading-relaxed text-muted-foreground">
              Nothing new right now. When someone comments, replies or reacts, it will show up here.
            </p>
          )}

          {notifications.length > 0 && (
            <ul className="mt-2 divide-y divide-border">
              {notifications.map((notification) => {
                const unread = notification.readAt === null;
                const href =
                  notification.type === 'ANNOUNCEMENT'
                    ? '#announcements'
                    : notification.post
                      ? '/journal'
                      : undefined;
                const body = (
                  <>
                    <span className="relative mt-0.5 shrink-0">
                      {notification.actor ? (
                        <Avatar name={notification.actor.fullName} seed={notification.actor.id} size="sm" src={notification.actor.avatarUrl} />
                      ) : (
                        <span className="inline-flex size-8 items-center justify-center rounded-full bg-secondary text-primary">
                          <Megaphone className="size-3.5" aria-hidden="true" />
                        </span>
                      )}
                      {unread && (
                        <span
                          aria-label="Unread"
                          className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full border-2 border-background bg-[#c0614f]"
                        />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block text-[14px] leading-snug', unread ? 'font-semibold text-foreground' : 'text-foreground/85')}>
                        {notificationText(notification)}
                      </span>
                      {(notification.post || notification.announcement) && (
                        <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
                          {notification.post?.title ?? notification.announcement?.title}
                        </span>
                      )}
                      {notification.commentPreview && (
                        <span className="mt-1 block text-[13px] italic leading-relaxed text-muted-foreground">
                          “{notification.commentPreview}”
                        </span>
                      )}
                      <span className="mt-1 block text-[11.5px] text-muted-foreground/80">
                        {formatRelativeTime(notification.createdAt)}
                      </span>
                    </span>
                  </>
                );

                return (
                  <li key={notification.id}>
                    {href ? (
                      <Link
                        to={href}
                        onClick={() => {
                          if (unread) markReadMutation.mutate(notification.id);
                        }}
                        className="flex items-start gap-3 rounded-lg px-2 py-3.5 transition-colors hover:bg-card/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                      >
                        {body}
                      </Link>
                    ) : (
                      <div className="flex items-start gap-3 px-2 py-3.5">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {notificationsQuery.hasNextPage && (
            <div className="mt-5 flex justify-center">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void notificationsQuery.fetchNextPage()}
                disabled={notificationsQuery.isFetchingNextPage}
              >
                {notificationsQuery.isFetchingNextPage ? (
                  <>
                    <Spinner />
                    Loading…
                  </>
                ) : (
                  'Load more notifications'
                )}
              </Button>
            </div>
          )}
        </section>

        <section id="announcements" aria-labelledby="announcements-heading" className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-foreground/15 pb-3">
            <h2 id="announcements-heading" className="font-display text-[26px] font-semibold leading-tight tracking-[-0.015em] text-foreground">
              Announcements
            </h2>
            {isAdmin && (
              <Button size="sm" className="shrink-0" onClick={() => setAnnouncementOpen(true)}>
                <Megaphone aria-hidden="true" />
                New announcement
              </Button>
            )}
          </div>

          {announcementsQuery.isPending && (
            <div className="mt-5 space-y-3" aria-label="Loading announcements">
              <Skeleton className="h-20 w-full rounded-xl" />
              <Skeleton className="h-20 w-full rounded-xl" />
            </div>
          )}

          {announcementsQuery.isError && announcements.length === 0 && (
            <div role="alert" className="mt-5 flex flex-col items-start gap-2 rounded-xl border border-[#e5cbc3] bg-[#fbf3f0] px-4 py-3 text-[13px] text-[#863426]">
              <span className="flex items-start gap-2">
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {apiErrorMessage(announcementsQuery.error)}
              </span>
              <Button variant="outline" size="sm" onClick={() => void announcementsQuery.refetch()}>
                Try again
              </Button>
            </div>
          )}

          {!announcementsQuery.isPending && !announcementsQuery.isError && announcements.length === 0 && (
            <p className="mt-5 rounded-xl border border-dashed border-[#d3c9ba] bg-card/45 px-4 py-8 text-center text-[13.5px] leading-relaxed text-muted-foreground">
              {isAdmin
                ? 'No announcements yet. Share the next plan with everyone at once.'
                : 'No announcements yet. Family admins will post trip updates here.'}
            </p>
          )}

          {announcements.length > 0 && (
            <ul className="mt-5 space-y-4">
              {announcements.map((announcement) => (
                <li key={announcement.id} className="rounded-2xl border border-border bg-card/70 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="break-words font-display text-[21px] font-semibold leading-tight tracking-[-0.01em] text-foreground">
                        {announcement.title}
                      </h3>
                      <p className="mt-1 break-words text-[11.5px] text-muted-foreground">
                        {announcement.author.fullName} · {formatRelativeTime(announcement.createdAt)}
                      </p>
                    </div>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(announcement)}
                        aria-label={`Delete announcement ${announcement.title}`}
                        title="Delete announcement"
                        className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[#f4e5e0] hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <p className="mt-3 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-[#343a35]">
                    {announcement.body}
                  </p>
                </li>
              ))}
            </ul>
          )}

          {announcementsQuery.hasNextPage && (
            <div className="mt-5 flex justify-center">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void announcementsQuery.fetchNextPage()}
                disabled={announcementsQuery.isFetchingNextPage}
              >
                {announcementsQuery.isFetchingNextPage ? <Spinner /> : null}
                Load older announcements
              </Button>
            </div>
          )}
        </section>
      </div>

      <Dialog open={announcementOpen} onOpenChange={(open) => !createAnnouncementMutation.isPending && setAnnouncementOpen(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New announcement</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitAnnouncement} noValidate className="space-y-4">
            <div>
              <label htmlFor="announcement-title" className="mb-1.5 block text-[13px] font-medium text-foreground/85">
                Title
              </label>
              <Input
                id="announcement-title"
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  if (formError) setFormError(null);
                }}
                maxLength={120}
                placeholder="Early start tomorrow"
                autoFocus
              />
            </div>
            <div>
              <label htmlFor="announcement-body" className="mb-1.5 block text-[13px] font-medium text-foreground/85">
                Message
              </label>
              <Textarea
                id="announcement-body"
                value={body}
                onChange={(event) => {
                  setBody(event.target.value);
                  if (formError) setFormError(null);
                }}
                maxLength={2000}
                rows={4}
                placeholder="We leave at 6:30 for the ferry. Bring a warm layer."
              />
            </div>
            {formError && (
              <p role="alert" className="text-[13px] text-destructive">
                {formError}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setAnnouncementOpen(false)}
                disabled={createAnnouncementMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={createAnnouncementMutation.isPending}>
                {createAnnouncementMutation.isPending && <Spinner />}
                {createAnnouncementMutation.isPending ? 'Sharing…' : 'Share announcement'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDelete !== null} onOpenChange={(open) => !open && !deleteAnnouncementMutation.isPending && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this announcement?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDelete ? `“${confirmDelete.title}” will be removed for everyone.` : 'This announcement will be removed.'}{' '}
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteAnnouncementMutation.isPending}>Keep announcement</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteAnnouncementMutation.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (confirmDelete) deleteAnnouncementMutation.mutate(confirmDelete.id);
              }}
            >
              {deleteAnnouncementMutation.isPending && <Spinner />}
              Delete announcement
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
