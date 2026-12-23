import type { ConfigService } from '@nestjs/config';
import type { CookieOptions, Response } from 'express';

export const REFRESH_COOKIE_NAME = 'stj_refresh';

export function buildRefreshCookieBase(config: ConfigService): Omit<CookieOptions, 'maxAge'> {
  const isProduction = config.get('NODE_ENV') === 'production';
  const secureOverride = config.get('COOKIE_SECURE');
  const sameSite = (config.get('COOKIE_SAMESITE') ?? 'lax') as 'lax' | 'strict' | 'none';
  return {
    httpOnly: true,
    secure: secureOverride ? secureOverride === 'true' : isProduction,
    sameSite,
    path: '/api/auth',
  };
}

export function setRefreshCookie(res: Response, config: ConfigService, refreshToken: string, maxAge: number): void {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    ...buildRefreshCookieBase(config),
    maxAge,
  });
}

export function clearRefreshCookie(res: Response, config: ConfigService): void {
  res.clearCookie(REFRESH_COOKIE_NAME, buildRefreshCookieBase(config));
}
