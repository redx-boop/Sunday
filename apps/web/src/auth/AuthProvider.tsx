import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  loginRequest,
  logoutRequest,
  meRequest,
  refreshSession,
  setAccessToken,
  subscribeSessionExpired,
} from '@/lib/api';
import { queryClient } from '@/lib/query-client';
import type { AuthPayload, User } from '@/types/api';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

interface AuthContextValue {
  user: User | null;
  status: AuthStatus;
  login: (username: string, pin: string) => Promise<User>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<User>;
  /** Stores a fresh token pair, for example after changing the PIN on this device. */
  applySession: (payload: AuthPayload) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');

  useEffect(() => {
    let active = true;
    void refreshSession().then((payload) => {
      if (!active) return;
      if (payload) {
        setUser(payload.user);
        setStatus('authenticated');
      } else {
        setUser(null);
        setStatus('unauthenticated');
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(
    () =>
      subscribeSessionExpired(() => {
        setUser(null);
        setStatus('unauthenticated');
        queryClient.clear();
        toast.error('Your session ended. Please sign in again.');
      }),
    [],
  );

  const login = useCallback(async (username: string, pin: string): Promise<User> => {
    const payload = await loginRequest(username.trim().toLowerCase(), pin);
    queryClient.clear();
    setUser(payload.user);
    setStatus('authenticated');
    return payload.user;
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    await logoutRequest();
    setAccessToken(null);
    setUser(null);
    setStatus('unauthenticated');
    queryClient.clear();
    toast.success('You have been signed out.');
  }, []);

  const refreshUser = useCallback(async (): Promise<User> => {
    const fresh = await meRequest();
    setUser(fresh);
    return fresh;
  }, []);

  const applySession = useCallback((payload: AuthPayload): void => {
    setAccessToken(payload.accessToken);
    setUser(payload.user);
    setStatus('authenticated');
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, status, login, logout, refreshUser, applySession }),
    [user, status, login, logout, refreshUser, applySession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
