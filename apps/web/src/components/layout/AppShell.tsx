import { Suspense, useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { BarChart3, Bell, BookOpen, CalendarDays, ChevronRight, Compass, Ellipsis, Images, LogOut, PenLine, UserRound, Users, X } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { BrandMark, Logo } from '@/components/brand/Logo';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/api';
import { canWrite, ROLE_META } from '@/lib/journal';
import { queryKeys } from '@/lib/query-client';
import { cn } from '@/lib/utils';

interface NavItem {
  to: string;
  label: string;
  shortLabel: string;
  icon: typeof BookOpen;
  badge?: number;
  end?: boolean;
  mobile: 'bar' | 'more';
}

function useNavigationItems(): NavItem[] {
  const { user, status } = useAuth();
  const unreadQuery = useQuery({
    queryKey: queryKeys.notificationsUnread(),
    queryFn: () => api.get<{ unreadCount: number }>('/notifications/unread-count'),
    enabled: status === 'authenticated' && Boolean(user),
    retry: false,
    refetchOnWindowFocus: true,
    // Stop the timer after a failed call (for example while the API restarts)
    // so it does not repeat the same error every minute. Focus, reconnect or
    // page navigation fetches it again.
    refetchInterval: (query) => (query.state.status === 'error' ? false : 60_000),
  });
  const unread = unreadQuery.data?.unreadCount ?? 0;
  const items: NavItem[] = [
    { to: '/journal', label: 'Journal', shortLabel: 'Journal', icon: BookOpen, mobile: 'bar' },
    { to: '/gallery', label: 'Gallery', shortLabel: 'Gallery', icon: Images, mobile: 'bar' },
    { to: '/notifications', label: 'Notifications', shortLabel: 'Updates', icon: Bell, badge: unread, mobile: 'bar' },
    { to: '/explore', label: 'Explore', shortLabel: 'Explore', icon: Compass, mobile: 'bar' },
    { to: '/polls', label: 'Family polls', shortLabel: 'Polls', icon: BarChart3, mobile: 'more' },
    { to: '/timeline', label: 'Trip timeline', shortLabel: 'Timeline', icon: CalendarDays, mobile: 'more' },
  ];
  if (user?.role === 'ADMIN') {
    items.push({ to: '/family', label: 'Family members', shortLabel: 'Family', icon: Users, mobile: 'more' });
  }
  items.push({ to: '/account', label: 'My account', shortLabel: 'Account', icon: UserRound, end: true, mobile: 'more' });
  return items;
}

function isItemActive(pathname: string, item: NavItem): boolean {
  if (item.end) return pathname === item.to;
  if (item.to === '/journal') return pathname === '/journal' || pathname.startsWith('/journal/');
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

function PageLoader() {
  return (
    <div role="status" className="flex min-h-[55vh] items-center justify-center gap-2.5 text-sm text-muted-foreground">
      <Spinner className="size-4" />
      Turning the page…
    </div>
  );
}

function Sidebar({ onSignOut, signingOut }: { onSignOut: () => void; signingOut: boolean }) {
  const { user } = useAuth();
  const location = useLocation();
  const items = useNavigationItems();
  if (!user) return null;

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-[272px] flex-col overflow-hidden bg-[#173629] text-[#f7f3eb] lg:flex">
      <svg
        aria-hidden="true"
        viewBox="0 0 220 220"
        className="pointer-events-none absolute -left-16 bottom-36 size-64 opacity-[0.055]"
        fill="none"
        stroke="#f7f3eb"
        strokeWidth="1.2"
      >
        <circle cx="110" cy="110" r="108" />
        <circle cx="110" cy="110" r="82" />
        <circle cx="110" cy="110" r="56" />
        <circle cx="110" cy="110" r="30" />
      </svg>

      <div className="relative px-7 pb-7 pt-8">
        <Link
          to="/journal"
          className="inline-flex rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e2b476]/70 focus-visible:ring-offset-4 focus-visible:ring-offset-[#173629]"
        >
          <Logo onDark />
        </Link>
        <p className="mt-5 max-w-[190px] text-[13px] leading-relaxed text-[#f7f3eb]/65">
          Notes, snapshots, and small moments from the road.
        </p>
      </div>

      <nav aria-label="Main navigation" className="relative flex-1 px-4">
        <p className="px-3 pb-2 text-[10px] font-medium uppercase tracking-[0.19em] text-[#f7f3eb]/35">Your journal</p>
        <ul className="space-y-1">
          {items.map((item) => {
            const active = isItemActive(location.pathname, item);
            const Icon = item.icon;
            return (
              <li key={item.to}>
                <Link
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'group relative flex h-11 items-center gap-3 rounded-lg px-3 text-[14px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e2b476]/60',
                    active ? 'bg-white/[0.09] text-[#fbf7ee]' : 'text-[#f7f3eb]/65 hover:bg-white/[0.055] hover:text-[#f7f3eb]',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute left-0 h-5 w-[3px] rounded-r-full bg-[#e2b476] transition-opacity duration-150',
                      active ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                  <Icon aria-hidden="true" className={cn('size-[18px] transition-colors', active ? 'text-[#e9c58d]' : 'text-[#f7f3eb]/45 group-hover:text-[#f7f3eb]/75')} />
                  <span className="flex-1 truncate">{item.label}</span>
                  {item.badge ? (
                    <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-[#c0614f] px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-white">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>

        {canWrite(user.role) && (
          <div className="mt-7 px-2">
            <Button asChild variant="cream" className="h-11 w-full justify-center text-[14px] font-semibold shadow-[0_10px_24px_-14px_rgba(0,0,0,0.6)]">
              <Link to="/journal/new">
                <PenLine aria-hidden="true" />
                New entry
              </Link>
            </Button>
          </div>
        )}
      </nav>

      <div className="relative px-5 pb-5">
        <div className="mb-4 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.17em] text-[#e2b476]">Just for family</p>
          <p className="mt-1.5 text-xs leading-relaxed text-[#f7f3eb]/55">Invitation only. Nothing here is public.</p>
        </div>
        <div className="flex items-center gap-2 border-t border-white/10 pt-4">
          <Link
            to="/account"
            className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-1 py-1 transition-colors hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e2b476]/60"
          >
            <Avatar name={user.fullName} seed={user.id} size="md" src={user.avatarUrl} />
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-medium text-[#fbf7ee]">{user.fullName}</span>
              <span className="mt-0.5 block truncate text-[11px] text-[#f7f3eb]/45">{ROLE_META[user.role].label}</span>
            </span>
          </Link>
          <Button
            variant="ghost-light"
            size="icon-sm"
            onClick={onSignOut}
            disabled={signingOut}
            aria-label="Sign out"
            title="Sign out"
          >
            {signingOut ? <Spinner /> : <LogOut aria-hidden="true" />}
          </Button>
        </div>
      </div>
    </aside>
  );
}

function MobileHeader() {
  const { user } = useAuth();
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border/70 bg-background/90 px-4 backdrop-blur-md lg:hidden">
      <Link
        to="/journal"
        className="inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <BrandMark className="size-8" />
        <span className="font-display text-[19px] font-semibold tracking-[-0.01em] text-foreground">Sunday Trip Journal</span>
      </Link>
      {user && (
        <Link
          to="/account"
          aria-label="My account"
          className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <Avatar name={user.fullName} seed={user.id} size="sm" src={user.avatarUrl} />
        </Link>
      )}
    </header>
  );
}

function mobileTabClass(active: boolean): string {
  return cn(
    'relative flex min-h-[58px] min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40',
    active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
  );
}

function MobileNav() {
  const location = useLocation();
  const items = useNavigationItems();
  const barItems = items.filter((item) => item.mobile === 'bar');
  const moreItems = items.filter((item) => item.mobile === 'more');
  const moreActive = moreItems.some((item) => isItemActive(location.pathname, item));
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    setMoreOpen(false);
  }, [location.pathname]);

  return (
    <>
      <nav
        aria-label="Primary mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-card/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-12px_35px_-25px_rgba(16,39,30,0.35)] backdrop-blur-md lg:hidden"
      >
        <div className="flex items-stretch">
          {barItems.map((item) => {
            const active = isItemActive(location.pathname, item);
            const Icon = item.icon;
            return (
              <Link key={item.to} to={item.to} aria-current={active ? 'page' : undefined} className={mobileTabClass(active)}>
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute top-0 h-[2.5px] w-8 rounded-b-full bg-primary transition-opacity',
                    active ? 'opacity-100' : 'opacity-0',
                  )}
                />
                <span className="relative">
                  <Icon aria-hidden="true" className={cn('size-[21px]', active && 'stroke-[2.2]')} />
                  {item.badge ? (
                    <span className="absolute -right-2.5 -top-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-[#c0614f] px-1 text-[9.5px] font-semibold tabular-nums leading-4 text-white">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  ) : null}
                </span>
                {item.shortLabel}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            aria-label={moreActive ? 'More (current page is in this menu)' : 'More'}
            className={mobileTabClass(moreActive)}
          >
            <span
              aria-hidden="true"
              className={cn(
                'absolute top-0 h-[2.5px] w-8 rounded-b-full bg-primary transition-opacity',
                moreActive ? 'opacity-100' : 'opacity-0',
              )}
            />
            <Ellipsis aria-hidden="true" className={cn('size-[21px]', moreActive && 'stroke-[2.2]')} />
            More
          </button>
        </div>
      </nav>

      <DialogPrimitive.Root open={moreOpen} onOpenChange={setMoreOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#0f231b]/45 backdrop-blur-[2px] duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 lg:hidden" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-x-0 bottom-0 z-50 max-h-[85dvh] overflow-y-auto rounded-t-3xl border-t border-border bg-card px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3 shadow-[0_-24px_60px_-30px_rgba(16,39,30,0.45)] duration-200 data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom lg:hidden"
          >
            <div aria-hidden="true" className="mx-auto mb-4 h-1 w-10 rounded-full bg-foreground/15" />
            <div className="flex items-center justify-between gap-3">
              <DialogPrimitive.Title className="font-display text-[24px] font-semibold leading-tight tracking-[-0.015em] text-foreground">
                More
              </DialogPrimitive.Title>
              <DialogPrimitive.Close className="inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40">
                <X className="size-4" aria-hidden="true" />
                <span className="sr-only">Close menu</span>
              </DialogPrimitive.Close>
            </div>
            <ul className="mt-4 space-y-1">
              {moreItems.map((item) => {
                const active = isItemActive(location.pathname, item);
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <DialogPrimitive.Close asChild>
                      <Link
                        to={item.to}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'flex items-center gap-3 rounded-xl px-2.5 py-2.5 text-[15px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                          active ? 'bg-secondary text-foreground' : 'text-foreground/85 hover:bg-secondary/60',
                        )}
                      >
                        <span
                          className={cn(
                            'inline-flex size-10 shrink-0 items-center justify-center rounded-xl',
                            active ? 'bg-primary text-primary-foreground' : 'bg-secondary/70 text-primary',
                          )}
                        >
                          <Icon aria-hidden="true" className="size-[19px]" />
                        </span>
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                      </Link>
                    </DialogPrimitive.Close>
                  </li>
                );
              })}
            </ul>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  );
}

export function AppShell() {
  const { logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="min-h-dvh bg-background">
      <a
        href="#main-content"
        className="sr-only z-[100] rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>
      <Sidebar onSignOut={handleSignOut} signingOut={signingOut} />
      <div className="min-h-dvh lg:pl-[272px]">
        <MobileHeader />
        <main id="main-content" className="min-h-[calc(100dvh-3.5rem)] pb-24 lg:min-h-dvh lg:pb-0">
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <MobileNav />
    </div>
  );
}
