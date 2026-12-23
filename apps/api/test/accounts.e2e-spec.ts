import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DatabaseService } from '../src/database/database.service';
import {
  api,
  createTestApp,
  createUser,
  DEFAULT_PIN,
  login,
  refresh,
  resetDatabase,
  resetCounter,
  signIn,
  uniqueIp,
  type CreatedUser,
  type Session,
} from './helpers';

describe('Family account management (e2e)', () => {
  let app: INestApplication;
  let db: DatabaseService;
  let admin: CreatedUser;
  let adminSession: Session;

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
    admin = await createUser(app, {
      username: 'admin',
      fullName: 'Sunday Admin',
      relationship: 'Trip organizer',
      role: 'ADMIN',
      pin: '246810',
    });
    adminSession = await signIn(app, admin.username, admin.pin);
  });

  async function createAccount(overrides: Record<string, unknown> = {}) {
    return api(app, adminSession.token)
      .post('/api/admin/users')
      .send({
        fullName: 'Maya Sunday',
        username: 'maya',
        relationship: 'Daughter',
        role: 'TRAVELER',
        pin: '482913',
        ...overrides,
      });
  }

  it('lets an admin create an account without ever returning the PIN or hash', async () => {
    const created = await createAccount({ username: 'Maya', fullName: '  Maya   Sunday ' });

    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      fullName: 'Maya Sunday',
      username: 'maya',
      relationship: 'Daughter',
      role: 'TRAVELER',
      isActive: true,
      activeSessions: 0,
    });
    expect(created.body.id).toEqual(expect.any(String));
    expect(created.body.createdAt).toEqual(expect.any(String));
    expect(created.body.pin).toBeUndefined();
    expect(created.body.pin_hash).toBeUndefined();
    expect(created.body.pinHash).toBeUndefined();
    expect(JSON.stringify(created.body)).not.toContain('482913');

    const stored = await db.query<{ pin_hash: string }>('SELECT pin_hash FROM users WHERE id = $1', [created.body.id]);
    expect(stored.rows[0]!.pin_hash.startsWith('$argon2id$')).toBe(true);

    const signedIn = await login(app, 'maya', '482913');
    expect(signedIn.status).toBe(200);
    expect(signedIn.body.user.role).toBe('TRAVELER');

    const duplicate = await createAccount({ username: 'MAYA', fullName: 'Another Maya' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.message).toBe('That username is already in use. Choose another one.');
  });

  it('validates new account input', async () => {
    expect((await createAccount({ pin: '12' })).status).toBe(400);
    expect((await createAccount({ pin: '1234567890123' })).status).toBe(400);
    expect((await createAccount({ username: 'ab' })).status).toBe(400);
    expect((await createAccount({ username: 'bad name!' })).status).toBe(400);
    expect((await createAccount({ role: 'SUPERVISOR' })).status).toBe(400);
    expect((await createAccount({ fullName: 'A' })).status).toBe(400);
    expect((await createAccount({ unexpected: 'field' })).status).toBe(400);
  });

  it('blocks non-admins from every account management route', async () => {
    const traveler = await createUser(app, { username: 'traveler' });
    const viewer = await createUser(app, { username: 'viewer', role: 'FAMILY_VIEWER' });
    const travelerSession = await signIn(app, traveler.username, DEFAULT_PIN);
    const viewerSession = await signIn(app, viewer.username, DEFAULT_PIN);

    const routes = [
      () => api(app, travelerSession.token).get('/api/admin/users'),
      () => api(app, travelerSession.token).post('/api/admin/users').send({}),
      () => api(app, viewerSession.token).get('/api/admin/users'),
      () => api(app, viewerSession.token).patch(`/api/admin/users/${traveler.id}`).send({ fullName: 'Changed' }),
      () => api(app, viewerSession.token).post(`/api/admin/users/${traveler.id}/reset-pin`).send({ pin: '999999' }),
      () => api(app, travelerSession.token).post(`/api/admin/users/${viewer.id}/disable`),
      () => api(app, viewerSession.token).post(`/api/admin/users/${traveler.id}/revoke-sessions`),
    ];

    for (const call of routes) {
      const response = await call();
      expect(response.status).toBe(403);
      expect(response.body.message).toBe('You do not have permission to do that.');
    }

    const anonymous = await request(app.getHttpServer()).get('/api/admin/users');
    expect(anonymous.status).toBe(401);
  });

  it('lists accounts with active session counts', async () => {
    const created = await createAccount({ username: 'liam' });
    await signIn(app, 'liam', '482913');
    await signIn(app, 'liam', '482913');

    const list = await api(app, adminSession.token).get('/api/admin/users');
    expect(list.status).toBe(200);
    expect(Array.isArray(list.body)).toBe(true);
    const liam = list.body.find((account: { id: string }) => account.id === created.body.id);
    expect(liam).toMatchObject({ username: 'liam', isActive: true, activeSessions: 2 });

    for (const account of list.body) {
      expect(account.pin_hash).toBeUndefined();
      expect(account.pinHash).toBeUndefined();
      expect(account.pin).toBeUndefined();
    }
  });

  it('edits account details and revokes sessions when the role changes', async () => {
    const created = await createAccount({ username: 'liam', relationship: 'Son' });
    const liamSession = await signIn(app, 'liam', '482913');

    const details = await api(app, adminSession.token)
      .patch(`/api/admin/users/${created.body.id}`)
      .send({ fullName: 'Liam Sunday', username: 'liam.s', relationship: 'Youngest son' });
    expect(details.status).toBe(200);
    expect(details.body).toMatchObject({
      fullName: 'Liam Sunday',
      username: 'liam.s',
      relationship: 'Youngest son',
      role: 'TRAVELER',
    });
    // A profile-only edit does not sign the member out.
    const me = await api(app, liamSession.token).get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.username).toBe('liam.s');

    const roleChange = await api(app, adminSession.token)
      .patch(`/api/admin/users/${created.body.id}`)
      .send({ role: 'FAMILY_VIEWER' });
    expect(roleChange.status).toBe(200);
    expect(roleChange.body).toMatchObject({ role: 'FAMILY_VIEWER', activeSessions: 0 });

    expect((await api(app, liamSession.token).get('/api/auth/me')).status).toBe(401);
    expect((await refresh(app, liamSession.cookie)).status).toBe(401);

    const newLogin = await login(app, 'liam.s', '482913');
    expect(newLogin.status).toBe(200);
    expect(newLogin.body.user.role).toBe('FAMILY_VIEWER');

    const duplicateUsername = await api(app, adminSession.token)
      .patch(`/api/admin/users/${created.body.id}`)
      .send({ username: 'admin' });
    expect(duplicateUsername.status).toBe(409);
  });

  it('resets a PIN, invalidating the old PIN and all sessions', async () => {
    const created = await createAccount({ username: 'liam' });
    const liamSession = await signIn(app, 'liam', '482913');

    const reset = await api(app, adminSession.token)
      .post(`/api/admin/users/${created.body.id}/reset-pin`)
      .send({ pin: '918273' });
    expect(reset.status).toBe(200);
    expect(reset.body).toEqual({ success: true });
    expect(JSON.stringify(reset.body)).not.toContain('918273');

    expect((await api(app, liamSession.token).get('/api/auth/me')).status).toBe(401);
    expect((await refresh(app, liamSession.cookie)).status).toBe(401);
    expect((await login(app, 'liam', '482913')).status).toBe(401);

    const newLogin = await login(app, 'liam', '918273');
    expect(newLogin.status).toBe(200);

    const badReset = await api(app, adminSession.token)
      .post(`/api/admin/users/${created.body.id}/reset-pin`)
      .send({ pin: 'abc' });
    expect(badReset.status).toBe(400);
  });

  it('disables an account immediately and rejects new logins until reactivated', async () => {
    const created = await createAccount({ username: 'liam' });
    const liamSession = await signIn(app, 'liam', '482913');

    const disabled = await api(app, adminSession.token).post(`/api/admin/users/${created.body.id}/disable`);
    expect(disabled.status).toBe(200);
    expect(disabled.body).toMatchObject({ isActive: false, activeSessions: 0 });

    expect((await api(app, liamSession.token).get('/api/posts')).status).toBe(401);
    expect((await refresh(app, liamSession.cookie)).status).toBe(401);

    const blockedLogin = await login(app, 'liam', '482913');
    expect(blockedLogin.status).toBe(403);
    expect(blockedLogin.body.message).toBe('This account is disabled. Ask a family admin to turn it back on.');
    expect(blockedLogin.headers['set-cookie']).toBeUndefined();

    const wrongPinOnDisabled = await login(app, 'liam', '000000');
    expect(wrongPinOnDisabled.status).toBe(401);

    const reactivated = await api(app, adminSession.token).post(`/api/admin/users/${created.body.id}/reactivate`);
    expect(reactivated.status).toBe(200);
    expect(reactivated.body).toMatchObject({ isActive: true, activeSessions: 0 });

    const newLogin = await login(app, 'liam', '482913');
    expect(newLogin.status).toBe(200);
  });

  it('revokes active sessions on request', async () => {
    const created = await createAccount({ username: 'liam' });
    const first = await signIn(app, 'liam', '482913');
    const second = await signIn(app, 'liam', '482913');

    const revoked = await api(app, adminSession.token).post(`/api/admin/users/${created.body.id}/revoke-sessions`);
    expect(revoked.status).toBe(200);
    expect(revoked.body).toEqual({ success: true });

    expect((await api(app, first.token).get('/api/auth/me')).status).toBe(401);
    expect((await api(app, second.token).get('/api/auth/me')).status).toBe(401);
    expect((await refresh(app, first.cookie)).status).toBe(401);
    expect((await refresh(app, second.cookie)).status).toBe(401);

    expect((await login(app, 'liam', '482913')).status).toBe(200);
    expect((await api(app, adminSession.token).post('/api/admin/users/not-a-uuid/disable')).status).toBe(404);
    expect((await api(app, adminSession.token).post('/api/admin/users/00000000-0000-4000-8000-000000000000/disable')).status).toBe(404);
  });

  it('prevents an admin from disabling themselves or changing their own role', async () => {
    const ownName = await api(app, adminSession.token)
      .patch(`/api/admin/users/${admin.id}`)
      .send({ fullName: 'Sunday Admin Senior' });
    expect(ownName.status).toBe(200);
    expect(ownName.body.fullName).toBe('Sunday Admin Senior');

    const selfDisable = await api(app, adminSession.token).post(`/api/admin/users/${admin.id}/disable`);
    expect(selfDisable.status).toBe(400);
    expect(selfDisable.body.message).toBe('You cannot disable your own account.');

    const selfDemote = await api(app, adminSession.token).patch(`/api/admin/users/${admin.id}`).send({ role: 'TRAVELER' });
    expect(selfDemote.status).toBe(403);
    expect(selfDemote.body.message).toBe('You cannot change your own role. Ask another administrator.');
  });

  it('writes audit entries for sensitive actions without credentials or tokens', async () => {
    const created = await createAccount({ username: 'liam' });
    const id = created.body.id;
    await signIn(app, 'liam', '482913');
    await api(app, adminSession.token).patch(`/api/admin/users/${id}`).send({ role: 'FAMILY_VIEWER' });
    await api(app, adminSession.token).post(`/api/admin/users/${id}/reset-pin`).send({ pin: '564738' });
    await api(app, adminSession.token).post(`/api/admin/users/${id}/disable`);
    await api(app, adminSession.token).post(`/api/admin/users/${id}/reactivate`);
    await api(app, adminSession.token).post(`/api/admin/users/${id}/revoke-sessions`);

    const logs = await db.query<{ action: string; actor_id: string; metadata: string }>(
      'SELECT action, actor_id, metadata::text AS metadata FROM audit_logs ORDER BY created_at ASC',
    );
    const actions = logs.rows.map((row) => row.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'account.created',
        'account.role_changed',
        'account.pin_reset',
        'account.disabled',
        'account.reactivated',
        'account.sessions_revoked',
      ]),
    );
    for (const row of logs.rows) {
      expect(row.actor_id).toBe(admin.id);
      expect(row.metadata).not.toMatch(/\$argon2/);
      expect(row.metadata).not.toMatch(/pin_hash|"pin"|accessToken|refreshToken/);
      expect(row.metadata).not.toContain('564738');
      expect(row.metadata).not.toContain('482913');
      expect(row.metadata).not.toContain('918273');
    }
  });

  it('exposes a working health check', async () => {
    const health = await request(app.getHttpServer()).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({ status: 'ok', database: 'up' });
  });
});
