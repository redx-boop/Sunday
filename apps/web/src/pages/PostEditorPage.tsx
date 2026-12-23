import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Check, CircleAlert, Plus, Send, X } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { api, apiErrorMessage } from '@/lib/api';
import {
  ACCEPTED_IMAGE_TYPES,
  compressImage,
  MAX_IMAGES_PER_POST,
  MAX_SOURCE_IMAGE_BYTES,
} from '@/lib/images';
import { canManagePost, CATEGORY_META, CATEGORY_ORDER } from '@/lib/journal';
import { queryKeys } from '@/lib/query-client';
import { uploadImageWithProgress, type UploadHandle } from '@/lib/upload';
import { cn } from '@/lib/utils';
import type { Category, Post } from '@/types/api';

const postSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, 'Give your entry a title (at least 2 characters).')
    .max(120, 'Keep the title to 120 characters or fewer.'),
  category: z.enum(['travel', 'food', 'activities', 'funny', 'places', 'memories'], {
    message: 'Choose a subject for this entry.',
  }),
  content: z
    .string()
    .trim()
    .min(1, 'Write a few lines before publishing.')
    .max(5000, 'Keep the story to 5,000 characters or fewer.'),
});

type PostFormValues = z.infer<typeof postSchema>;
type EditorImageStatus = 'existing' | 'uploading' | 'done' | 'error';

interface EditorImage {
  key: string;
  id?: string;
  previewUrl: string;
  status: EditorImageStatus;
  progress: number;
  file?: File;
  error?: string;
}

function newKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function EditorLoading() {
  return (
    <div className="mx-auto w-full max-w-[1080px] px-5 pb-10 pt-7 sm:px-8 lg:px-10 lg:pt-10" aria-label="Loading entry">
      <Skeleton className="h-4 w-28" />
      <div className="mt-7 border-b border-border pb-7">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="mt-4 h-11 w-3/4 max-w-lg rounded-lg" />
        <Skeleton className="mt-4 h-4 w-1/2" />
      </div>
      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-7">
          <div className="space-y-2.5">
            <Skeleton className="h-4 w-12" />
            <Skeleton className="h-12 w-full rounded-lg" />
          </div>
          <div className="space-y-2.5">
            <Skeleton className="h-4 w-16" />
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((item) => (
                <Skeleton key={item} className="h-12 rounded-xl" />
              ))}
            </div>
          </div>
          <div className="space-y-2.5">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-[260px] w-full rounded-lg" />
          </div>
        </div>
        <div className="space-y-5">
          <Skeleton className="h-56 w-full rounded-2xl" />
          <Skeleton className="h-44 w-full rounded-2xl" />
        </div>
      </div>
    </div>
  );
}

export default function PostEditorPage() {
  const { postId } = useParams<{ postId: string }>();
  const isEdit = Boolean(postId);
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [images, setImages] = useState<EditorImage[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const handlesRef = useRef(new Map<string, UploadHandle>());
  const cancelledRef = useRef(new Set<string>());
  const imagesRef = useRef<EditorImage[]>([]);
  const mountedRef = useRef(true);
  const savedRef = useRef(false);
  const initializedPostRef = useRef<string | null>(null);
  imagesRef.current = images;

  const postQuery = useQuery({
    queryKey: queryKeys.post(postId ?? ''),
    queryFn: () => api.get<Post>(`/posts/${postId}`),
    enabled: isEdit && Boolean(postId),
    retry: false,
  });
  const post = postQuery.data;

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<PostFormValues>({
    resolver: zodResolver(postSchema),
    defaultValues: { title: '', category: 'travel', content: '' },
  });

  const categoryValue = watch('category');
  const titleValue = watch('title');
  const contentValue = watch('content');

  useEffect(() => {
    if (!isEdit || !post) return;
    if (initializedPostRef.current === post.id) return;
    initializedPostRef.current = post.id;
    reset({ title: post.title, category: post.category, content: post.content });
    setImages(
      post.images.map((image) => ({
        key: `existing-${image.id}`,
        id: image.id,
        previewUrl: image.url,
        status: 'existing' as const,
        progress: 100,
      })),
    );
  }, [isEdit, post, reset]);

  // On leaving without saving, abort uploads and remove pending server files. After a successful save,
  // the files are attached to the entry, so only local preview URLs are released.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const image of imagesRef.current) {
        if (image.previewUrl.startsWith('blob:')) URL.revokeObjectURL(image.previewUrl);
        if (savedRef.current) continue;
        if (image.status === 'uploading') {
          cancelledRef.current.add(image.key);
          handlesRef.current.get(image.key)?.abort();
        }
        if (image.status === 'done' && image.id) {
          void api.delete(`/uploads/images/${image.id}`).catch(() => undefined);
        }
      }
      handlesRef.current.clear();
    };
  }, []);

  function startUpload(key: string, file: File) {
    void (async () => {
      try {
        const compressed = await compressImage(file);
        if (cancelledRef.current.has(key) || !mountedRef.current) return;

        const handle = uploadImageWithProgress(compressed, (percent) => {
          if (cancelledRef.current.has(key) || !mountedRef.current) return;
          setImages((previous) =>
            previous.map((image) => (image.key === key ? { ...image, progress: percent } : image)),
          );
        });
        handlesRef.current.set(key, handle);

        try {
          const uploaded = await handle.promise;
          handlesRef.current.delete(key);
          if (cancelledRef.current.has(key) || !mountedRef.current) {
            if (uploaded?.id) void api.delete(`/uploads/images/${uploaded.id}`).catch(() => undefined);
            return;
          }
          setImages((previous) =>
            previous.map((image) =>
              image.key === key
                ? { ...image, id: uploaded.id, status: 'done', progress: 100, error: undefined }
                : image,
            ),
          );
        } catch (error) {
          handlesRef.current.delete(key);
          if (cancelledRef.current.has(key) || (error instanceof DOMException && error.name === 'AbortError')) return;
          if (!mountedRef.current) return;
          setImages((previous) =>
            previous.map((image) =>
              image.key === key ? { ...image, status: 'error', error: apiErrorMessage(error) } : image,
            ),
          );
        }
      } catch (error) {
        if (cancelledRef.current.has(key) || !mountedRef.current) return;
        setImages((previous) =>
          previous.map((image) =>
            image.key === key ? { ...image, status: 'error', error: apiErrorMessage(error) } : image,
          ),
        );
      }
    })();
  }

  function handleFileInput(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;

    const slots = MAX_IMAGES_PER_POST - images.length;
    if (slots <= 0) {
      toast.error(`An entry can have up to ${MAX_IMAGES_PER_POST} photos.`);
      return;
    }
    const accepted = files.slice(0, slots);
    if (files.length > slots) {
      toast.error(`An entry can have up to ${MAX_IMAGES_PER_POST} photos. Only the first ${slots} ${slots === 1 ? 'was' : 'were'} added.`);
    }

    for (const file of accepted) {
      if (!ACCEPTED_IMAGE_TYPES.includes(file.type as (typeof ACCEPTED_IMAGE_TYPES)[number])) {
        toast.error(`${file.name}: choose a JPEG, PNG, or WebP photo.`);
        continue;
      }
      if (file.size > MAX_SOURCE_IMAGE_BYTES) {
        toast.error(`${file.name} is larger than 8 MB. Choose a smaller photo.`);
        continue;
      }
      if (file.size === 0) {
        toast.error(`${file.name} is empty. Choose another photo.`);
        continue;
      }
      const key = newKey();
      const previewUrl = URL.createObjectURL(file);
      const entry: EditorImage = { key, previewUrl, status: 'uploading', progress: 0, file };
      setImages((previous) => [...previous, entry]);
      startUpload(key, file);
    }
  }

  function handleRemoveImage(key: string) {
    const entry = images.find((image) => image.key === key);
    if (!entry) return;
    cancelledRef.current.add(key);
    handlesRef.current.get(key)?.abort();
    handlesRef.current.delete(key);
    setImages((previous) => previous.filter((image) => image.key !== key));
    if (entry.status === 'done' && entry.id) {
      void api.delete(`/uploads/images/${entry.id}`).catch(() => undefined);
    }
    if (entry.previewUrl.startsWith('blob:')) URL.revokeObjectURL(entry.previewUrl);
  }

  function handleRetryImage(key: string) {
    const entry = images.find((image) => image.key === key);
    if (!entry?.file) return;
    setImages((previous) =>
      previous.map((image) =>
        image.key === key ? { ...image, status: 'uploading', progress: 0, error: undefined } : image,
      ),
    );
    startUpload(key, entry.file);
  }

  const uploadingCount = images.filter((image) => image.status === 'uploading').length;
  const errorCount = images.filter((image) => image.status === 'error').length;
  const photoHint =
    errorCount > 0
      ? 'Remove or retry the failed photo before publishing.'
      : uploadingCount > 0
        ? 'Wait for photos to finish uploading before publishing.'
        : null;

  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(null);
    if (uploadingCount > 0 || errorCount > 0) {
      setSubmitError(photoHint ?? 'Please wait for photos to finish uploading.');
      return;
    }

    const imageIds = images
      .filter((image) => (image.status === 'existing' || image.status === 'done') && Boolean(image.id))
      .map((image) => image.id!);

    try {
      if (isEdit && post) {
        const updated = await api.patch<Post>(`/posts/${post.id}`, { ...values, imageIds });
        savedRef.current = true;
        queryClient.setQueryData(queryKeys.post(post.id), updated);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['feed'] }),
          queryClient.invalidateQueries({ queryKey: ['stats'] }),
          queryClient.invalidateQueries({ queryKey: ['filters'] }),
        ]);
        toast.success('Changes saved.');
        navigate('/journal');
      } else {
        await api.post<Post>('/posts', { ...values, imageIds });
        savedRef.current = true;
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['feed'] }),
          queryClient.invalidateQueries({ queryKey: ['stats'] }),
          queryClient.invalidateQueries({ queryKey: ['filters'] }),
        ]);
        toast.success('Entry published to the journal.');
        navigate('/journal');
      }
    } catch (error) {
      const message = apiErrorMessage(error);
      setSubmitError(message);
      toast.error(message);
    }
  });

  if (isEdit && postQuery.isPending) return <EditorLoading />;

  if (isEdit && postQuery.isError) {
    return (
      <div className="mx-auto w-full max-w-xl px-5 pb-16 pt-10 sm:px-8 lg:pt-16">
        <Link to="/journal" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to journal
        </Link>
        <div role="alert" className="mt-6 rounded-2xl border border-[#e5cbc3] bg-card px-6 py-10 text-center">
          <span className="mx-auto inline-flex size-11 items-center justify-center rounded-full bg-[#f4e2dc] text-destructive">
            <CircleAlert className="size-5" aria-hidden="true" />
          </span>
          <h1 className="mt-4 font-display text-[28px] font-semibold text-foreground">We could not open this entry.</h1>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">{apiErrorMessage(postQuery.error)}</p>
          <Button asChild variant="outline" className="mt-6">
            <Link to="/journal">Return to the journal</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (isEdit && post && !canManagePost(post, user)) {
    return (
      <div className="mx-auto w-full max-w-xl px-5 pb-16 pt-10 sm:px-8 lg:pt-16">
        <Link to="/journal" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to journal
        </Link>
        <div className="mt-6 rounded-2xl border border-border bg-card px-6 py-10 text-center">
          <span className="mx-auto inline-flex size-12 items-center justify-center rounded-full bg-secondary text-primary">
            <Check className="size-5" aria-hidden="true" />
          </span>
          <h1 className="mt-4 font-display text-[28px] font-semibold leading-tight text-foreground">This entry belongs to someone else.</h1>
          <p className="mx-auto mt-2.5 max-w-sm text-[15px] leading-relaxed text-muted-foreground">
            Only {post.author.fullName} or a family admin can edit it. You can still read it in the journal.
          </p>
          <Button asChild className="mt-6">
            <Link to="/journal">Back to the journal</Link>
          </Button>
        </div>
      </div>
    );
  }

  const heading = isEdit ? 'Refine your entry.' : 'What do you want to remember?';
  const saveLabel = isSubmitting ? (isEdit ? 'Saving…' : 'Publishing…') : isEdit ? 'Save changes' : 'Publish entry';

  return (
    <div className="mx-auto w-full max-w-[1080px] px-5 pb-10 pt-7 sm:px-8 sm:pt-9 lg:px-10 lg:pt-10 xl:px-14">
      <Link
        to="/journal"
        className="inline-flex items-center gap-1.5 rounded-md text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to journal
      </Link>

      <header className="mt-6 border-b border-border pb-7">
        <p className="text-[11px] font-semibold uppercase tracking-[0.19em] text-[#a7783f]">{isEdit ? 'Edit entry' : 'New entry'}</p>
        <h1 className="mt-3 text-balance font-display text-[36px] font-medium leading-[1.04] tracking-[-0.025em] text-foreground sm:text-[44px]">
          {heading}
        </h1>
        <p className="mt-3.5 max-w-xl text-[15px] leading-relaxed text-muted-foreground">
          {isEdit
            ? 'Change the words or photographs. Your family will see the update as soon as you save.'
            : 'Write it the way you would tell it at dinner. A few honest lines and a favourite photo go a long way.'}
        </p>
      </header>

      <form onSubmit={onSubmit} noValidate className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px] xl:gap-14">
        <div className="min-w-0 space-y-7">
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-3">
              <Label htmlFor="post-title">Title</Label>
              <span className="text-xs tabular-nums text-muted-foreground/75">{titleValue.length} / 120</span>
            </div>
            <Input
              id="post-title"
              placeholder="Give this moment a name"
              maxLength={120}
              autoComplete="off"
              className="h-12 text-[17px]"
              aria-invalid={errors.title ? true : undefined}
              aria-describedby={errors.title ? 'post-title-error' : undefined}
              {...register('title')}
            />
            {errors.title && (
              <p id="post-title-error" className="text-[13px] text-destructive">
                {errors.title.message}
              </p>
            )}
          </div>

          <fieldset aria-describedby={errors.category ? 'post-category-error' : undefined}>
            <legend className="mb-2 text-[13px] font-medium leading-none text-foreground/85">Subject</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {CATEGORY_ORDER.map((category) => {
                const meta = CATEGORY_META[category];
                const Icon = meta.icon;
                const selected = categoryValue === category;
                return (
                  <button
                    key={category}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setValue('category', category as Category, { shouldValidate: true, shouldDirty: true })}
                    className={cn(
                      'flex min-h-[48px] items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-[13px] font-medium transition-[background-color,border-color,color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                      selected
                        ? 'border-primary/35 bg-secondary text-primary shadow-[inset_0_0_0_1px_rgba(29,70,55,0.12)]'
                        : 'border-border bg-card/60 text-foreground/80 hover:border-[#c8c0b2] hover:bg-card',
                    )}
                  >
                    <Icon className={cn('size-4 shrink-0', selected ? 'text-primary' : 'text-muted-foreground')} aria-hidden="true" />
                    {meta.label}
                  </button>
                );
              })}
            </div>
            {errors.category && (
              <p id="post-category-error" className="mt-2 text-[13px] text-destructive">
                {errors.category.message}
              </p>
            )}
          </fieldset>

          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-3">
              <Label htmlFor="post-content">Story</Label>
              <span className="text-xs tabular-nums text-muted-foreground/75">{contentValue.length} / 5000</span>
            </div>
            <Textarea
              id="post-content"
              placeholder="We woke up early and found the fishing boats coming in…"
              maxLength={5000}
              rows={11}
              className="min-h-[260px] resize-y px-4 py-3.5 text-[16px] leading-[1.7]"
              aria-invalid={errors.content ? true : undefined}
              aria-describedby={errors.content ? 'post-content-error' : undefined}
              {...register('content')}
            />
            {errors.content && (
              <p id="post-content-error" className="text-[13px] text-destructive">
                {errors.content.message}
              </p>
            )}
          </div>
        </div>

        <aside className="space-y-5">
          <section aria-labelledby="photos-heading" className="rounded-2xl border border-border bg-card/55 p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 id="photos-heading" className="font-display text-[22px] font-semibold leading-none tracking-[-0.012em] text-foreground">
                Photographs
              </h2>
              <span className="text-xs tabular-nums text-muted-foreground">
                {images.length} / {MAX_IMAGES_PER_POST}
              </span>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
              JPEG, PNG, or WebP, up to 8 MB each. We resize them before upload.
            </p>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="sr-only"
              aria-label="Choose photos"
              tabIndex={-1}
              onChange={handleFileInput}
              disabled={images.length >= MAX_IMAGES_PER_POST}
            />

            <div className="mt-4 grid grid-cols-3 gap-2.5">
              {images.map((image, index) => (
                <div key={image.key} className="relative aspect-square overflow-hidden rounded-xl border border-black/[0.06] bg-muted">
                  <img src={image.previewUrl} alt="" className="h-full w-full object-cover" />
                  {image.status === 'uploading' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[#10271e]/60 text-[#f7f3eb] backdrop-blur-[1px]">
                      <Spinner className="size-4" />
                      <span className="text-[11px] font-medium tabular-nums">{image.progress}%</span>
                      <div className="absolute inset-x-2 bottom-2 h-1 overflow-hidden rounded-full bg-white/25">
                        <div className="h-full rounded-full bg-[#f0c98f] transition-[width] duration-150" style={{ width: `${image.progress}%` }} />
                      </div>
                    </div>
                  )}
                  {image.status === 'error' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[#341710]/85 p-2 text-center text-[10.5px] leading-snug text-white">
                      <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
                      <span className="line-clamp-3">{image.error ?? 'Upload failed'}</span>
                      <button
                        type="button"
                        onClick={() => handleRetryImage(image.key)}
                        className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                  {image.status === 'existing' && (
                    <span className="absolute left-1.5 top-1.5 rounded-full bg-[#10271e]/70 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">
                      Saved
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRemoveImage(image.key)}
                    aria-label={`Remove photo ${index + 1}`}
                    className="absolute right-1.5 top-1.5 z-20 inline-flex size-7 items-center justify-center rounded-full bg-[#10271e]/75 text-white backdrop-blur-sm transition-colors hover:bg-[#10271e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}

              {images.length < MAX_IMAGES_PER_POST && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex aspect-square flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#cfc6b7] bg-background/40 px-2 text-center text-[11.5px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-secondary/50 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  <Plus className="size-5" aria-hidden="true" />
                  Add photo
                </button>
              )}
            </div>

            {photoHint && (
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground" role="status">
                {photoHint}
              </p>
            )}
          </section>

          <section aria-labelledby="publish-heading" className="rounded-2xl border border-border bg-card p-5">
            <h2 id="publish-heading" className="font-display text-[22px] font-semibold leading-none tracking-[-0.012em] text-foreground">
              {isEdit ? 'Ready to save?' : 'Ready to share?'}
            </h2>
            <p className="mt-2.5 text-[13px] leading-relaxed text-muted-foreground">
              {isEdit
                ? 'Your changes appear in the journal as soon as you save.'
                : 'Published entries appear at the top of the journal for the whole family.'}
            </p>

            {submitError && (
              <div role="alert" className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#e7c4bb] bg-[#fbf0ed] px-3 py-2.5 text-[13px] leading-relaxed text-[#863426]">
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <p>{submitError}</p>
              </div>
            )}

            <div className="mt-5 grid gap-2">
              <Button
                type="submit"
                size="lg"
                className="w-full font-semibold"
                disabled={isSubmitting || uploadingCount > 0 || errorCount > 0}
              >
                {isSubmitting ? <Spinner /> : isEdit ? <Check aria-hidden="true" /> : <Send aria-hidden="true" />}
                {saveLabel}
              </Button>
              <Button type="button" variant="ghost" onClick={() => navigate('/journal')} disabled={isSubmitting}>
                Cancel
              </Button>
            </div>
          </section>
        </aside>
      </form>
    </div>
  );
}
