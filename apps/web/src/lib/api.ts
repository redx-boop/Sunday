import type { AuthPayload, User } from '@/types/api';

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api').replace(/\/+$/, '');

let accessToken: string | null = null;
let refreshInFlight: Promise<AuthPayload | null> | null = null;
// A window event (not a module-level Set) so listeners survive dev hot reloads.
const SESSION_EXPIRED_EVENT = 'stj:session-expired';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function subscribeSessionExpired(listener: () => void): () => void {
  window.addEventListener(SESSION_EXPIRED_EVENT, listener);
  return () => window.removeEventListener(SESSION_EXPIRED_EVENT, listener);
}

function notifySessionExpired(): void {
  accessToken = null;
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}

/** Lets non-fetch transports (photo uploads) report an expired session the same way. */
export function markSessionExpired(): void {
  notifySessionExpired();
}

export function apiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'Something went wrong. Please try again.';
}

async function parseError(response: Response): Promise<ApiError> {
  let message = 'Something went wrong. Please try again.';
  let details: unknown;
  try {
    const text = await response.text();
    if (text) {
      const body = JSON.parse(text) as { message?: unknown; error?: unknown };
      details = body;
      if (typeof body.message === 'string' && body.message.trim()) {
        message = body.message;
      } else if (Array.isArray(body.message) && body.message.length > 0) {
        message = body.message.map(String).join(' ');
      } else if (typeof body.error === 'string' && body.error.trim()) {
        message = body.error;
      }
    }
  } catch {
    // Keep the friendly fallback when the body is not JSON.
  }

  if (response.status === 413) message = 'Each photo must be 8 MB or smaller.';
  if (response.status === 429 && message.toLowerCase().includes('throttler')) {
    message = 'Too many requests. Please wait a moment and try again.';
  }
  if (response.status >= 500 && !message) {
    message = 'Something went wrong on our side. Please try again.';
  }
  return new ApiError(response.status, message, details);
}

const NETWORK_ERROR_MESSAGE = 'We could not reach the journal. Check your connection and try again.';

/** Calls the single-flight refresh endpoint and stores the new in-memory access token. */
export async function refreshSession(): Promise<AuthPayload | null> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) return null;
        const payload = (await response.json()) as AuthPayload;
        accessToken = payload.accessToken;
        return payload;
      } catch {
        return null;
      }
    })().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Set false only for the public auth endpoints, which use the refresh cookie. */
  auth?: boolean;
  headers?: HeadersInit;
  signal?: AbortSignal;
}

async function request<T>(path: string, options: RequestOptions = {}, allowRetry = true): Promise<T> {
  const { method = 'GET', body, auth = true, headers, signal } = options;
  const finalHeaders = new Headers(headers);
  finalHeaders.set('Accept', 'application/json');

  let requestBody: BodyInit | undefined;
  if (body instanceof FormData) {
    requestBody = body;
  } else if (body !== undefined) {
    finalHeaders.set('Content-Type', 'application/json');
    requestBody = JSON.stringify(body);
  }

  // After a dev hot reload the in-memory token is gone, but the refresh cookie
  // still works. Refresh first so the request does not fail with a 401.
  if (auth && !accessToken && allowRetry) {
    const refreshed = await refreshSession();
    if (refreshed) return request<T>(path, options, false);
    notifySessionExpired();
    throw new ApiError(401, 'Your session has ended. Please sign in again.');
  }

  if (auth && accessToken) finalHeaders.set('Authorization', `Bearer ${accessToken}`);

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: finalHeaders,
      body: requestBody,
      credentials: auth ? 'omit' : 'include',
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(0, NETWORK_ERROR_MESSAGE);
  }

  if (response.status === 401 && auth && allowRetry) {
    const refreshed = await refreshSession();
    if (refreshed) return request<T>(path, options, false);
    notifySessionExpired();
    throw new ApiError(401, 'Your session has ended. Please sign in again.');
  }

  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return undefined as T;

  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>) => request<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    request<T>(path, { ...options, method: 'POST', body }),
  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    request<T>(path, { ...options, method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    request<T>(path, { ...options, method: 'PATCH', body }),
  delete: <T = void>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    request<T>(path, { ...options, method: 'DELETE' }),
};

export async function loginRequest(username: string, pin: string): Promise<AuthPayload> {
  const payload = await request<AuthPayload>('/auth/login', {
    method: 'POST',
    body: { username, pin },
    auth: false,
  });
  accessToken = payload.accessToken;
  return payload;
}

export async function logoutRequest(): Promise<void> {
  const token = accessToken;
  try {
    await fetch(`${API_BASE_URL}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
  } catch {
    // Local sign-out still proceeds; the refresh cookie will expire on its own.
  } finally {
    accessToken = null;
  }
}

export async function meRequest(): Promise<User> {
  const data = await api.get<{ user: User }>('/auth/me');
  return data.user;
}

/** Public URL helper for non-API assets such as the login photograph. */
export function assetUrl(path: string): string {
  return `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;
}
