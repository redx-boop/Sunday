import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DatabaseService } from '../src/database/database.service';
import {
  api,
  createTestApp,
  createUser,
  DEFAULT_PIN,
  JPEG_BYTES,
  localPathFromSignedUrl,
  PNG_BYTES,
  resetDatabase,
  resetCounter,
  signIn,
  uniqueIp,
  uploadImage,
  type CreatedUser,
  type Session,
} from './helpers';

function binaryParser(res: any, callback: (error: Error | null, body: Buffer) => void): void {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer | string) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
  res.on('error', (error: Error) => callback(error, Buffer.alloc(0)));
}

describe('Journal, uploads and reactions (e2e)', () => {
  let app: INestApplication;
  let db: DatabaseService;
  let admin: CreatedUser;
  let traveler: CreatedUser;
  let otherTraveler: CreatedUser;
  let viewer: CreatedUser;
  let adminSession: Session;
  let travelerSession: Session;
  let otherSession: Session;
  let viewerSession: Session;

  const basePost = {
    title: 'Harbour morning',
    content: 'We woke up early and watched the fishing boats come in.',
    category: 'travel',
  };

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
    admin = await createUser(app, { username: 'admin', role: 'ADMIN', pin: '246810' });
    traveler = await createUser(app, { username: 'maya', fullName: 'Maya Sunday', relationship: 'Daughter' });
    otherTraveler = await createUser(app, { username: 'liam', fullName: 'Liam Sunday', relationship: 'Son' });
    viewer = await createUser(app, {
      username: 'grandma',
      fullName: 'Grandma Ruth',
      relationship: 'Grandmother',
      role: 'FAMILY_VIEWER',
    });
    adminSession = await signIn(app, 'admin', '246810');
    travelerSession = await signIn(app, 'maya', DEFAULT_PIN);
    otherSession = await signIn(app, 'liam', DEFAULT_PIN);
    viewerSession = await signIn(app, 'grandma', DEFAULT_PIN);
  });

  async function publish(session: Session, overrides: Record<string, unknown> = {}) {
    return api(app, session.token)
      .post('/api/posts')
      .send({ ...basePost, ...overrides });
  }

  async function setCreatedAt(postId: string, iso: string): Promise<void> {
    await db.query('UPDATE posts SET created_at = $2 WHERE id = $1', [postId, iso]);
  }

  function fetchSigned(url: string) {
    return request(app.getHttpServer())
      .get(localPathFromSignedUrl(url))
      .set('X-Forwarded-For', uniqueIp())
      .buffer(true)
      .parse(binaryParser as any);
  }

  it('requires authentication for the journal and lets viewers read it', async () => {
    const anonymous = await request(app.getHttpServer()).get('/api/posts');
    expect(anonymous.status).toBe(401);

    const asViewer = await api(app, viewerSession.token).get('/api/posts');
    expect(asViewer.status).toBe(200);
    expect(asViewer.body).toEqual({ items: [], nextCursor: null });
  });

  it('assigns the author from the session and rejects attempts to spoof another author', async () => {
    const spoofed = await api(app, travelerSession.token)
      .post('/api/posts')
      .send({ ...basePost, authorId: admin.id });

    expect(spoofed.status).toBe(400);
    const messages = Array.isArray(spoofed.body.message) ? spoofed.body.message.join(' ') : String(spoofed.body.message);
    expect(messages).toContain('authorId');
    expect((await api(app, travelerSession.token).get('/api/posts')).body.items).toHaveLength(0);

    const created = await publish(travelerSession);
    expect(created.status).toBe(201);
    expect(created.body.author).toMatchObject({
      id: traveler.id,
      fullName: 'Maya Sunday',
      relationship: 'Daughter',
      role: 'TRAVELER',
    });
    expect(created.body).toMatchObject({
      title: basePost.title,
      content: basePost.content,
      category: 'travel',
      images: [],
    });
    expect(created.body.reactions.mine).toBeNull();
    expect(created.body.reactions.summary).toHaveLength(6);
    expect(created.body.reactions.summary.every((item: { count: number }) => item.count === 0)).toBe(true);

    const stored = await db.query<{ author_id: string }>('SELECT author_id FROM posts WHERE id = $1', [created.body.id]);
    expect(stored.rows[0]!.author_id).toBe(traveler.id);

    const asViewer = await api(app, viewerSession.token).get('/api/posts');
    expect(asViewer.status).toBe(200);
    expect(asViewer.body.items).toHaveLength(1);
    expect(asViewer.body.items[0].author.id).toBe(traveler.id);
  });

  it('blocks viewers from publishing or uploading', async () => {
    const create = await publish(viewerSession);
    expect(create.status).toBe(403);
    expect(create.body.message).toBe('You do not have permission to do that.');

    const upload = await uploadImage(app, viewerSession.token);
    expect(upload.status).toBe(403);
  });

  it('enforces ownership for edit and delete, while an admin can moderate any entry', async () => {
    const created = await publish(travelerSession);
    const id = created.body.id;

    const otherEdit = await api(app, otherSession.token).patch(`/api/posts/${id}`).send({ title: 'Hijacked title' });
    expect(otherEdit.status).toBe(403);
    expect(otherEdit.body.message).toBe('You can only edit your own entries.');

    const otherDelete = await api(app, otherSession.token).delete(`/api/posts/${id}`);
    expect(otherDelete.status).toBe(403);
    expect(otherDelete.body.message).toBe('You can only delete your own entries.');

    const viewerEdit = await api(app, viewerSession.token).patch(`/api/posts/${id}`).send({ title: 'Hijacked title' });
    expect(viewerEdit.status).toBe(403);
    expect((await api(app, viewerSession.token).delete(`/api/posts/${id}`)).status).toBe(403);

    const ownEdit = await api(app, travelerSession.token)
      .patch(`/api/posts/${id}`)
      .send({ title: 'Harbour morning, take two', content: 'A calmer telling of the morning.', category: 'places' });
    expect(ownEdit.status).toBe(200);
    expect(ownEdit.body).toMatchObject({
      title: 'Harbour morning, take two',
      content: 'A calmer telling of the morning.',
      category: 'places',
    });
    expect(ownEdit.body.author.id).toBe(traveler.id);

    const adminEdit = await api(app, adminSession.token).patch(`/api/posts/${id}`).send({ title: 'Edited by admin' });
    expect(adminEdit.status).toBe(200);
    expect(adminEdit.body.title).toBe('Edited by admin');
    expect(adminEdit.body.author.id).toBe(traveler.id);

    const adminDelete = await api(app, adminSession.token).delete(`/api/posts/${id}`);
    expect(adminDelete.status).toBe(204);
    expect((await api(app, travelerSession.token).get(`/api/posts/${id}`)).status).toBe(404);
    expect((await api(app, adminSession.token).delete(`/api/posts/${id}`)).status).toBe(404);

    const second = await publish(travelerSession);
    expect((await api(app, travelerSession.token).delete(`/api/posts/${second.body.id}`)).status).toBe(204);
    expect((await api(app, adminSession.token).patch('/api/posts/00000000-0000-4000-8000-000000000000').send({ title: 'Missing' })).status).toBe(404);
  });

  it('stops a demoted family viewer from editing or deleting their earlier entries', async () => {
    const created = await publish(travelerSession);
    const id = created.body.id;

    const demoted = await api(app, adminSession.token)
      .patch(`/api/admin/users/${traveler.id}`)
      .send({ role: 'FAMILY_VIEWER' });
    expect(demoted.status).toBe(200);

    const viewerAgain = await signIn(app, 'maya', DEFAULT_PIN);
    expect(viewerAgain.user.role).toBe('FAMILY_VIEWER');

    const edit = await api(app, viewerAgain.token).patch(`/api/posts/${id}`).send({ title: 'Should not work' });
    expect(edit.status).toBe(403);
    const remove = await api(app, viewerAgain.token).delete(`/api/posts/${id}`);
    expect(remove.status).toBe(403);
    expect((await api(app, viewerAgain.token).get(`/api/posts/${id}`)).status).toBe(200);
  });

  it('validates post input', async () => {
    const cases: Record<string, unknown>[] = [
      { title: 'A' },
      { title: 'x'.repeat(121) },
      { content: '   ' },
      { category: 'gardening' },
      { imageIds: Array.from({ length: 7 }, () => '00000000-0000-4000-8000-000000000000') },
      { imageIds: ['not-a-uuid'] },
      { isAdmin: true },
    ];
    for (const overrides of cases) {
      const response = await publish(travelerSession, overrides);
      expect(response.status).toBe(400);
    }
  });

  it('paginates newest first with a stable cursor and filters by subject, author and date', async () => {
    const travellerPostIds: string[] = [];
    const specs: { session: Session; category: string; date: string }[] = [
      { session: travelerSession, category: 'travel', date: '2026-01-01T10:00:00.000Z' },
      { session: otherSession, category: 'food', date: '2026-01-02T10:00:00.000Z' },
      { session: otherSession, category: 'travel', date: '2026-01-03T10:00:00.000Z' },
      { session: travelerSession, category: 'memories', date: '2026-01-04T10:00:00.000Z' },
      { session: travelerSession, category: 'travel', date: '2026-01-05T10:00:00.000Z' },
      { session: travelerSession, category: 'food', date: '2026-01-06T10:00:00.000Z' },
    ];
    for (const spec of specs) {
      const created = await publish(spec.session, { category: spec.category, title: `Entry ${spec.date.slice(0, 10)}` });
      expect(created.status).toBe(201);
      await setCreatedAt(created.body.id, spec.date);
      travellerPostIds.push(created.body.id);
    }

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const query: Record<string, string | number> = { limit: 2 };
      if (cursor) query.cursor = cursor;
      const page = await api(app, viewerSession.token).get('/api/posts').query(query);
      expect(page.status).toBe(200);
      seen.push(...page.body.items.map((item: { id: string }) => item.id));
      cursor = page.body.nextCursor;
      pages += 1;
      expect(pages).toBeLessThanOrEqual(5);
    } while (cursor);

    expect(pages).toBe(3);
    expect(seen).toEqual([...travellerPostIds].reverse());
    expect(new Set(seen).size).toBe(6);

    const travel = await api(app, viewerSession.token).get('/api/posts').query({ category: 'travel' });
    expect(travel.body.items.map((item: { id: string }) => item.id)).toEqual([
      travellerPostIds[4],
      travellerPostIds[2],
      travellerPostIds[0],
    ]);

    const byAuthor = await api(app, viewerSession.token).get('/api/posts').query({ authorId: otherTraveler.id });
    expect(byAuthor.body.items.map((item: { id: string }) => item.id)).toEqual([travellerPostIds[2], travellerPostIds[1]]);

    const byBoth = await api(app, viewerSession.token)
      .get('/api/posts')
      .query({ authorId: otherTraveler.id, category: 'food' });
    expect(byBoth.body.items.map((item: { id: string }) => item.id)).toEqual([travellerPostIds[1]]);

    const byDate = await api(app, viewerSession.token)
      .get('/api/posts')
      .query({ from: '2026-01-03T00:00:00.000Z', to: '2026-01-04T23:59:59.999Z' });
    expect(byDate.body.items.map((item: { id: string }) => item.id)).toEqual([travellerPostIds[3], travellerPostIds[2]]);

    expect((await api(app, viewerSession.token).get('/api/posts').query({ cursor: 'broken-cursor' })).status).toBe(400);
    expect((await api(app, viewerSession.token).get('/api/posts').query({ category: 'gardening' })).status).toBe(400);
    expect((await api(app, viewerSession.token).get('/api/posts').query({ limit: 21 })).status).toBe(400);
    expect(
      (
        await api(app, viewerSession.token)
          .get('/api/posts')
          .query({ from: '2026-02-01T00:00:00.000Z', to: '2026-01-01T00:00:00.000Z' })
      ).status,
    ).toBe(400);

    const stats = await api(app, viewerSession.token).get('/api/posts/stats');
    expect(stats.status).toBe(200);
    expect(stats.body).toMatchObject({ totalPosts: 6, totalPhotos: 0, storytellers: 2 });
    expect(stats.body.categories).toEqual([
      { category: 'travel', count: 3 },
      { category: 'food', count: 2 },
      { category: 'activities', count: 0 },
      { category: 'funny', count: 0 },
      { category: 'places', count: 0 },
      { category: 'memories', count: 1 },
    ]);
    expect(stats.body.authors).toEqual([
      { id: otherTraveler.id, fullName: 'Liam Sunday', relationship: 'Son', postCount: 2, avatarUrl: null },
      { id: traveler.id, fullName: 'Maya Sunday', relationship: 'Daughter', postCount: 4, avatarUrl: null },
    ]);

    const filters = await api(app, viewerSession.token).get('/api/posts/filters');
    expect(filters.status).toBe(200);
    expect(filters.body.authors).toHaveLength(2);
    expect(Object.keys(filters.body.authors[0]).sort()).toEqual(['avatarUrl', 'fullName', 'id', 'postCount', 'relationship']);
  });

  it('uploads private photos through signed URLs and rejects invalid or oversized files', async () => {
    const uploaded = await uploadImage(app, travelerSession.token);
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.id).toEqual(expect.any(String));
    expect(uploaded.body.url).toContain('/api/uploads/local/');

    const content = await fetchSigned(uploaded.body.url);
    expect(content.status).toBe(200);
    expect(content.headers['content-type']).toContain('image/png');
    expect(content.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(content.body as Buffer, PNG_BYTES)).toBe(0);

    const parsed = new URL(uploaded.body.url);
    parsed.searchParams.set('signature', `${parsed.searchParams.get('signature')!.slice(0, -1)}x`);
    const tampered = await request(app.getHttpServer())
      .get(`${parsed.pathname}${parsed.search}`)
      .set('X-Forwarded-For', uniqueIp());
    expect(tampered.status).toBe(404);

    const disguised = await api(app, travelerSession.token)
      .post('/api/uploads/images')
      .attach('file', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), {
        filename: 'photo.png',
        contentType: 'image/png',
      });
    expect(disguised.status).toBe(400);
    expect(disguised.body.message).toBe('Only JPEG, PNG and WebP photos are allowed.');

    const jpeg = await uploadImage(app, travelerSession.token, JPEG_BYTES, 'photo.jpg', 'image/jpeg');
    expect(jpeg.status).toBe(201);
    const jpegContent = await fetchSigned(jpeg.body.url);
    expect(jpegContent.headers['content-type']).toContain('image/jpeg');

    const oversized = Buffer.concat([PNG_BYTES.subarray(0, 8), Buffer.alloc(8 * 1024 * 1024 + 16, 1)]);
    const tooBig = await uploadImage(app, travelerSession.token, oversized);
    expect(tooBig.status).toBe(413);

    const missing = await api(app, travelerSession.token).post('/api/uploads/images');
    expect(missing.status).toBe(400);

    expect((await api(app, viewerSession.token).delete(`/api/uploads/images/${uploaded.body.id}`)).status).toBe(403);
  });

  it('attaches, removes and deletes photos while keeping storage consistent', async () => {
    const imageA = await uploadImage(app, travelerSession.token);
    const imageB = await uploadImage(app, travelerSession.token, JPEG_BYTES, 'b.jpg', 'image/jpeg');

    const created = await publish(travelerSession, { imageIds: [imageA.body.id, imageB.body.id] });
    expect(created.status).toBe(201);
    expect(created.body.images.map((image: { id: string }) => image.id)).toEqual([imageA.body.id, imageB.body.id]);
    expect(created.body.images[0].url).toContain('/api/uploads/local/');
    const postId = created.body.id;

    // An attached photo cannot be reused by its owner or anyone else.
    expect((await publish(travelerSession, { imageIds: [imageA.body.id] })).status).toBe(400);
    expect((await publish(otherSession, { imageIds: [imageA.body.id] })).status).toBe(400);

    // Another member's pending upload cannot be attached, edited or deleted.
    const imageOther = await uploadImage(app, otherSession.token);
    expect((await publish(travelerSession, { imageIds: [imageOther.body.id] })).status).toBe(400);
    expect((await api(app, travelerSession.token).delete(`/api/uploads/images/${imageOther.body.id}`)).status).toBe(403);
    const pendingDelete = await api(app, otherSession.token).delete(`/api/uploads/images/${imageOther.body.id}`);
    expect(pendingDelete.status).toBe(204);
    expect((await fetchSigned(imageOther.body.url)).status).toBe(404);

    // Removing a photo during an edit deletes its metadata and stored file.
    const removed = await api(app, travelerSession.token).patch(`/api/posts/${postId}`).send({ imageIds: [imageA.body.id] });
    expect(removed.status).toBe(200);
    expect(removed.body.images.map((image: { id: string }) => image.id)).toEqual([imageA.body.id]);
    expect((await fetchSigned(imageB.body.url)).status).toBe(404);
    expect((await fetchSigned(imageA.body.url)).status).toBe(200);

    // An admin may add their own pending photo to someone else's entry.
    const imageAdmin = await uploadImage(app, adminSession.token);
    const adminEdit = await api(app, adminSession.token)
      .patch(`/api/posts/${postId}`)
      .send({ imageIds: [imageAdmin.body.id, imageA.body.id] });
    expect(adminEdit.status).toBe(200);
    expect(adminEdit.body.images.map((image: { id: string }) => image.id)).toEqual([imageAdmin.body.id, imageA.body.id]);

    // Another member cannot inject an existing image from this entry or any other.
    const imageStray = await uploadImage(app, otherSession.token);
    const strayAttach = await api(app, otherSession.token)
      .patch(`/api/posts/${postId}`)
      .send({ imageIds: [imageStray.body.id, imageA.body.id] });
    expect(strayAttach.status).toBe(403);

    // Clearing the photo list leaves the entry without images.
    const cleared = await api(app, travelerSession.token).patch(`/api/posts/${postId}`).send({ imageIds: [] });
    expect(cleared.status).toBe(200);
    expect(cleared.body.images).toEqual([]);

    // Deleting the entry removes attached files from storage.
    const imageForDelete = await uploadImage(app, travelerSession.token);
    const toDelete = await publish(travelerSession, { imageIds: [imageForDelete.body.id] });
    expect((await fetchSigned(imageForDelete.body.url)).status).toBe(200);
    expect((await api(app, travelerSession.token).delete(`/api/posts/${toDelete.body.id}`)).status).toBe(204);
    expect((await fetchSigned(imageForDelete.body.url)).status).toBe(404);

    const stats = await api(app, viewerSession.token).get('/api/posts/stats');
    expect(stats.body.totalPhotos).toBe(0);
  });

  it('supports one reaction per person per entry: add, change and remove', async () => {
    const created = await publish(travelerSession);
    const postId = created.body.id;
    const reactionPath = `/api/posts/${postId}/reaction`;

    const heart = await api(app, viewerSession.token).put(reactionPath).send({ emoji: '❤️' });
    expect(heart.status).toBe(200);
    expect(heart.body.mine).toBe('❤️');
    expect(heart.body.summary.find((item: { emoji: string }) => item.emoji === '❤️').count).toBe(1);

    const heartAgain = await api(app, viewerSession.token).put(reactionPath).send({ emoji: '❤️' });
    expect(heartAgain.body.summary.find((item: { emoji: string }) => item.emoji === '❤️').count).toBe(1);
    const rowsAfterRepeat = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM reactions WHERE post_id = $1 AND user_id = $2',
      [postId, viewer.id],
    );
    expect(rowsAfterRepeat.rows[0]!.count).toBe(1);

    const changed = await api(app, viewerSession.token).put(reactionPath).send({ emoji: '😂' });
    expect(changed.status).toBe(200);
    expect(changed.body.mine).toBe('😂');
    expect(changed.body.summary.find((item: { emoji: string }) => item.emoji === '❤️').count).toBe(0);
    expect(changed.body.summary.find((item: { emoji: string }) => item.emoji === '😂').count).toBe(1);

    const secondPerson = await api(app, travelerSession.token).put(reactionPath).send({ emoji: '❤️' });
    expect(secondPerson.status).toBe(200);
    expect(secondPerson.body.mine).toBe('❤️');
    expect(secondPerson.body.summary.find((item: { emoji: string }) => item.emoji === '❤️').count).toBe(1);
    expect(secondPerson.body.summary.find((item: { emoji: string }) => item.emoji === '😂').count).toBe(1);

    const feedForViewer = await api(app, viewerSession.token).get('/api/posts');
    expect(feedForViewer.body.items[0].reactions.mine).toBe('😂');
    expect(feedForViewer.body.items[0].reactions.summary.find((item: { emoji: string }) => item.emoji === '❤️').count).toBe(1);
    expect(feedForViewer.body.items[0].reactions.summary.find((item: { emoji: string }) => item.emoji === '😂').count).toBe(1);

    const removed = await api(app, viewerSession.token).delete(reactionPath);
    expect(removed.status).toBe(200);
    expect(removed.body.mine).toBeNull();
    expect(removed.body.summary.find((item: { emoji: string }) => item.emoji === '😂').count).toBe(0);
    expect(removed.body.summary.find((item: { emoji: string }) => item.emoji === '❤️').count).toBe(1);

    expect((await api(app, viewerSession.token).put(reactionPath).send({ emoji: '💩' })).status).toBe(400);
    expect(
      (await api(app, viewerSession.token).put('/api/posts/00000000-0000-4000-8000-000000000000/reaction').send({ emoji: '❤️' }))
        .status,
    ).toBe(404);

    const anonymous = await request(app.getHttpServer())
      .put(`/api/posts/${postId}/reaction`)
      .send({ emoji: '❤️' });
    expect(anonymous.status).toBe(401);
  });
});
