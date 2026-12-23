import type { INestApplication } from '@nestjs/common';
import { createHash } from 'node:crypto';
import request from 'supertest';
import { DatabaseService } from '../src/database/database.service';
import {
  api,
  cookieFrom,
  createTestApp,
  createUser,
  DEFAULT_PIN,
  login,
  refresh,
  resetDatabase,
  resetCounter,
  signIn,
  uniqueIp,
} from './helpers';

describe('Authentication (e2e)', () => {
  let app: INestApplication;
  let db: DatabaseService;

  beforeAll(async () => {
    app = await createTestApp();
    db = app.get(DatabaseService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    resetCounter();
    await resetDatabase(app);
  });

  it('signs in with username and PIN, sets an HTTP-only cookie, and never returns the hash', async () => {
    const user = await createUser(app, {
      username: 'maya',
      fullName: 'Maya Sunday',
      relationship: 'Daughter',
      pin: '482913',
    });

    const response = await login(app, 'MAYA', '482913');

    expect(response.status).toBe(200);
    expect(response.body.accessToken).toEqual(expect.any(String));
    expect(response.body.user).toMatchObject({
      id: user.id,
      fullName: 'Maya Sunday',
      username: 'maya',
      relationship: 'Daughter',
      role: 'TRAVELER',
    });
    expect(response.body.user.createdAt).toEqual(expect.any(String));
    expect(response.body.user.pinHash).toBeUndefined();
    expect(response.body.user.pin_hash).toBeUndefined();
    expect(response.body.user.pin).toBeUndefined();
    expect(JSON.stringify(response.body)).not.toContain(user.pinHash);

    const setCookie = response.headers['set-cookie'];
    const cookieText = Array.isArray(setCookie) ? setCookie.join(';') : String(setCookie);
    expect(cookieText).toContain('stj_refresh=');
    expect(cookieText).toContain('HttpOnly');
    expect(cookieText).toContain('SameSite=Lax');
    expect(cookieText).toContain('Path=/api/auth');

    const me = await api(app, response.body.accessToken).get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.id).toBe(user.id);

    const payload = JSON.parse(Buffer.from(response.body.accessToken.split('.')[1], 'base64url').toString('utf8'));
    expect(payload).toMatchObject({ sub: user.id, role: 'TRAVELER', sv: 0, typ: 'access' });
    expect(payload.exp - payload.iat).toBeLessThanOrEqual(600);

    const stored = await db.query<{ token_hash: string }>('SELECT token_hash FROM refresh_tokens');
    expect(stored.rows).toHaveLength(1);
    const rawCookieToken = cookieFrom(response).replace('stj_refresh=', '');
    expect(stored.rows[0]!.token_hash).toBe(createHash('sha256').update(rawCookieToken).digest('hex'));
    expect(stored.rows[0]!.token_hash).not.toBe(rawCookieToken);

    const refreshedUser = await db.query<{ last_login_at: Date | null }>('SELECT last_login_at FROM users WHERE id = $1', [
      user.id,
    ]);
    expect(refreshedUser.rows[0]!.last_login_at).not.toBeNull();
  });

  it('rejects a wrong PIN or unknown username with the same friendly error', async () => {
    const user = await createUser(app, { username: 'liam', pin: '135790' });

    const wrongPin = await login(app, 'liam', '000000');
    const unknown = await login(app, 'nobody-here', '135790');

    expect(wrongPin.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrongPin.body.message).toBe('That username and PIN do not match. Check them and try again.');
    expect(unknown.body.message).toBe(wrongPin.body.message);
    expect(wrongPin.headers['set-cookie']).toBeUndefined();

    const row = await db.query<{ failed_login_attempts: number }>(
      'SELECT failed_login_attempts FROM users WHERE id = $1',
      [user.id],
    );
    expect(row.rows[0]!.failed_login_attempts).toBe(1);
  });

  it('applies a progressive lockout after five failed attempts', async () => {
    const user = await createUser(app, { username: 'noah', pin: '778899' });

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const response = await login(app, 'noah', '111111', uniqueIp());
      expect(response.status).toBe(401);
    }

    const fifth = await login(app, 'noah', '111111', uniqueIp());
    expect(fifth.status).toBe(429);
    expect(fifth.body.message).toMatch(/^Too many tries\. Please wait 1 minute and try again\.$/);

    // The correct PIN is still rejected while the lock is active, even from a new IP.
    const correctWhileLocked = await login(app, 'noah', '778899', uniqueIp());
    expect(correctWhileLocked.status).toBe(429);
    expect(correctWhileLocked.body.message).toContain('Too many tries');

    const row = await db.query<{ locked_until: Date | null; failed_login_attempts: number }>(
      'SELECT locked_until, failed_login_attempts FROM users WHERE id = $1',
      [user.id],
    );
    expect(row.rows[0]!.failed_login_attempts).toBe(5);
    expect(new Date(row.rows[0]!.locked_until!).getTime()).toBeGreaterThan(Date.now());
  });

  it('rate limits repeated login requests from one IP address', async () => {
    const ip = uniqueIp();
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const response = await login(app, 'unknown-user', '1234', ip);
      expect(response.status).toBe(401);
    }
    const blocked = await login(app, 'unknown-user', '1234', ip);
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toBe('Too many requests. Please wait a moment and try again.');
  });

  it('rotates refresh tokens and revokes every session when an old token is reused', async () => {
    const user = await createUser(app, { username: 'ava', pin: DEFAULT_PIN });
    const firstLogin = await login(app, 'ava', DEFAULT_PIN);
    const firstCookie = cookieFrom(firstLogin);
    const firstToken = firstLogin.body.accessToken;

    const rotated = await refresh(app, firstCookie);
    expect(rotated.status).toBe(200);
    const secondCookie = cookieFrom(rotated);
    expect(secondCookie).not.toBe(firstCookie);
    expect(rotated.body.accessToken).toEqual(expect.any(String));

    const rotatedAgain = await refresh(app, secondCookie);
    expect(rotatedAgain.status).toBe(200);
    const thirdCookie = cookieFrom(rotatedAgain);

    const meWithRotated = await api(app, rotatedAgain.body.accessToken).get('/api/auth/me');
    expect(meWithRotated.status).toBe(200);

    // Reusing a token that was already rotated is treated as theft.
    const reuse = await refresh(app, firstCookie);
    expect(reuse.status).toBe(401);

    // Every session is now revoked, including the newest refresh token and access tokens.
    const newestAfterReuse = await refresh(app, thirdCookie);
    expect(newestAfterReuse.status).toBe(401);
    const oldAccess = await api(app, firstToken).get('/api/auth/me');
    expect(oldAccess.status).toBe(401);

    const active = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM refresh_tokens WHERE user_id = $1 AND revoked_at IS NULL',
      [user.id],
    );
    expect(active.rows[0]!.count).toBe(0);
    const sessions = await db.query<{ session_version: number }>('SELECT session_version FROM users WHERE id = $1', [
      user.id,
    ]);
    expect(sessions.rows[0]!.session_version).toBe(1);
  });

  it('logs out by revoking the refresh token and clearing the cookie', async () => {
    await createUser(app, { username: 'emma', pin: DEFAULT_PIN });
    const session = await signIn(app, 'emma', DEFAULT_PIN);

    const logout = await request(app.getHttpServer())
      .post('/api/auth/logout')
      .set('X-Forwarded-For', uniqueIp())
      .set('Cookie', session.cookie);
    expect(logout.status).toBe(200);
    expect(logout.body).toEqual({ success: true });
    const setCookie = String(logout.headers['set-cookie']);
    expect(setCookie).toContain('stj_refresh=;');
    expect(setCookie).toContain('Expires=Thu, 01 Jan 1970');

    const afterLogout = await refresh(app, session.cookie);
    expect(afterLogout.status).toBe(401);
    expect(afterLogout.body.message).toBe('Your session has expired. Please sign in again.');
  });

  it('rejects missing, malformed and tampered access tokens', async () => {
    const noToken = await request(app.getHttpServer()).get('/api/posts');
    expect(noToken.status).toBe(401);

    const malformed = await api(app, 'not-a-jwt').get('/api/posts');
    expect(malformed.status).toBe(401);

    await createUser(app, { username: 'signed', pin: DEFAULT_PIN });
    const session = await signIn(app, 'signed', DEFAULT_PIN);
    const tampered = `${session.token.slice(0, -2)}xx`;
    const response = await api(app, tampered).get('/api/posts');
    expect(response.status).toBe(401);
  });
});
