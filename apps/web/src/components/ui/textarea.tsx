import * as React from 'react';
import { cn } from '@/lib/utils';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<'textarea'>>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        'flex min-h-[96px] w-full rounded-lg border border-input bg-card px-3.5 py-3 text-[15px] leading-relaxed text-foreground shadow-[0_1px_1px_rgba(35,42,38,0.03)] transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground/65 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-55 aria-invalid:border-destructive aria-invalid:ring-destructive/15',
        className,
      )}
      {...props}
    />
  ),
);
Textarea.displayName = 'Textarea';
