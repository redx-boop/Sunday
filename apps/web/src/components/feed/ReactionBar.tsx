import { useReactionAction } from '@/hooks/useReaction';
import { REACTION_META } from '@/lib/journal';
import { cn } from '@/lib/utils';
import type { ReactionState } from '@/types/api';

interface ReactionBarProps {
  postId: string;
  reactions: ReactionState;
}

export function ReactionBar({ postId, reactions }: ReactionBarProps) {
  const { react, isPending } = useReactionAction(postId);

  return (
    <div role="group" aria-label="Reactions" className="flex flex-wrap items-center gap-1.5">
      {REACTION_META.map((meta) => {
        const count = reactions.summary.find((item) => item.emoji === meta.emoji)?.count ?? 0;
        const mine = reactions.mine === meta.emoji;
        return (
          <button
            key={meta.emoji}
            type="button"
            onClick={() => react(meta.emoji)}
            disabled={isPending}
            aria-label={meta.ariaLabel}
            aria-pressed={mine}
            title={mine ? `${meta.label} · tap to remove` : meta.label}
            className={cn(
              'inline-flex h-9 min-w-[42px] items-center justify-center gap-1 rounded-full border px-2.5 text-[15px] leading-none transition-[background-color,border-color,color,transform,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-1 focus-visible:ring-offset-background active:scale-95 disabled:cursor-default',
              mine
                ? 'border-primary bg-primary text-primary-foreground shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)]'
                : 'border-border/85 bg-card/55 text-foreground hover:border-[#c8c0b2] hover:bg-card',
            )}
          >
            <span aria-hidden="true" className="text-[16px] leading-none">
              {meta.emoji}
            </span>
            {count > 0 && (
              <span
                aria-hidden="true"
                className={cn(
                  'text-[12px] font-semibold tabular-nums',
                  mine ? 'text-primary-foreground/90' : 'text-muted-foreground',
                )}
              >
                {count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
