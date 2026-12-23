import { useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { PostImage } from '@/types/api';

interface PostImageGalleryProps {
  images: PostImage[];
  title: string;
}

export function PostImageGallery({ images, title }: PostImageGalleryProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  if (images.length === 0) return null;

  const count = images.length;
  const current = openIndex !== null ? images[openIndex] : null;
  const showPrevious = () => setOpenIndex((index) => (index === null ? null : (index - 1 + count) % count));
  const showNext = () => setOpenIndex((index) => (index === null ? null : (index + 1) % count));

  function tileClass(index: number): string {
    if (count === 1) return 'aspect-[16/10] w-full sm:aspect-[16/9]';
    if (count === 2) return 'aspect-[4/3]';
    if (count === 3) return index === 0 ? 'row-span-2 h-full' : 'aspect-[4/3]';
    if (count === 4) return 'aspect-[4/3]';
    return 'aspect-square';
  }

  return (
    <>
      <div
        className={cn(
          'gap-2',
          count === 1 && 'block',
          count === 2 && 'grid grid-cols-2',
          count === 3 && 'grid h-[300px] grid-cols-2 grid-rows-2 sm:h-[360px]',
          count === 4 && 'grid grid-cols-2',
          count >= 5 && 'grid grid-cols-3',
        )}
      >
        {images.map((image, index) => (
          <button
            key={image.id}
            type="button"
            onClick={() => setOpenIndex(index)}
            aria-label={`Open photo ${index + 1} of ${count}: ${title}`}
            className={cn(
              'group relative block w-full overflow-hidden rounded-xl border border-black/[0.05] bg-[#e9e2d6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
              tileClass(index),
            )}
          >
            <img
              src={image.url}
              alt={count === 1 ? title : `${title} — photo ${index + 1}`}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.018]"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-black/0 transition-colors duration-200 group-hover:bg-black/[0.04]"
            />
          </button>
        ))}
      </div>

      <DialogPrimitive.Root open={openIndex !== null} onOpenChange={(open) => !open && setOpenIndex(null)}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#07140e]/95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') showPrevious();
              if (event.key === 'ArrowRight') showNext();
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 focus:outline-none sm:p-12"
          >
            <DialogPrimitive.Title className="sr-only">
              {title} — photo {(openIndex ?? 0) + 1} of {count}
            </DialogPrimitive.Title>

            {current && (
              <figure className="flex max-h-full max-w-full flex-col items-center">
                <img
                  src={current.url}
                  alt={`${title} — photo ${(openIndex ?? 0) + 1}`}
                  className="max-h-[80dvh] max-w-[92vw] rounded-lg object-contain shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)]"
                />
                <figcaption className="mt-4 text-center text-[13px] tracking-wide text-[#f7f3eb]/65">
                  {title} <span className="mx-1.5 text-[#f7f3eb]/30">·</span> {(openIndex ?? 0) + 1} / {count}
                </figcaption>
              </figure>
            )}

            <DialogPrimitive.Close className="absolute right-4 top-4 inline-flex size-10 items-center justify-center rounded-full bg-white/10 text-[#f7f3eb] transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60">
              <X className="size-5" aria-hidden="true" />
              <span className="sr-only">Close photo</span>
            </DialogPrimitive.Close>

            {count > 1 && (
              <>
                <button
                  type="button"
                  onClick={showPrevious}
                  aria-label="Previous photo"
                  className="absolute left-3 top-1/2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-[#f7f3eb] transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 sm:left-6"
                >
                  <ChevronLeft className="size-5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={showNext}
                  aria-label="Next photo"
                  className="absolute right-3 top-1/2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-[#f7f3eb] transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 sm:right-6"
                >
                  <ChevronRight className="size-5" aria-hidden="true" />
                </button>
              </>
            )}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  );
}
