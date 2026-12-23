import { lazy, Suspense } from 'react';
import { Navigate, type RouteObject } from 'react-router-dom';
import { ProtectedRoute, PublicOnlyRoute, RoleRoute } from '@/components/auth/RouteGuards';
import { BrandSplash } from '@/components/auth/RouteGuards';

const LoginPage = lazy(() => import('@/pages/LoginPage'));
const JournalPage = lazy(() => import('@/pages/JournalPage'));
const ExplorePage = lazy(() => import('@/pages/ExplorePage'));
const PostEditorPage = lazy(() => import('@/pages/PostEditorPage'));
const FamilyPage = lazy(() => import('@/pages/FamilyPage'));
const GalleryPage = lazy(() => import('@/pages/GalleryPage'));
const PollsPage = lazy(() => import('@/pages/PollsPage'));
const TimelinePage = lazy(() => import('@/pages/TimelinePage'));
const NotificationsPage = lazy(() => import('@/pages/NotificationsPage'));
const AccountPage = lazy(() => import('@/pages/AccountPage'));
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage'));

const WRITER_ROLES = ['ADMIN', 'TRAVELER'] as const;
const ADMIN_ROLES = ['ADMIN'] as const;

/**
 * Shared route table. The app uses a browser router; tests use a memory router
 * with the same routes so navigation and guards are exercised end to end.
 */
export const routeObjects: RouteObject[] = [
  {
    path: '/login',
    element: (
      <PublicOnlyRoute>
        <Suspense fallback={<BrandSplash />}>
          <LoginPage />
        </Suspense>
      </PublicOnlyRoute>
    ),
  },
  {
    path: '/',
    element: <ProtectedRoute />,
    children: [
      { index: true, element: <Navigate to="/journal" replace /> },
      { path: 'journal', element: <JournalPage /> },
      {
        path: 'journal/new',
        element: (
          <RoleRoute roles={[...WRITER_ROLES]}>
            <PostEditorPage />
          </RoleRoute>
        ),
      },
      {
        path: 'journal/:postId/edit',
        element: (
          <RoleRoute roles={[...WRITER_ROLES]}>
            <PostEditorPage />
          </RoleRoute>
        ),
      },
      { path: 'explore', element: <ExplorePage /> },
      { path: 'gallery', element: <GalleryPage /> },
      { path: 'polls', element: <PollsPage /> },
      { path: 'timeline', element: <TimelinePage /> },
      { path: 'notifications', element: <NotificationsPage /> },
      {
        path: 'family',
        element: (
          <RoleRoute roles={[...ADMIN_ROLES]}>
            <FamilyPage />
          </RoleRoute>
        ),
      },
      { path: 'account', element: <AccountPage /> },
    ],
  },
  {
    path: '*',
    element: (
      <Suspense fallback={<BrandSplash />}>
        <NotFoundPage />
      </Suspense>
    ),
  },
];
