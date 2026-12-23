import { cn } from '@/lib/utils';

interface BrandMarkProps {
  /** "forest" puts the mark on a deep green tile; "cream" reverses it for dark surfaces. */
  tone?: 'forest' | 'cream';
  className?: string;
}

export function BrandMark({ tone = 'forest', className }: BrandMarkProps) {
  const tile = tone === 'forest' ? '#1d4637' : '#f7f3eb';
  const main = tone === 'forest' ? '#f7f3eb' : '#1d4637';
  return (
    <svg viewBox="0 0 44 44" role="img" aria-label="Sunday Trip Journal sun and horizon mark" className={cn('shrink-0', className)}>
      <rect width="44" height="44" rx="12" fill={tile} />
      <circle cx="22" cy="18.5" r="6.6" fill="#e2b476" />
      <path d="M8.5 29.5c4.5-3.7 9-3.7 13.5 0s9 3.7 13.5 0" fill="none" stroke={main} strokeWidth="2.8" strokeLinecap="round" />
      <path d="M13 35.2c3-2.2 6-2.2 9 0s6 2.2 9 0" fill="none" stroke="#9fb29b" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
}

interface LogoProps {
  onDark?: boolean;
  compact?: boolean;
  className?: string;
}

export function Logo({ onDark = false, compact = false, className }: LogoProps) {
  return (
    <span className={cn('inline-flex items-center gap-3', className)} aria-label="Sunday Trip Journal">
      <BrandMark tone={onDark ? 'cream' : 'forest'} className={compact ? 'size-8' : 'size-11'} />
      <span className="flex flex-col">
        <span
          className={cn(
            'font-display font-semibold leading-none tracking-[-0.012em]',
            compact ? 'text-[20px]' : 'text-[26px]',
            onDark ? 'text-[#f7f3eb]' : 'text-foreground',
          )}
        >
          Sunday
        </span>
        <span
          className={cn(
            'mt-1.5 font-medium uppercase',
            compact ? 'text-[8px] tracking-[0.22em]' : 'text-[9.5px] tracking-[0.26em]',
            onDark ? 'text-[#f1e8d8]/80' : 'text-muted-foreground',
          )}
        >
          Trip Journal
        </span>
      </span>
    </span>
  );
}
