import { http, HttpResponse } from 'msw';
import { REACTION_META } from '@/lib/journal';
import type {
  Account,
  Category,
  FeedPage,
  Post,
  ReactionEmoji,
  ReactionState,
  Role,
  StatsResponse,
  User,
} from '@/types/api';

export interface MockUser extends User {
  pin: string;
  isActive?: boolean;
}

export interface RecordedRequest {
  method: string;
  path: string;
  body?: unknown;
}

export interface MockBackendOptions {
  sessionUser?: User | null;
  users?: MockUser[];
  posts?: Post[];
  accounts?: Account[];
}

export function makeUser(role: Role, overrides: Partial<User> = {}): User {
  const base: Record<Role, { id: string; fullName: string; username: string; relationship: string }> = {
    ADMIN: { id: 'user-admin', fullName: 'Sunday Admin', username: 'admin', relationship: 'Trip organizer' },
    TRAVELER: { id: 'user-maya', fullName: 'Maya Sunday', username: 'maya', relationship: 'Daughter' },
    FAMILY_VIEWER: { id: 'user-ruth', fullName: 'Grandma Ruth', username: 'grandma', relationship: 'Grandmother' },
  };
  return {
    ...base[role],
    role,
    createdAt: '2026-11-01T10:00:00.000Z',
    avatarUrl: null,
    ...overrides,
  };
}

export function makeAccount(user: User, overrides: Partial<Account> = {}): Account {
  return {
    id: user.id,
    fullName: user.fullName,
    username: user.username,
    relationship: user.relationship,
    role: user.role,
    isActive: true,
    createdAt: user.createdAt,
    updatedAt: user.createdAt,
    lastLoginAt: null,
    activeSessions: 0,
    avatarUrl: user.avatarUrl ?? null,
    ...overrides,
  };
}

export function emptyReactions(): ReactionState {
  return { summary: REACTION_META.map((meta) => ({ emoji: meta.emoji, count: 0 })), mine: null };
}

export function makePost(overrides: Partial<Post> = {}): Post {
  const author = overrides.author ?? {
    id: 'user-maya',
    fullName: 'Maya Sunday',
    relationship: 'Daughter',
    role: 'TRAVELER' as const,
    avatarUrl: null,
  };
  return {
    id: 'post-1',
    title: 'Harbour morning',
    content: 'We woke up early and watched the fishing boats come in.',
    category: 'travel',
    createdAt: '2026-12-20T08:30:00.000Z',
    updatedAt: '2026-12-20T08:30:00.000Z',
    images: [],
    reactions: emptyReactions(),
    commentCount: 0,
    ...overrides,
    author,
  };
}

function publicUser(user: MockUser): User {
  return {
    id: user.id,
    fullName: user.fullName,
    username: user.username,
    relationship: user.relationship,
    role: user.role,
    createdAt: user.createdAt,
    avatarUrl: user.avatarUrl ?? null,
  };
}

export function createMockBackend(options: MockBackendOptions = {}) {
  let idCounter = 100;
  const state = {
    sessionUser: options.sessionUser ?? null,
    users: [...(options.users ?? [])],
    posts: [...(options.posts ?? [])],
    accounts: [...(options.accounts ?? [])],
    uploads: new Map<string, { id: string; url: string; caption: string | null }>(),
    requests: [] as RecordedRequest[],
  };

  function record(method: string, path: string, body?: unknown): void {
    state.requests.push({ method, path, body });
  }

  function currentUser(): User | null {
    return state.sessionUser;
  }

  function replacePost(updated: Post): void {
    state.posts = state.posts.map((post) => (post.id === updated.id ? updated : post));
  }

  function reactionState(post: Post, next: ReactionEmoji | null): ReactionState {
    const previous = post.reactions.mine;
    const summary = post.reactions.summary.map((item) => {
      let count = item.count;
      if (item.emoji === previous) count -= 1;
      if (item.emoji === next) count += 1;
      return { ...item, count: Math.max(0, count) };
    });
    return { summary, mine: next };
  }

  function feedFor(url: URL): FeedPage {
    const category = url.searchParams.get('category');
    const authorId = url.searchParams.get('authorId');
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    const limit = Number(url.searchParams.get('limit') ?? '8');
    const cursor = url.searchParams.get('cursor');
    const offset = cursor?.startsWith('offset:') ? Number(cursor.slice('offset:'.length)) : 0;

    const filtered = [...state.posts]
      .filter((post) => !category || post.category === category)
      .filter((post) => !authorId || post.author.id === authorId)
      .filter((post) => !from || new Date(post.createdAt).getTime() >= new Date(from).getTime())
      .filter((post) => !to || new Date(post.createdAt).getTime() <= new Date(to).getTime())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || b.id.localeCompare(a.id));

    const items = filtered.slice(offset, offset + limit);
    const nextOffset = offset + items.length;
    return { items, nextCursor: nextOffset < filtered.length ? `offset:${nextOffset}` : null };
  }

  function authorFilters() {
    const map = new Map<string, { id: string; fullName: string; relationship: string; postCount: number; avatarUrl: string | null }>();
    for (const post of state.posts) {
      const current = map.get(post.author.id);
      if (current) current.postCount += 1;
      else {
        map.set(post.author.id, {
          id: post.author.id,
          fullName: post.author.fullName,
          relationship: post.author.relationship,
          postCount: 1,
          avatarUrl: post.author.avatarUrl ?? null,
        });
      }
    }
    return [...map.values()].sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  const handlers = [
    http.post('*/api/auth/login', async ({ request }) => {
      const body = (await request.json()) as { username: string; pin: string };
      record('POST', '/api/auth/login', { username: body.username });
      const user = state.users.find((item) => item.username === body.username.toLowerCase());
      if (!user || user.pin !== body.pin) {
        return HttpResponse.json({ message: 'That username and PIN do not match. Check them and try again.' }, { status: 401 });
      }
      if (user.isActive === false) {
        return HttpResponse.json({ message: 'This account is disabled. Ask a family admin to turn it back on.' }, { status: 403 });
      }
      state.sessionUser = publicUser(user);
      return HttpResponse.json({ accessToken: `access-${user.id}`, user: state.sessionUser });
    }),

    http.post('*/api/auth/refresh', () => {
      if (!state.sessionUser) {
        return HttpResponse.json({ message: 'Your session has expired. Please sign in again.' }, { status: 401 });
      }
      return HttpResponse.json({ accessToken: `access-${state.sessionUser.id}`, user: state.sessionUser });
    }),

    http.post('*/api/auth/logout', () => {
      state.sessionUser = null;
      return HttpResponse.json({ success: true });
    }),

    http.get('*/api/auth/me', () => {
      if (!state.sessionUser) return HttpResponse.json({ message: 'Please sign in.' }, { status: 401 });
      return HttpResponse.json({ user: state.sessionUser });
    }),

    http.get('*/api/account', () => {
      const user = currentUser();
      if (!user) return HttpResponse.json({ message: 'Please sign in to continue.' }, { status: 401 });
      if (user.role !== 'ADMIN') return HttpResponse.json({ message: 'You do not have permission to do that.' }, { status: 403 });
      const account = state.accounts.find((item) => item.id === user.id) ?? makeAccount(user);
      return HttpResponse.json(account);
    }),

    http.patch('*/api/account', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      record('PATCH', '/api/account', body);
      const user = currentUser();
      if (!user) return HttpResponse.json({ message: 'Please sign in to continue.' }, { status: 401 });
      if (user.role !== 'ADMIN') return HttpResponse.json({ message: 'You do not have permission to do that.' }, { status: 403 });
      const forbidden = ['role', 'isActive', 'is_active', 'id', 'userId', 'avatarId'].filter((key) => key in body);
      if (forbidden.length > 0) {
        return HttpResponse.json({ message: `Property ${forbidden[0]} should not exist.` }, { status: 400 });
      }
      const fullName = typeof body.fullName === 'string' ? body.fullName.trim().replace(/\s+/g, ' ') : user.fullName;
      const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : user.username;
      const relationship = typeof body.relationship === 'string' ? body.relationship.trim() : user.relationship;
      if (!/^[a-z0-9][a-z0-9._-]{2,23}$/.test(username)) {
        return HttpResponse.json({ message: 'Username must be 3–24 characters. Use lowercase letters, numbers, dots, dashes or underscores.' }, { status: 400 });
      }
      if (username !== user.username && state.accounts.some((account) => account.id !== user.id && account.username === username)) {
        return HttpResponse.json({ message: 'That username is already in use. Choose another one.' }, { status: 409 });
      }
      const updatedUser: User = { ...user, fullName, username, relationship };
      state.sessionUser = updatedUser;
      state.users = state.users.map((item) => (item.id === user.id ? { ...item, fullName, username, relationship } : item));
      let account = state.accounts.find((item) => item.id === user.id);
      if (!account) {
        account = makeAccount(updatedUser);
        state.accounts.push(account);
      }
      Object.assign(account, { fullName, username, relationship, updatedAt: new Date().toISOString() });
      return HttpResponse.json(account);
    }),

    http.put('*/api/account/pin', async ({ request }) => {
      const body = (await request.json()) as { currentPin: string; newPin: string };
      record('PUT', '/api/account/pin', { currentPin: '[redacted]', newPin: '[redacted]' });
      const user = currentUser();
      if (!user) return HttpResponse.json({ message: 'Please sign in to continue.' }, { status: 401 });
      if (user.role !== 'ADMIN') return HttpResponse.json({ message: 'You do not have permission to do that.' }, { status: 403 });
      const stored = state.users.find((item) => item.id === user.id);
      if (!stored || stored.pin !== body.currentPin) {
        return HttpResponse.json({ message: 'Your current PIN is not correct.' }, { status: 400 });
      }
      if (!/^\d{4,12}$/.test(body.newPin ?? '')) {
        return HttpResponse.json({ message: 'New PIN must be 4 to 12 digits.' }, { status: 400 });
      }
      if (body.newPin === body.currentPin) {
        return HttpResponse.json({ message: 'Choose a PIN that is different from your current PIN.' }, { status: 400 });
      }
      stored.pin = body.newPin;
      return HttpResponse.json({ accessToken: `access-${user.id}`, user });
    }),

    http.post('*/api/account/avatar', () => {
      record('POST', '/api/account/avatar');
      const user = currentUser();
      if (!user) return HttpResponse.json({ message: 'Please sign in to continue.' }, { status: 401 });
      if (user.role !== 'ADMIN') return HttpResponse.json({ message: 'You do not have permission to do that.' }, { status: 403 });
      const avatarUrl = `blob:mock-avatar-${++idCounter}`;
      state.sessionUser = { ...user, avatarUrl };
      state.users = state.users.map((item) => (item.id === user.id ? { ...item, avatarUrl } : item));
      let account = state.accounts.find((item) => item.id === user.id);
      if (!account) {
        account = makeAccount(state.sessionUser);
        state.accounts.push(account);
      }
      account.avatarUrl = avatarUrl;
      return HttpResponse.json(account, { status: 201 });
    }),

    http.delete('*/api/account/avatar', () => {
      record('DELETE', '/api/account/avatar');
      const user = currentUser();
      if (!user) return HttpResponse.json({ message: 'Please sign in to continue.' }, { status: 401 });
      if (user.role !== 'ADMIN') return HttpResponse.json({ message: 'You do not have permission to do that.' }, { status: 403 });
      state.sessionUser = { ...user, avatarUrl: null };
      state.users = state.users.map((item) => (item.id === user.id ? { ...item, avatarUrl: null } : item));
      let account = state.accounts.find((item) => item.id === user.id);
      if (!account) {
        account = makeAccount(state.sessionUser);
        state.accounts.push(account);
      }
      account.avatarUrl = null;
      return HttpResponse.json(account);
    }),

    http.get('*/api/notifications/unread-count', () => {
      if (!currentUser()) return HttpResponse.json({ message: 'Please sign in to continue.' }, { status: 401 });
      return HttpResponse.json({ unreadCount: 0 });
    }),

    http.get('*/api/posts/:postId/comments', ({ params }) => {
      const post = state.posts.find((item) => item.id === params.postId);
      if (!post) return HttpResponse.json({ message: 'Entry not found.' }, { status: 404 });
      if (!currentUser()) return HttpResponse.json({ message: 'Please sign in to continue.' }, { status: 401 });
      return HttpResponse.json({ items: [], nextCursor: null });
    }),

    http.get('*/api/posts/filters', () => HttpResponse.json({ authors: authorFilters() })),

    http.get('*/api/posts/stats', () => {
      const categories: Category[] = ['travel', 'food', 'activities', 'funny', 'places', 'memories'];
      const stats: StatsResponse = {
        totalPosts: state.posts.length,
        totalPhotos: state.posts.reduce((total, post) => total + post.images.length, 0),
        storytellers: new Set(state.posts.map((post) => post.author.id)).size,
        categories: categories.map((category) => ({
          category,
          count: state.posts.filter((post) => post.category === category).length,
        })),
        authors: authorFilters(),
      };
      return HttpResponse.json(stats);
    }),

    http.get('*/api/posts/:postId', ({ params }) => {
      const post = state.posts.find((item) => item.id === params.postId);
      if (!post) return HttpResponse.json({ message: 'Entry not found.' }, { status: 404 });
      return HttpResponse.json(post);
    }),

    http.get('*/api/posts', ({ request }) => HttpResponse.json(feedFor(new URL(request.url)))),

    http.post('*/api/posts', async ({ request }) => {
      const body = (await request.json()) as {
        title: string;
        content: string;
        category: Category;
        imageIds?: string[];
      };
      record('POST', '/api/posts', body);
      const user = currentUser();
      if (!user) return HttpResponse.json({ message: 'Please sign in to continue.' }, { status: 401 });
      if (user.role === 'FAMILY_VIEWER') {
        return HttpResponse.json({ message: 'You do not have permission to do that.' }, { status: 403 });
      }
      const now = new Date().toISOString();
      const post: Post = {
        id: `post-${++idCounter}`,
        title: body.title,
        content: body.content,
        category: body.category,
        createdAt: now,
        updatedAt: now,
        author: { id: user.id, fullName: user.fullName, relationship: user.relationship, role: user.role, avatarUrl: user.avatarUrl ?? null },
        images: (body.imageIds ?? []).map((id) => state.uploads.get(id) ?? { id, url: `blob:mock-${id}`, caption: null }),
        reactions: emptyReactions(),
        commentCount: 0,
      };
      state.posts.unshift(post);
      return HttpResponse.json(post, { status: 201 });
    }),

    http.patch('*/api/posts/:postId', async ({ request, params }) => {
      const body = (await request.json()) as Partial<Pick<Post, 'title' | 'content' | 'category'>> & { imageIds?: string[] };
      record('PATCH', `/api/posts/${params.postId}`, body);
      const post = state.posts.find((item) => item.id === params.postId);
      const user = currentUser();
      if (!post) return HttpResponse.json({ message: 'Entry not found.' }, { status: 404 });
      if (!user) return HttpResponse.json({ message: 'Please sign in to continue.' }, { status: 401 });
      if (user.role === 'FAMILY_VIEWER') {
        return HttpResponse.json({ message: 'You do not have permission to do that.' }, { status: 403 });
      }
      if (post.author.id !== user.id && user.role !== 'ADMIN') {
        return HttpResponse.json({ message: 'You can only edit your own entries.' }, { status: 403 });
      }
      const existing = new Map(post.images.map((image) => [image.id, image]));
      const updated: Post = {
        ...post,
        title: body.title ?? post.title,
        content: body.content ?? post.content,
        category: body.category ?? post.category,
        images:
          body.imageIds === undefined
            ? post.images
            : body.imageIds.map((id) => existing.get(id) ?? state.uploads.get(id) ?? { id, url: `blob:mock-${id}`, caption: null }),
        updatedAt: new Date().toISOString(),
      };
      replacePost(updated);
      return HttpResponse.json(updated);
    }),

    http.delete('*/api/posts/:postId', ({ params }) => {
      record('DELETE', `/api/posts/${params.postId}`);
      const post = state.posts.find((item) => item.id === params.postId);
      const user = currentUser();
      if (!post) return HttpResponse.json({ message: 'Entry not found.' }, { status: 404 });
      if (!user) return HttpResponse.json({ message: 'Please sign in to continue.' }, { status: 401 });
      if (user.role === 'FAMILY_VIEWER') {
        return HttpResponse.json({ message: 'You do not have permission to do that.' }, { status: 403 });
      }
      if (post.author.id !== user.id && user.role !== 'ADMIN') {
        return HttpResponse.json({ message: 'You can only delete your own entries.' }, { status: 403 });
      }
      state.posts = state.posts.filter((item) => item.id !== post.id);
      return new HttpResponse(null, { status: 204 });
    }),

    http.put('*/api/posts/:postId/reaction', async ({ request, params }) => {
      const body = (await request.json()) as { emoji: ReactionEmoji };
      record('PUT', `/api/posts/${params.postId}/reaction`, body);
      const post = state.posts.find((item) => item.id === params.postId);
      if (!post) return HttpResponse.json({ message: 'Entry not found.' }, { status: 404 });
      if (!currentUser()) return HttpResponse.json({ message: 'Please sign in to continue.' }, { status: 401 });
      const reactions = reactionState(post, body.emoji);
      replacePost({ ...post, reactions });
      return HttpResponse.json(reactions);
    }),

    http.delete('*/api/posts/:postId/reaction', ({ params }) => {
      record('DELETE', `/api/posts/${params.postId}/reaction`);
      const post = state.posts.find((item) => item.id === params.postId);
      if (!post) return HttpResponse.json({ message: 'Entry not found.' }, { status: 404 });
      if (!currentUser()) return HttpResponse.json({ message: 'Please sign in to continue.' }, { status: 401 });
      const reactions = reactionState(post, null);
      replacePost({ ...post, reactions });
      return HttpResponse.json(reactions);
    }),

    http.post('*/api/uploads/images', () => {
      const id = `upload-${++idCounter}`;
      const uploaded = { id, url: `blob:mock-${id}`, caption: null };
      state.uploads.set(id, uploaded);
      record('POST', '/api/uploads/images');
      return HttpResponse.json(uploaded, { status: 201 });
    }),

    http.delete('*/api/uploads/images/:imageId', ({ params }) => {
      record('DELETE', `/api/uploads/images/${params.imageId}`);
      state.uploads.delete(String(params.imageId));
      return new HttpResponse(null, { status: 204 });
    }),

    http.get('*/api/admin/users', () => {
      const user = currentUser();
      if (!user) return HttpResponse.json({ message: 'Please sign in to continue.' }, { status: 401 });
      if (user.role !== 'ADMIN') return HttpResponse.json({ message: 'You do not have permission to do that.' }, { status: 403 });
      return HttpResponse.json(state.accounts);
    }),

    http.post('*/api/admin/users', async ({ request }) => {
      const body = (await request.json()) as {
        fullName: string;
        username: string;
        relationship: string;
        role: Role;
        pin: string;
      };
      record('POST', '/api/admin/users', { ...body, pin: '[redacted]' });
      const user = currentUser();
      if (!user) return HttpResponse.json({ message: 'Please sign in to continue.' }, { status: 401 });
      if (user.role !== 'ADMIN') return HttpResponse.json({ message: 'You do not have permission to do that.' }, { status: 403 });
      if (state.accounts.some((account) => account.username === body.username.toLowerCase())) {
        return HttpResponse.json({ message: 'That username is already in use. Choose another one.' }, { status: 409 });
      }
      const now = new Date().toISOString();
      const account: Account = {
        id: `account-${++idCounter}`,
        fullName: body.fullName,
        username: body.username.toLowerCase(),
        relationship: body.relationship,
        role: body.role,
        isActive: true,
        createdAt: now,
        updatedAt: now,
        lastLoginAt: null,
        activeSessions: 0,
        avatarUrl: null,
      };
      state.accounts.push(account);
      return HttpResponse.json(account, { status: 201 });
    }),

    http.patch('*/api/admin/users/:id', async ({ request, params }) => {
      const body = (await request.json()) as Partial<Pick<Account, 'fullName' | 'username' | 'relationship' | 'role'>>;
      record('PATCH', `/api/admin/users/${params.id}`, body);
      const account = state.accounts.find((item) => item.id === params.id);
      if (!account) return HttpResponse.json({ message: 'Family member not found.' }, { status: 404 });
      Object.assign(account, body, {
        username: body.username?.toLowerCase() ?? account.username,
        updatedAt: new Date().toISOString(),
      });
      return HttpResponse.json(account);
    }),

    http.post('*/api/admin/users/:id/reset-pin', ({ params }) => {
      record('POST', `/api/admin/users/${params.id}/reset-pin`, { pin: '[redacted]' });
      const account = state.accounts.find((item) => item.id === params.id);
      if (!account) return HttpResponse.json({ message: 'Family member not found.' }, { status: 404 });
      account.activeSessions = 0;
      return HttpResponse.json({ success: true });
    }),

    http.post('*/api/admin/users/:id/disable', ({ params }) => {
      record('POST', `/api/admin/users/${params.id}/disable`);
      const account = state.accounts.find((item) => item.id === params.id);
      if (!account) return HttpResponse.json({ message: 'Family member not found.' }, { status: 404 });
      account.isActive = false;
      account.activeSessions = 0;
      return HttpResponse.json(account);
    }),

    http.post('*/api/admin/users/:id/reactivate', ({ params }) => {
      record('POST', `/api/admin/users/${params.id}/reactivate`);
      const account = state.accounts.find((item) => item.id === params.id);
      if (!account) return HttpResponse.json({ message: 'Family member not found.' }, { status: 404 });
      account.isActive = true;
      return HttpResponse.json(account);
    }),

    http.post('*/api/admin/users/:id/revoke-sessions', ({ params }) => {
      record('POST', `/api/admin/users/${params.id}/revoke-sessions`);
      const account = state.accounts.find((item) => item.id === params.id);
      if (!account) return HttpResponse.json({ message: 'Family member not found.' }, { status: 404 });
      account.activeSessions = 0;
      return HttpResponse.json({ success: true });
    }),
  ];

  return { state, handlers };
}

export type MockBackend = ReturnType<typeof createMockBackend>;
