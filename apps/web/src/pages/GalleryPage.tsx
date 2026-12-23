import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { CircleAlert, FolderPlus, Images, Pencil, Trash2, X } from 'lucide-react';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { api, apiErrorMessage } from '@/lib/api';
import {
  canEditCaption,
  canManageAlbum,
  canWrite,
  endOfLocalDayIso,
  formatShortDate,
  isDateInput,
  pluralize,
  startOfLocalDayIso,
} from '@/lib/journal';
import { queryKeys } from '@/lib/query-client';
import { cn } from '@/lib/utils';
import type { GalleryAlbum, GalleryPhoto, GalleryPhotoPage, GalleryUploader } from '@/types/api';

const ALL_UPLOADERS = '__all__';

interface AlbumDraft {
  id: string | null;
  name: string;
  description: string;
}

export default function GalleryPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const writer = canWrite(user?.role);

  const [albumFilter, setAlbumFilter] = useState<string | null>(null);
  const [uploaderFilter, setUploaderFilter] = useState<string>(ALL_UPLOADERS);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const [lightbox, setLightbox] = useState<GalleryPhoto | null>(null);
  const [captionTarget, setCaptionTarget] = useState<GalleryPhoto | null>(null);
  const [captionDraft, setCaptionDraft] = useState('');
  const [captionError, setCaptionError] = useState<string | null>(null);
  const [albumPhotos, setAlbumPhotos] = useState<GalleryPhoto | null>(null);
  const [albumDraft, setAlbumDraft] = useState<AlbumDraft | null>(null);
  const [albumError, setAlbumError] = useState<string | null>(null);
  const [confirmAlbumDelete, setConfirmAlbumDelete] = useState<GalleryAlbum | null>(null);

  const validFrom = isDateInput(from) ? from : '';
  const validTo = isDateInput(to) ? to : '';
  const apiFilters = useMemo(
    () => ({
      uploaderId: uploaderFilter === ALL_UPLOADERS ? '' : uploaderFilter,
      albumId: albumFilter ?? '',
      from: startOfLocalDayIso(validFrom) ?? '',
      to: endOfLocalDayIso(validTo) ?? '',
    }),
    [uploaderFilter, albumFilter, validFrom, validTo],
  );
  const activeCount = [albumFilter, uploaderFilter !== ALL_UPLOADERS ? uploaderFilter : '', validFrom, validTo].filter(Boolean).length;

  const albumsQuery = useQuery({
    queryKey: queryKeys.galleryAlbums(),
    queryFn: () => api.get<{ albums: GalleryAlbum[] }>('/gallery/albums'),
  });
  const uploadersQuery = useQuery({
    queryKey: queryKeys.galleryUploaders(),
    queryFn: () => api.get<{ uploaders: GalleryUploader[] }>('/gallery/uploaders'),
  });
  const albums = albumsQuery.data?.albums ?? [];
  const uploaders = uploadersQuery.data?.uploaders ?? [];

  const photosQuery = useInfiniteQuery({
    queryKey: queryKeys.galleryPhotos(apiFilters),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ limit: '12' });
      if (apiFilters.uploaderId) query.set('uploaderId', apiFilters.uploaderId);
      if (apiFilters.albumId) query.set('albumId', apiFilters.albumId);
      if (apiFilters.from) query.set('from', apiFilters.from);
      if (apiFilters.to) query.set('to', apiFilters.to);
      if (pageParam) query.set('cursor', pageParam);
      return api.get<GalleryPhotoPage>(`/gallery/photos?${query.toString()}`);
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
  const photos = useMemo(() => photosQuery.data?.pages.flatMap((page) => page.items) ?? [], [photosQuery.data]);

  const activeAlbum = albumFilter ? (albums.find((album) => album.id === albumFilter) ?? null) : null;
  const canManageActiveAlbum = activeAlbum ? canManageAlbum(activeAlbum, user) : false;

  function invalidateGallery(): void {
    void queryClient.invalidateQueries({ queryKey: ['gallery'] });
  }

  const createAlbumMutation = useMutation({
    mutationFn: (payload: { name: string; description?: string }) =>
      api.post<GalleryAlbum>('/gallery/albums', payload),
    onSuccess: () => {
      setAlbumDraft(null);
      setAlbumError(null);
      invalidateGallery();
      toast.success('Album created.');
    },
    onError: (error) => setAlbumError(apiErrorMessage(error)),
  });

  const updateAlbumMutation = useMutation({
    mutationFn: (input: { id: string; name: string; description?: string }) =>
      api.patch<GalleryAlbum>(`/gallery/albums/${input.id}`, { name: input.name, description: input.description }),
    onSuccess: () => {
      setAlbumDraft(null);
      setAlbumError(null);
      invalidateGallery();
      toast.success('Album updated.');
    },
    onError: (error) => setAlbumError(apiErrorMessage(error)),
  });

  const deleteAlbumMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/gallery/albums/${id}`),
    onSuccess: (_data, id) => {
      setConfirmAlbumDelete(null);
      if (albumFilter === id) setAlbumFilter(null);
      invalidateGallery();
      toast.success('Album deleted. Its photos stay in the journal.');
    },
    onError: (error) => toast.error(apiErrorMessage(error)),
  });

  const captionMutation = useMutation({
    mutationFn: (input: { imageId: string; caption: string }) =>
      api.patch<{ id: string; caption: string | null }>(`/gallery/photos/${input.imageId}`, {
        caption: input.caption,
      }),
    onSuccess: (result, input) => {
      setCaptionTarget(null);
      setCaptionError(null);
      setLightbox((current) =>
        current && current.id === result.id ? { ...current, caption: result.caption } : current,
      );
      queryClient.setQueriesData<InfiniteData<GalleryPhotoPage>>(
        { queryKey: ['gallery', 'photos'] },
        (data) =>
          data
            ? {
                ...data,
                pages: data.pages.map((page) => ({
                  ...page,
                  items: page.items.map((photo) =>
                    photo.id === input.imageId ? { ...photo, caption: result.caption } : photo,
                  ),
                })),
              }
            : data,
      );
      void queryClient.invalidateQueries({ queryKey: ['gallery', 'photos'] });
      void queryClient.invalidateQueries({ queryKey: ['feed'] });
      toast.success(result.caption ? 'Caption saved.' : 'Caption cleared.');
    },
    onError: (error) => setCaptionError(apiErrorMessage(error)),
  });

  const albumPhotoMutation = useMutation({
    mutationFn: (input: { albumId: string; imageId: string; add: boolean }) =>
      input.add
        ? api.put<void>(`/gallery/albums/${input.albumId}/photos/${input.imageId}`)
        : api.delete<void>(`/gallery/albums/${input.albumId}/photos/${input.imageId}`),
    onSuccess: (_data, input) => {
      setAlbumPhotos((current) =>
        current
          ? {
              ...current,
              albumIds: input.add
                ? [...new Set([...current.albumIds, input.albumId])]
                : current.albumIds.filter((id) => id !== input.albumId),
            }
          : current,
      );
      queryClient.setQueriesData<InfiniteData<GalleryPhotoPage>>(
        { queryKey: ['gallery', 'photos'] },
        (data) =>
          data
            ? {
                ...data,
                pages: data.pages.map((page) => ({
                  ...page,
                  items: page.items.map((photo) =>
                    photo.id === input.imageId
                      ? {
                          ...photo,
                          albumIds: input.add
                            ? [...new Set([...photo.albumIds, input.albumId])]
                            : photo.albumIds.filter((id) => id !== input.albumId),
                        }
                      : photo,
                  ),
                })),
              }
            : data,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.galleryAlbums() });
    },
    onError: (error) => toast.error(apiErrorMessage(error)),
  });

  function submitAlbum(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!albumDraft) return;
    const name = albumDraft.name.trim();
    const description = albumDraft.description.trim();
    if (!name) {
      setAlbumError('Enter an album name.');
      return;
    }
    if (name.length > 80) {
      setAlbumError('Album name must be 1 to 80 characters.');
      return;
    }
    if (description.length > 300) {
      setAlbumError('Description can be at most 300 characters.');
      return;
    }
    setAlbumError(null);
    if (albumDraft.id) {
      updateAlbumMutation.mutate({ id: albumDraft.id, name, description });
    } else {
      createAlbumMutation.mutate({ name, ...(description ? { description } : {}) });
    }
  }

  function submitCaption(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!captionTarget) return;
    const caption = captionDraft.trim();
    if (caption.length > 300) {
      setCaptionError('Caption can be at most 300 characters.');
      return;
    }
    setCaptionError(null);
    captionMutation.mutate({ imageId: captionTarget.id, caption });
  }

  const manageableAlbums = albums.filter((album) => canManageAlbum(album, user));

  return (
    <div className="mx-auto w-full max-w-[1180px] px-5 pb-10 pt-7 sm:px-8 sm:pt-9 lg:px-10 lg:pt-12 xl:px-14">
      <header className="flex flex-wrap items-end justify-between gap-5">
        <div className="max-w-2xl">
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.19em] text-[#a7783f]">
            <Images className="size-3.5" aria-hidden="true" />
            Family gallery
          </p>
          <h1 className="mt-3 text-balance font-display text-[38px] font-medium leading-[1.02] tracking-[-0.026em] text-foreground sm:text-[46px]">
            Every photo worth keeping.
          </h1>
          <p className="mt-3.5 text-[15px] leading-relaxed text-muted-foreground">
            Photographs from the trip, gathered from every journal entry.
          </p>
        </div>
        {writer && (
          <Button onClick={() => { setAlbumError(null); setAlbumDraft({ id: null, name: '', description: '' }); }}>
            <FolderPlus aria-hidden="true" />
            New album
          </Button>
        )}
      </header>

      <section aria-label="Albums" className="mt-8">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setAlbumFilter(null)}
            aria-pressed={albumFilter === null}
            className={cn(
              'inline-flex h-9 items-center gap-2 rounded-full border px-4 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
              albumFilter === null
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card/60 text-foreground/80 hover:bg-muted/70',
            )}
          >
            All photos
          </button>
          {albums.map((album) => (
            <button
              key={album.id}
              type="button"
              onClick={() => setAlbumFilter(album.id)}
              aria-pressed={albumFilter === album.id}
              className={cn(
                'inline-flex h-9 items-center gap-2 rounded-full border px-4 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                albumFilter === album.id
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card/60 text-foreground/80 hover:bg-muted/70',
              )}
            >
              {album.name}
              <span className={cn('text-[11px] tabular-nums', albumFilter === album.id ? 'text-primary-foreground/70' : 'text-muted-foreground')}>
                {album.photoCount}
              </span>
            </button>
          ))}
        </div>

        {activeAlbum && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/60 px-4 py-3">
            <div className="min-w-0">
              <p className="font-display text-[20px] font-semibold leading-tight text-foreground">{activeAlbum.name}</p>
              {activeAlbum.description && (
                <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{activeAlbum.description}</p>
              )}
              <p className="mt-1 text-[11.5px] text-muted-foreground/80">
                Created by {activeAlbum.createdBy.fullName} · {pluralize(activeAlbum.photoCount, 'photo')}
              </p>
            </div>
            {canManageActiveAlbum && (
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setAlbumError(null);
                    setAlbumDraft({
                      id: activeAlbum.id,
                      name: activeAlbum.name,
                      description: activeAlbum.description ?? '',
                    });
                  }}
                >
                  <Pencil aria-hidden="true" />
                  Edit album
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmAlbumDelete(activeAlbum)}
                  className="text-destructive hover:border-[#e5cbc3] hover:bg-[#fbf3f0]"
                >
                  <Trash2 aria-hidden="true" />
                  Delete album
                </Button>
              </div>
            )}
          </div>
        )}
      </section>

      <section aria-label="Filter photos" className="mt-6 grid gap-3 rounded-2xl border border-border bg-card/55 p-4 sm:grid-cols-[220px_1fr_1fr_auto] sm:items-end">
        <div>
          <label htmlFor="gallery-uploader" className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.13em] text-muted-foreground/85">
            Photographer
          </label>
          <Select value={uploaderFilter} onValueChange={setUploaderFilter}>
            <SelectTrigger id="gallery-uploader" aria-label="Photographer">
              <SelectValue placeholder="Everyone" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_UPLOADERS}>Everyone</SelectItem>
              {uploaders.map((uploader) => (
                <SelectItem key={uploader.id} value={uploader.id}>
                  {uploader.fullName} ({uploader.photoCount})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <label htmlFor="gallery-from" className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.13em] text-muted-foreground/85">
            From
          </label>
          <Input
            id="gallery-from"
            type="date"
            value={from}
            max={to || undefined}
            onChange={(event) => setFrom(event.target.value)}
          />
        </div>
        <div>
          <label htmlFor="gallery-to" className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.13em] text-muted-foreground/85">
            To
          </label>
          <Input
            id="gallery-to"
            type="date"
            value={to}
            min={from || undefined}
            onChange={(event) => setTo(event.target.value)}
          />
        </div>
        <Button
          variant="ghost"
          onClick={() => {
            setAlbumFilter(null);
            setUploaderFilter(ALL_UPLOADERS);
            setFrom('');
            setTo('');
          }}
          disabled={activeCount === 0}
        >
          <X aria-hidden="true" />
          Clear
        </Button>
      </section>

      <div className="mt-7">
        {photosQuery.isPending && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-label="Loading photos">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((item) => (
              <Skeleton key={item} className="aspect-square rounded-xl" />
            ))}
          </div>
        )}

        {photosQuery.isError && photos.length === 0 && (
          <div role="alert" className="flex flex-col items-start gap-2 rounded-xl border border-[#e5cbc3] bg-[#fbf3f0] px-4 py-4 text-[13px] text-[#863426]">
            <span className="flex items-start gap-2">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {apiErrorMessage(photosQuery.error)}
            </span>
            <Button variant="outline" size="sm" onClick={() => void photosQuery.refetch()}>
              Try again
            </Button>
          </div>
        )}

        {!photosQuery.isPending && !photosQuery.isError && photos.length === 0 && (
          <div className="rounded-2xl border border-dashed border-[#d3c9ba] bg-card/45 px-6 py-14 text-center">
            <span className="mx-auto inline-flex size-12 items-center justify-center rounded-full bg-secondary text-primary">
              <Images className="size-5" aria-hidden="true" />
            </span>
            <h2 className="mt-4 font-display text-[26px] font-semibold leading-tight text-foreground">No photos here yet.</h2>
            <p className="mx-auto mt-2 max-w-sm text-[14px] leading-relaxed text-muted-foreground">
              {activeCount > 0
                ? 'No photos match these filters. Try another album, photographer or date range.'
                : 'Photos added to journal entries will appear in the gallery automatically.'}
            </p>
            {activeCount > 0 && (
              <Button
                variant="outline"
                className="mt-5"
                onClick={() => {
                  setAlbumFilter(null);
                  setUploaderFilter(ALL_UPLOADERS);
                  setFrom('');
                  setTo('');
                }}
              >
                Clear filters
              </Button>
            )}
          </div>
        )}

        {photos.length > 0 && (
          <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
            {photos.map((photo) => {
              const canEdit = writer && canEditCaption(photo, undefined, user);
              return (
                <li key={photo.id} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => setLightbox(photo)}
                    aria-label={`Open photo${photo.caption ? `: ${photo.caption}` : ''} by ${photo.uploader.fullName}`}
                    className="group relative block aspect-square w-full overflow-hidden rounded-xl border border-black/[0.05] bg-[#e9e2d6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  >
                    <img
                      src={photo.url}
                      alt={photo.caption ?? `Photo by ${photo.uploader.fullName}`}
                      loading="lazy"
                      decoding="async"
                      className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                    />
                  </button>
                  <div className="mt-2 min-w-0">
                    {photo.caption && (
                      <p className="truncate text-[13px] font-medium text-foreground" title={photo.caption}>
                        {photo.caption}
                      </p>
                    )}
                    <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">
                      {photo.uploader.fullName} · {formatShortDate(photo.createdAt)}
                    </p>
                    <Link
                      to="/journal"
                      className="mt-0.5 block truncate text-[11.5px] text-[#a7783f] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                      title={photo.post.title}
                    >
                      {photo.post.title}
                    </Link>
                    {(canEdit || writer) && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setCaptionTarget(photo);
                              setCaptionDraft(photo.caption ?? '');
                              setCaptionError(null);
                            }}
                            aria-label={`Edit caption for photo by ${photo.uploader.fullName}`}
                            className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[11.5px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                          >
                            <Pencil className="size-3" aria-hidden="true" />
                            Caption
                          </button>
                        )}
                        {writer && manageableAlbums.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setAlbumPhotos(photo)}
                            aria-label={`Choose albums for photo by ${photo.uploader.fullName}`}
                            className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[11.5px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                          >
                            <FolderPlus className="size-3" aria-hidden="true" />
                            Albums
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {photosQuery.hasNextPage && (
          <div className="mt-8 flex justify-center">
            <Button
              variant="outline"
              onClick={() => void photosQuery.fetchNextPage()}
              disabled={photosQuery.isFetchingNextPage}
            >
              {photosQuery.isFetchingNextPage ? (
                <>
                  <Spinner />
                  Loading photos…
                </>
              ) : (
                'Load more photos'
              )}
            </Button>
          </div>
        )}
      </div>

      {/* Lightbox */}
      <Dialog open={lightbox !== null} onOpenChange={(open) => !open && setLightbox(null)}>
        <DialogContent className="max-w-3xl p-4 sm:p-5" showCloseButton>
          {lightbox && (
            <div>
              <DialogHeader>
                <DialogTitle className="sr-only">
                  Photo by {lightbox.uploader.fullName}
                </DialogTitle>
              </DialogHeader>
              <img
                src={lightbox.url}
                alt={lightbox.caption ?? `Photo by ${lightbox.uploader.fullName}`}
                className="max-h-[65dvh] w-full rounded-xl bg-[#e9e2d6] object-contain"
              />
              <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  {lightbox.caption && <p className="text-[15px] font-medium text-foreground">{lightbox.caption}</p>}
                  <p className="mt-1 text-[12.5px] text-muted-foreground">
                    {lightbox.uploader.fullName} ({lightbox.uploader.relationship}) · {formatShortDate(lightbox.createdAt)} ·{' '}
                    {lightbox.post.title}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  {writer && canEditCaption(lightbox, undefined, user) && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setCaptionTarget(lightbox);
                        setCaptionDraft(lightbox.caption ?? '');
                        setCaptionError(null);
                      }}
                    >
                      <Pencil aria-hidden="true" />
                      Edit caption
                    </Button>
                  )}
                  {writer && manageableAlbums.length > 0 && (
                    <Button variant="outline" size="sm" onClick={() => setAlbumPhotos(lightbox)}>
                      <FolderPlus aria-hidden="true" />
                      Albums
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Caption dialog */}
      <Dialog open={captionTarget !== null} onOpenChange={(open) => !open && !captionMutation.isPending && setCaptionTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit caption</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitCaption} noValidate className="space-y-4">
            <div>
              <label htmlFor="photo-caption" className="mb-1.5 block text-[13px] font-medium text-foreground/85">
                Caption
              </label>
              <Textarea
                id="photo-caption"
                value={captionDraft}
                onChange={(event) => {
                  setCaptionDraft(event.target.value);
                  if (captionError) setCaptionError(null);
                }}
                rows={3}
                maxLength={300}
                placeholder="Morning swim before breakfast."
                autoFocus
              />
              <p className="mt-1 text-right text-[11.5px] tabular-nums text-muted-foreground/75">{captionDraft.length} / 300</p>
            </div>
            {captionError && (
              <p role="alert" className="text-[13px] text-destructive">
                {captionError}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setCaptionTarget(null)}
                disabled={captionMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={captionMutation.isPending}>
                {captionMutation.isPending && <Spinner />}
                Save caption
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Album membership dialog */}
      <Dialog open={albumPhotos !== null} onOpenChange={(open) => !open && setAlbumPhotos(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add to albums</DialogTitle>
          </DialogHeader>
          {albumPhotos && (
            <div className="space-y-3">
              <img
                src={albumPhotos.url}
                alt={albumPhotos.caption ?? `Photo by ${albumPhotos.uploader.fullName}`}
                className="h-36 w-full rounded-xl bg-[#e9e2d6] object-cover"
              />
              <p className="text-[13px] text-muted-foreground">Choose the albums that should include this photo.</p>
              <ul className="space-y-1.5">
                {manageableAlbums.map((album) => {
                  const checked = albumPhotos.albumIds.includes(album.id);
                  return (
                    <li key={album.id}>
                      <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-[14px] transition-colors hover:bg-muted/50">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(event) =>
                            albumPhotoMutation.mutate({ albumId: album.id, imageId: albumPhotos.id, add: event.target.checked })
                          }
                          className="size-4 accent-[#173629]"
                        />
                        <span className="min-w-0 flex-1 truncate font-medium text-foreground">{album.name}</span>
                        <span className="text-[11.5px] text-muted-foreground">{pluralize(album.photoCount, 'photo')}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAlbumPhotos(null)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Album create/rename dialog */}
      <Dialog open={albumDraft !== null} onOpenChange={(open) => !open && !createAlbumMutation.isPending && !updateAlbumMutation.isPending && setAlbumDraft(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{albumDraft?.id ? 'Edit album' : 'New album'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitAlbum} noValidate className="space-y-4">
            <div>
              <label htmlFor="album-name" className="mb-1.5 block text-[13px] font-medium text-foreground/85">
                Album name
              </label>
              <Input
                id="album-name"
                value={albumDraft?.name ?? ''}
                onChange={(event) => {
                  if (albumDraft) setAlbumDraft({ ...albumDraft, name: event.target.value });
                  if (albumError) setAlbumError(null);
                }}
                maxLength={80}
                placeholder="Beach days"
                autoFocus
              />
            </div>
            <div>
              <label htmlFor="album-description" className="mb-1.5 block text-[13px] font-medium text-foreground/85">
                Description <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <Textarea
                id="album-description"
                value={albumDraft?.description ?? ''}
                onChange={(event) => {
                  if (albumDraft) setAlbumDraft({ ...albumDraft, description: event.target.value });
                  if (albumError) setAlbumError(null);
                }}
                rows={2}
                maxLength={300}
                placeholder="Salt, sand and the blue umbrella."
              />
            </div>
            {albumError && (
              <p role="alert" className="text-[13px] text-destructive">
                {albumError}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setAlbumDraft(null)}
                disabled={createAlbumMutation.isPending || updateAlbumMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={createAlbumMutation.isPending || updateAlbumMutation.isPending}>
                {(createAlbumMutation.isPending || updateAlbumMutation.isPending) && <Spinner />}
                {albumDraft?.id ? 'Save album' : 'Create album'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmAlbumDelete !== null} onOpenChange={(open) => !open && !deleteAlbumMutation.isPending && setConfirmAlbumDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this album?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAlbumDelete ? `“${confirmAlbumDelete.name}” will be removed.` : 'This cannot be undone.'} Its photos
              stay in the journal and in the gallery.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteAlbumMutation.isPending}>Keep album</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteAlbumMutation.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (confirmAlbumDelete) deleteAlbumMutation.mutate(confirmAlbumDelete.id);
              }}
            >
              {deleteAlbumMutation.isPending && <Spinner />}
              Delete album
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
