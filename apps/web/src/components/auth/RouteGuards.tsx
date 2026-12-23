import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/auth/AuthProvider';
import { BrandMark } from '@/components/brand/Logo';
import { AppShell } from '@/components/layout/AppShell';
import { Spinner } from '@/components/ui/spinner';
import type { Role } from '@/types/api';

export function BrandSplash({ label = 'Opening the journal…' }: { label?: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-background px-6 text-center">
      <BrandMark className="size-14 shadow-[0_12px_30px_-12px_rgba(16,39,30,0.45)]" />
      <div>
        <p className="font-display text-2xl font-semibold tracking-[-0.01em] text-foreground">Sunday Trip Journal</p>
        <p className="mt-1.5 flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Spinner className="size-3.5" />
          {label}
        </p>
      </div>
    </div>
  );
}

/** The login screen is only for signed-out visitors. */
export function PublicOnlyRoute({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  if (status === 'loading') return <BrandSplash />;
  if (status === 'authenticated') return <Navigate to="/journal" replace />;
  return <>{children}</>;
}

/** Every journal page sits behind this guard. The API checks the token again on every request. */
export function ProtectedRoute() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <BrandSplash />;
  if (status === 'unauthenticated') {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  return <AppShell />;
}

/** Hides a route from roles that cannot use it. The backend still enforces every permission. */
export function RoleRoute({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user } = useAuth();
  if (!user || !roles.includes(user.role)) return <Navigate to="/journal" replace />;
  return <>{children}</>;
}
