import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DatabaseService } from '../src/database/database.service';
import {
  api,
  cookieFrom,
  createTestApp,
  createUser,
  DEFAULT_PIN,
  JPEG_BYTES,
  localPathFromSignedUrl,
  login,
  PNG_BYTES,
  refresh,
  resetCounter,
  resetDatabase,
  signIn,
  type CreatedUser,
  type Session,
} from './helpers';

describe('Self-account management (e2e)', () => {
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

  it('lets an administrator view and edit their own profile and username', async () => {
    const initial = await api(app, adminSession.token).get('/api/account');
    expect(initial.status).toBe(200);
    expect(initial.body).toMatchObject({
      id: admin.id,
      fullName: 'Sunday Admin',
      username: 'admin',
      relationship: 'Trip organizer',
      role: 'ADMIN',
      isActive: true,
      avatarUrl: null,
    });
    expect(initial.body.createdAt).toEqual(expect.any(String));

    const other = await createUser(app, { username: 'maya', fullName: 'Maya Sunday' });

    const updated = await api(app, adminSession.token)
      .patch('/api/account')
      .send({ fullName: '  Sunday   Admin Senior ', username: 'Super.Admin', relationship: 'Chief organizer' });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      id: admin.id,
      fullName: 'Sunday Admin Senior',
      username: 'super.admin',
      relationship: 'Chief organizer',
      role: 'ADMIN',
      isActive: true,
    });

    const me = await api(app, adminSession.token).get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ fullName: 'Sunday Admin Senior', username: 'super.admin' });

    const duplicate = await api(app, adminSession.token).patch('/api/account').send({ username: 'maya' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.message).toBe('That username is already in use. Choose another one.');

    expect((await api(app, adminSession.token).patch('/api/account').send({ username: 'ab' })).status).toBe(400);
    expect((await api(app, adminSession.token).patch('/api/account').send({ username: 'Bad Name!' })).status).toBe(400);
    expect((await api(app, adminSession.token).patch('/api/account').send({ fullName: 'A' })).status).toBe(400);
    expect((await api(app, adminSession.token).patch('/api/account').send({ relationship: 'X' })).status).toBe(400);

    const otherRow = await db.query<{ full_name: string; username: string }>(
      'SELECT full_name, username FROM users WHERE id = $1',
      [other.id],
    );
    expect(otherRow.rows[0]).toEqual({ full_name: 'Maya Sunday', username: 'maya' });
  });

  it('rejects privileged fields and cannot change role, active state or delete itself through profile editing', async () => {
    const other = await createUser(app, { username: 'maya' });

    const attempts = [
      { role: 'TRAVELER' },
      { isActive: false },
      { is_active: false },
      { avatarId: null },
      { id: other.id },
      { userId: other.id },
      { fullName: 'Changed', role: 'TRAVELER' },
    ];
    for (const body of attempts) {
      const response = await api(app, adminSession.token).patch('/api/account').send(body);
      expect(response.status).toBe(400);
    }

    const row = await db.query<{ full_name: string; role: string; is_active: boolean }>(
      'SELECT full_name, role, is_active FROM users WHERE id = $1',
      [admin.id],
    );
    expect(row.rows[0]).toEqual({ full_name: 'Sunday Admin', role: 'ADMIN', is_active: true });

    const otherRow = await db.query<{ full_name: string }>('SELECT full_name FROM users WHERE id = $1', [other.id]);
    expect(otherRow.rows[0]!.full_name).toBe(other.fullName);

    // There is no self-delete route, and the existing self-disable guard still applies.
    const deleteAttempt = await api(app, adminSession.token).delete('/api/account');
    expect(deleteAttempt.status).toBe(404);
    const disableAttempt = await api(app, adminSession.token).post(`/api/admin/users/${admin.id}/disable`);
    expect(disableAttempt.status).toBe(400);
    expect(disableAttempt.body.message).toBe('You cannot disable your own account.');

    const stillThere = await login(app, 'admin', '246810');
    expect(stillThere.status).toBe(200);
    expect(stillThere.body.user.role).toBe('ADMIN');
  });

  it('restricts self-service routes to administrators', async () => {
    const traveler = await createUser(app, { username: 'traveler' });
    const viewer = await createUser(app, { username: 'viewer', role: 'FAMILY_VIEWER' });
    const travelerSession = await signIn(app, traveler.username, DEFAULT_PIN);
    const viewerSession = await signIn(app, viewer.username, DEFAULT_PIN);

    const calls = [
      () => api(app, travelerSession.token).get('/api/account'),
      () => api(app, travelerSession.token).patch('/api/account').send({ fullName: 'Not Allowed' }),
      () => api(app, travelerSession.token).put('/api/account/pin').send({ currentPin: DEFAULT_PIN, newPin: '918273' }),
      () => api(app, travelerSession.token).post('/api/account/avatar').attach('file', PNG_BYTES, { filename: 'a.png', contentType: 'image/png' }),
      () => api(app, travelerSession.token).delete('/api/account/avatar'),
      () => api(app, viewerSession.token).patch('/api/account').send({ username: 'viewer2' }),
    ];
    for (const call of calls) {
      const response = await call();
      expect(response.status).toBe(403);
      expect(response.body.message).toBe('You do not have permission to do that.');
    }

    expect((await request(app.getHttpServer()).get('/api/account')).status).toBe(401);

    const unchanged = await db.query<{ full_name: string; username: string }>(
      'SELECT full_name, username FROM users WHERE id = $1',
      [traveler.id],
    );
    expect(unchanged.rows[0]).toEqual({ full_name: traveler.fullName, username: 'traveler' });
  });

  it('changes own PIN after confirming the current PIN and signs out other sessions only', async () => {
    const otherSession = await signIn(app, 'admin', '246810');

    const wrongCurrent = await api(app, adminSession.token)
      .put('/api/account/pin')
      .send({ currentPin: '000000', newPin: '918273' });
    expect(wrongCurrent.status).toBe(400);
    expect(wrongCurrent.body.message).toBe('Your current PIN is not correct.');

    expect(
      (await api(app, adminSession.token).put('/api/account/pin').send({ currentPin: '246810', newPin: '12' })).status,
    ).toBe(400);
    expect(
      (await api(app, adminSession.token).put('/api/account/pin').send({ currentPin: '246810', newPin: 'abcdef' })).status,
    ).toBe(400);
    const samePin = await api(app, adminSession.token)
      .put('/api/account/pin')
      .send({ currentPin: '246810', newPin: '246810' });
    expect(samePin.status).toBe(400);
    expect(samePin.body.message).toBe('Choose a PIN that is different from your current PIN.');

    const changed = await api(app, adminSession.token)
      .put('/api/account/pin')
      .send({ currentPin: '246810', newPin: '918273' });
    expect(changed.status).toBe(200);
    expect(changed.body.accessToken).toEqual(expect.any(String));
    expect(changed.body.user).toMatchObject({ id: admin.id, username: 'admin', role: 'ADMIN' });
    expect(JSON.stringify(changed.body)).not.toContain('918273');
    const newCookie = cookieFrom(changed);
    expect(newCookie).not.toBe(adminSession.cookie);
    expect(String(changed.headers['set-cookie'])).toContain('Path=/api/auth');

    // The new hash is Argon2id and neither PIN is stored in plain text.
    const stored = await db.query<{ pin_hash: string }>('SELECT pin_hash FROM users WHERE id = $1', [admin.id]);
    expect(stored.rows[0]!.pin_hash.startsWith('$argon2id$')).toBe(true);
    expect(stored.rows[0]!.pin_hash).not.toContain('918273');

    // The current device keeps working with its fresh tokens; the old access token and other sessions fail.
    expect((await api(app, changed.body.accessToken).get('/api/auth/me')).status).toBe(200);
    expect((await refresh(app, newCookie)).status).toBe(200);
    expect((await api(app, adminSession.token).get('/api/auth/me')).status).toBe(401);
    expect((await api(app, otherSession.token).get('/api/auth/me')).status).toBe(401);
    expect((await refresh(app, otherSession.cookie)).status).toBe(401);

    expect((await login(app, 'admin', '246810')).status).toBe(401);
    expect((await login(app, 'admin', '918273')).status).toBe(200);

    const logs = await db.query<{ action: string; metadata: string }>(
      'SELECT action, metadata::text AS metadata FROM audit_logs ORDER BY created_at ASC',
    );
    const pinLog = logs.rows.find((row) => row.action === 'account.pin_changed');
    expect(pinLog).toBeDefined();
    expect(pinLog!.metadata).not.toContain('918273');
    expect(pinLog!.metadata).not.toContain('246810');
    expect(pinLog!.metadata).not.toMatch(/\$argon2|pin_hash|accessToken|refreshToken/);
  });

  it('uploads, serves, replaces and removes a private profile photograph', async () => {
    const invalid = await api(app, adminSession.token)
      .post('/api/account/avatar')
      .attach('file', Buffer.from('not an image'), { filename: 'fake.png', contentType: 'image/png' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.message).toBe('Only JPEG, PNG and WebP photos are allowed.');

    const missing = await api(app, adminSession.token).post('/api/account/avatar');
    expect(missing.status).toBe(400);

    const uploaded = await api(app, adminSession.token)
      .post('/api/account/avatar')
      .attach('file', PNG_BYTES, { filename: 'me.png', contentType: 'image/png' });
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.avatarUrl).toMatch(/\/api\/avatars\/local\/[0-9a-f-]+\?expires=\d+&signature=/);
    expect(JSON.stringify(uploaded.body)).not.toContain('storage_path');

    const me = await api(app, adminSession.token).get('/api/auth/me');
    expect(me.body.user.avatarUrl).not.toBeNull();
    const accounts = await api(app, adminSession.token).get('/api/admin/users');
    expect(accounts.body.find((account: { id: string }) => account.id === admin.id).avatarUrl).not.toBeNull();

    const firstPath = localPathFromSignedUrl(uploaded.body.avatarUrl);
    const served = await request(app.getHttpServer()).get(firstPath);
    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toContain('image/png');

    // A tampered signature is rejected.
    const badSignature = await request(app.getHttpServer()).get(firstPath.replace(/signature=.*/, 'signature=nope'));
    expect(badSignature.status).toBe(404);

    const replaced = await api(app, adminSession.token)
      .post('/api/account/avatar')
      .attach('file', JPEG_BYTES, { filename: 'me.jpg', contentType: 'image/jpeg' });
    expect(replaced.status).toBe(201);
    expect(replaced.body.avatarUrl).not.toBe(uploaded.body.avatarUrl);
    expect((await request(app.getHttpServer()).get(localPathFromSignedUrl(replaced.body.avatarUrl))).status).toBe(200);
    expect((await request(app.getHttpServer()).get(firstPath)).status).toBe(404);

    const removed = await api(app, adminSession.token).delete('/api/account/avatar');
    expect(removed.status).toBe(200);
    expect(removed.body.avatarUrl).toBeNull();
    const afterRemove = await api(app, adminSession.token).get('/api/auth/me');
    expect(afterRemove.body.user.avatarUrl).toBeNull();
    expect((await request(app.getHttpServer()).get(localPathFromSignedUrl(replaced.body.avatarUrl))).status).toBe(404);

    const logs = await db.query<{ action: string; metadata: string }>(
      'SELECT action, metadata::text AS metadata FROM audit_logs ORDER BY created_at ASC',
    );
    expect(logs.rows.map((row) => row.action)).toEqual(
      expect.arrayContaining(['account.avatar_updated', 'account.avatar_removed']),
    );
    for (const row of logs.rows) expect(row.metadata).not.toMatch(/storage_path|avatars\/|signature=/);
  });
});
