import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { BrandMark } from '@/components/brand/Logo';
import { Button } from '@/components/ui/button';

export default function NotFoundPage() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 py-16 text-center">
      <BrandMark className="size-12" />
      <p className="mt-8 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#a7783f]">Page not found</p>
      <h1 className="mt-3 max-w-lg text-balance font-display text-[38px] font-medium leading-[1.05] tracking-[-0.025em] text-foreground sm:text-[46px]">
        This page is not in the journal.
      </h1>
      <p className="mt-4 max-w-md text-[15px] leading-relaxed text-muted-foreground">
        The address may be mistyped, or the page may have moved. The stories are waiting back on the journal page.
      </p>
      <Button asChild size="lg" className="mt-7">
        <Link to="/journal">
          <ArrowLeft aria-hidden="true" />
          Back to the journal
        </Link>
      </Button>
    </div>
  );
}
