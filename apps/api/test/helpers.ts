import { type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import type { Role } from '../src/common/domain';
import { DatabaseService } from '../src/database/database.service';
import { runMigrations } from '../src/database/migrate';
import { PinService } from '../src/users/pin.service';

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://stj:stj_test_password@localhost:5433/stj_test';

export const DEFAULT_PIN = '2468';

let ipCounter = 0;
let userCounter = 0;
const hashCache = new Map<string, string>();

export function uniqueIp(): string {
  ipCounter += 1;
  return `10.${(ipCounter >> 16) & 0xff}.${(ipCounter >> 8) & 0xff}.${ipCounter & 0xff}`;
}

export function resetCounter(): void {
  userCounter = 0;
}

export async function createTestApp(): Promise<INestApplication> {
  await runMigrations(TEST_DATABASE_URL, {
    ssl: false,
    logger: { info: () => undefined, error: () => undefined },
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  configureApp(app, app.get(ConfigService));
  await app.init();
  return app;
}

export async function resetDatabase(app: INestApplication): Promise<void> {
  const db = app.get(DatabaseService);
  await db.query(
    `TRUNCATE TABLE audit_logs, notifications, poll_votes, polls, announcements, trip_events,
       gallery_album_photos, gallery_albums, comment_likes, comments, reactions, post_images,
       posts, refresh_tokens, user_avatars, users RESTART IDENTITY CASCADE`,
  );
}

async function hashPin(pin: string): Promise<string> {
  const cached = hashCache.get(pin);
  if (cached) return cached;
  const hash = await new PinService().hash(pin);
  hashCache.set(pin, hash);
  return hash;
}

export interface CreateUserOptions {
  fullName?: string;
  username?: string;
  relationship?: string;
  role?: Role;
  pin?: string;
  isActive?: boolean;
}

export interface CreatedUser {
  id: string;
  fullName: string;
  username: string;
  relationship: string;
  role: Role;
  pin: string;
  pinHash: string;
}

export async function createUser(app: INestApplication, options: CreateUserOptions = {}): Promise<CreatedUser> {
  userCounter += 1;
  const pin = options.pin ?? DEFAULT_PIN;
  const pinHash = await hashPin(pin);
  const username = options.username ?? `user${userCounter}`;
  const fullName = options.fullName ?? `Test Member ${userCounter}`;
  const relationship = options.relationship ?? 'Family';
  const role = options.role ?? 'TRAVELER';

  const db = app.get(DatabaseService);
  const result = await db.query<{ id: string }>(
    `INSERT INTO users (full_name, username, relationship, role, pin_hash, is_active)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [fullName, username, relationship, role, pinHash, options.isActive ?? true],
  );

  return { id: result.rows[0]!.id, fullName, username, relationship, role, pin, pinHash };
}

export function login(app: INestApplication, username: string, pin: string, ip = uniqueIp()) {
  return request(app.getHttpServer())
    .post('/api/auth/login')
    .set('X-Forwarded-For', ip)
    .send({ username, pin });
}

export interface Session {
  token: string;
  cookie: string;
  user: { id: string; fullName: string; username: string; role: Role };
}

export function cookieFrom(response: request.Response): string {
  const header = response.headers['set-cookie'];
  const cookies = Array.isArray(header) ? header : header ? [header] : [];
  const refresh = cookies.find((cookie: string) => cookie.startsWith('stj_refresh='));
  if (!refresh) throw new Error('Refresh cookie was not set');
  return refresh.split(';')[0]!;
}

export async function signIn(app: INestApplication, username: string, pin: string): Promise<Session> {
  const response = await login(app, username, pin);
  if (response.status !== 200) {
    throw new Error(`Expected login to succeed for ${username}, got ${response.status}: ${JSON.stringify(response.body)}`);
  }
  return { token: response.body.accessToken, cookie: cookieFrom(response), user: response.body.user };
}

export function bearer(requestBuilder: request.Test, token?: string): request.Test {
  return token ? requestBuilder.set('Authorization', `Bearer ${token}`) : requestBuilder;
}

export function api(app: INestApplication, token?: string) {
  const server = app.getHttpServer();
  return {
    get: (path: string) => bearer(request(server).get(path).set('X-Forwarded-For', uniqueIp()), token),
    post: (path: string) => bearer(request(server).post(path).set('X-Forwarded-For', uniqueIp()), token),
    patch: (path: string) => bearer(request(server).patch(path).set('X-Forwarded-For', uniqueIp()), token),
    put: (path: string) => bearer(request(server).put(path).set('X-Forwarded-For', uniqueIp()), token),
    delete: (path: string) => bearer(request(server).delete(path).set('X-Forwarded-For', uniqueIp()), token),
  };
}

export function refresh(app: INestApplication, cookie: string) {
  return request(app.getHttpServer())
    .post('/api/auth/refresh')
    .set('X-Forwarded-For', uniqueIp())
    .set('Cookie', cookie);
}

export const PNG_BYTES = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('sunday-trip-journal-test-image'),
]);

export const JPEG_BYTES = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.from('sunday-trip-journal-test-jpeg'),
]);

export function uploadImage(
  app: INestApplication,
  token: string,
  bytes: Buffer = PNG_BYTES,
  filename = 'photo.png',
  contentType = 'image/png',
) {
  return api(app, token).post('/api/uploads/images').attach('file', bytes, { filename, contentType });
}

export function localPathFromSignedUrl(signedUrl: string): string {
  const parsed = new URL(signedUrl);
  return `${parsed.pathname}${parsed.search}`;
}
