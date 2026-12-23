import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { CircleAlert, Eye, EyeOff, Lock, UserRound } from 'lucide-react';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthProvider';
import { Logo } from '@/components/brand/Logo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { apiErrorMessage, assetUrl } from '@/lib/api';

const loginSchema = z.object({
  username: z
    .string()
    .trim()
    .min(1, 'Enter your username.')
    .max(30, 'Usernames are at most 30 characters.')
    .regex(/^[a-zA-Z0-9._-]+$/, 'Usernames use letters, numbers, dots, dashes, or underscores.'),
  pin: z.string().regex(/^\d{4,12}$/, 'Enter your 4 to 12 digit PIN.'),
});

type LoginValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [showPin, setShowPin] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { username: '', pin: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      await login(values.username, values.pin);
      const from = (location.state as { from?: string } | null)?.from;
      const target = from && from.startsWith('/') && !from.startsWith('//') ? from : '/journal';
      navigate(target, { replace: true });
    } catch (error) {
      setServerError(apiErrorMessage(error));
    }
  });

  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[minmax(0,0.94fr)_minmax(0,1.06fr)]">
      <aside className="relative hidden overflow-hidden bg-[#173629] lg:block">
        <img
          src={assetUrl('images/login-hero.webp')}
          alt="A quiet Mediterranean coastal village above the sea at golden hour"
          className="absolute inset-0 h-full w-full object-cover"
          fetchPriority="high"
          decoding="async"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0c1f17]/92 via-[#10271e]/42 to-[#0d2119]/62" />

        <div className="relative flex h-full flex-col justify-between p-10 text-[#f7f3eb] xl:p-14">
          <Link
            to="/login"
            aria-label="Sunday Trip Journal"
            className="w-fit rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e9c58d]/70 focus-visible:ring-offset-4 focus-visible:ring-offset-transparent"
          >
            <Logo onDark />
          </Link>

          <div className="max-w-[430px]">
            <p className="text-[10px] font-semibold uppercase tracking-[0.25em] text-[#e9c58d]">A private family journal</p>
            <p className="mt-4 font-display text-[42px] font-medium leading-[1.04] tracking-[-0.022em] xl:text-[52px]">
              Some days are worth keeping.
            </p>
            <p className="mt-5 max-w-[360px] text-[15px] leading-relaxed text-[#f7f3eb]/70">
              A quiet place for the stories, snapshots, and small moments that make a trip ours.
            </p>
          </div>

          <p className="text-xs tracking-wide text-[#f7f3eb]/45">Invitation only · Made for family</p>
        </div>
      </aside>

      <main className="flex min-h-dvh flex-col px-5 py-6 sm:px-10 lg:px-12 xl:px-20">
        <div className="lg:hidden">
          <Logo compact />
        </div>

        <div className="mx-auto flex w-full max-w-[416px] flex-1 flex-col justify-center py-10 lg:py-14">
          <p className="text-[11px] font-semibold uppercase tracking-[0.21em] text-[#a7783f]">Welcome back</p>
          <h1 className="mt-3 font-display text-[40px] font-medium leading-[1.02] tracking-[-0.024em] text-foreground sm:text-[46px]">
            The journal is open.
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-muted-foreground">
            Sign in with the username and PIN your family admin gave you.
          </p>

          <form onSubmit={onSubmit} noValidate className="mt-8 space-y-5">
            {serverError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[#e7c4bb] bg-[#fbf0ed] px-3.5 py-3 text-sm leading-relaxed text-[#863426]"
              >
                <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <p>{serverError}</p>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="username">Username</Label>
              <div className="relative">
                <UserRound
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 size-[17px] -translate-y-1/2 text-muted-foreground/70"
                />
                <Input
                  id="username"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoFocus
                  placeholder="Your username"
                  className="h-12 pl-10 text-base"
                  aria-invalid={errors.username ? true : undefined}
                  aria-describedby={errors.username ? 'username-error' : undefined}
                  {...register('username')}
                />
              </div>
              {errors.username && (
                <p id="username-error" className="text-[13px] text-destructive">
                  {errors.username.message}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="pin">PIN</Label>
              <div className="relative">
                <Lock
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 size-[16px] -translate-y-1/2 text-muted-foreground/70"
                />
                <Input
                  id="pin"
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  autoComplete="current-password"
                  maxLength={12}
                  placeholder="4 to 12 digits"
                  className="h-12 pl-10 pr-12 text-base tracking-[0.08em] placeholder:tracking-normal"
                  aria-invalid={errors.pin ? true : undefined}
                  aria-describedby={errors.pin ? 'pin-error' : undefined}
                  {...register('pin')}
                />
                <button
                  type="button"
                  onClick={() => setShowPin((value) => !value)}
                  aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                  aria-pressed={showPin}
                  className="absolute right-1.5 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  {showPin ? <EyeOff aria-hidden="true" className="size-[17px]" /> : <Eye aria-hidden="true" className="size-[17px]" />}
                </button>
              </div>
              {errors.pin && (
                <p id="pin-error" className="text-[13px] text-destructive">
                  {errors.pin.message}
                </p>
              )}
            </div>

            <Button type="submit" size="lg" className="mt-1 h-12 w-full text-[15px] font-semibold" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Spinner className="size-4" />
                  Opening the journal…
                </>
              ) : (
                'Sign in'
              )}
            </Button>
          </form>

          <p className="mt-8 border-t border-border pt-5 text-[13px] leading-relaxed text-muted-foreground">
            Invitation only. Ask your family admin if you need access.
          </p>
        </div>

        <p className="hidden text-center text-xs text-muted-foreground/70 lg:block">Sunday Trip Journal · Private family edition</p>
      </main>
    </div>
  );
}
