import type { ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { Toaster } from 'sonner';
import { AuthProvider } from '@/auth/AuthProvider';
import { queryClient } from '@/lib/query-client';
import { routeObjects } from '@/routes';

export const router = createBrowserRouter(routeObjects);

/** Providers shared by the real app and the frontend test harness. */
export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        {children}
        <Toaster
          position="top-center"
          offset={16}
          mobileOffset={16}
          richColors
          toastOptions={{
            classNames: {
              toast: 'font-sans',
            },
          }}
        />
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default function App() {
  return (
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>
  );
}
