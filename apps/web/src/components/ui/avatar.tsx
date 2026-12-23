import { avatarTone, getInitials } from '@/lib/journal';
import { cn } from '@/lib/utils';

const SIZES = {
  sm: 'size-8 text-[11px]',
  md: 'size-10 text-xs',
  lg: 'size-12 text-sm',
  xl: 'size-20 text-2xl sm:size-24 sm:text-[28px]',
} as const;

interface AvatarProps {
  name: string;
  seed?: string;
  size?: keyof typeof SIZES;
  /** Signed URL of the member's profile photograph. Falls back to initials. */
  src?: string | null;
  className?: string;
}

export function Avatar({ name, seed, size = 'md', src, className }: AvatarProps) {
  const tone = avatarTone(seed ?? name);
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-semibold tracking-[0.02em] ring-1 ring-black/[0.04]',
        SIZES[size],
        className,
      )}
      style={src ? undefined : { backgroundColor: tone.background, color: tone.color }}
    >
      {src ? <img src={src} alt="" className="size-full object-cover" /> : getInitials(name)}
    </span>
  );
}
