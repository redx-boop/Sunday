import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DatabaseService } from '../src/database/database.service';
import {
  api,
  createTestApp,
  createUser,
  DEFAULT_PIN,
  resetDatabase,
  resetCounter,
  signIn,
  uploadImage,
  type CreatedUser,
  type Session,
} from './helpers';

describe('Family features (e2e)', () => {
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

  const futureIso = (offsetMs = 3_600_000) => new Date(Date.now() + offsetMs).toISOString();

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
    admin = await createUser(app, { username: 'admin', fullName: 'Sunday Admin', relationship: 'Trip organizer', role: 'ADMIN', pin: '246810' });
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

  async function publish(session: Session, overrides: Record<string, unknown> = {}): Promise<string> {
    const response = await api(app, session.token)
      .post('/api/posts')
      .send({ ...basePost, ...overrides });
    expect(response.status).toBe(201);
    return response.body.id as string;
  }

  async function comment(session: Session, postId: string, body: string, parentId?: string) {
    return api(app, session.token)
      .post(`/api/posts/${postId}/comments`)
      .send(parentId ? { body, parentId } : { body });
  }

  async function createPoll(session: Session, overrides: Record<string, unknown> = {}) {
    return api(app, session.token)
      .post('/api/polls')
      .send({
        question: 'Where should we eat on the last night?',
        options: ['Harbour grill', 'Pasta place', 'Picnic on the beach'],
        ...overrides,
      });
  }

  describe('comments and replies', () => {
    it('lets a family viewer comment but not publish entries, and validates comment input', async () => {
      const postId = await publish(travelerSession);

      const viewerPublish = await api(app, viewerSession.token).post('/api/posts').send(basePost);
      expect(viewerPublish.status).toBe(403);

      const created = await comment(viewerSession, postId, '  That sunrise was worth the early alarm.  ');
      expect(created.status).toBe(201);
      expect(created.body).toMatchObject({
        postId,
        parentId: null,
        body: 'That sunrise was worth the early alarm.',
        author: { id: viewer.id, fullName: 'Grandma Ruth', relationship: 'Grandmother', role: 'FAMILY_VIEWER' },
        likeCount: 0,
        likedByMe: false,
        replies: [],
      });
      expect(created.body.createdAt).toEqual(expect.any(String));
      expect(created.body.updatedAt).toEqual(expect.any(String));

      expect((await comment(viewerSession, postId, '   ')).status).toBe(400);
      expect((await comment(viewerSession, postId, '')).status).toBe(400);
      expect((await comment(viewerSession, postId, 'x'.repeat(3001))).status).toBe(400);
      expect((await comment(viewerSession, postId, 'x'.repeat(3000))).status).toBe(201);
      expect((await comment(viewerSession, postId, 'Fine', 'not-a-uuid')).status).toBe(400);
      expect(
        (await comment(viewerSession, postId, 'Fine', '00000000-0000-4000-8000-000000000000')).status,
      ).toBe(404);
      expect((await comment(viewerSession, '00000000-0000-4000-8000-000000000000', 'Hello')).status).toBe(404);
      expect(
        (await api(app, viewerSession.token).post(`/api/posts/${postId}/comments`).send({ body: 'Hi', authorId: admin.id }))
          .status,
      ).toBe(400);

      const anonymous = await request(app.getHttpServer()).post(`/api/posts/${postId}/comments`).send({ body: 'Hi' });
      expect(anonymous.status).toBe(401);
      expect((await request(app.getHttpServer()).get(`/api/posts/${postId}/comments`)).status).toBe(401);

      // The feed carries the comment count so the client does not need extra requests.
      const feed = await api(app, viewerSession.token).get('/api/posts');
      expect(feed.body.items[0].commentCount).toBe(2);

      // Every role can comment.
      const travelerComment = await comment(travelerSession, postId, 'Agreed!');
      expect(travelerComment.status).toBe(201);
      const adminComment = await comment(adminSession, postId, 'Lovely memory.');
      expect(adminComment.status).toBe(201);
    });

    it('enforces comment ownership for edits and deletes while admins can moderate any comment', async () => {
      const postId = await publish(travelerSession);
      const own = await comment(travelerSession, postId, 'First draft');
      const commentId = own.body.id as string;

      const otherEdit = await api(app, otherSession.token).patch(`/api/comments/${commentId}`).send({ body: 'Hijacked' });
      expect(otherEdit.status).toBe(403);
      expect(otherEdit.body.message).toBe('You can only edit your own comments.');

      const adminEdit = await api(app, adminSession.token).patch(`/api/comments/${commentId}`).send({ body: 'Admin edit' });
      expect(adminEdit.status).toBe(403);

      const ownEdit = await api(app, travelerSession.token).patch(`/api/comments/${commentId}`).send({ body: 'Second draft' });
      expect(ownEdit.status).toBe(200);
      expect(ownEdit.body.body).toBe('Second draft');
      expect(ownEdit.body.author.id).toBe(traveler.id);
      expect((await api(app, travelerSession.token).patch(`/api/comments/${commentId}`).send({ body: '  ' })).status).toBe(400);
      expect(
        (await api(app, travelerSession.token).patch(`/api/comments/${commentId}`).send({ body: 'x'.repeat(3001) })).status,
      ).toBe(400);
      expect(
        (await api(app, otherSession.token).delete(`/api/comments/${commentId}`)).status,
      ).toBe(403);
      expect((await api(app, viewerSession.token).delete(`/api/comments/${commentId}`)).status).toBe(403);

      const adminDelete = await api(app, adminSession.token).delete(`/api/comments/${commentId}`);
      expect(adminDelete.status).toBe(200);
      expect(adminDelete.body).toEqual({ postId, commentCount: 0 });

      const ownDeleteTarget = await comment(travelerSession, postId, 'To be removed');
      const ownDelete = await api(app, travelerSession.token).delete(`/api/comments/${ownDeleteTarget.body.id}`);
      expect(ownDelete.status).toBe(200);
      expect(ownDelete.body).toEqual({ postId, commentCount: 0 });

      expect((await api(app, adminSession.token).delete('/api/comments/00000000-0000-4000-8000-000000000000')).status).toBe(404);
      expect((await api(app, adminSession.token).patch('/api/comments/00000000-0000-4000-8000-000000000000').send({ body: 'Nope' })).status).toBe(404);
    });

    it('builds reply threads, keeps replies on the same entry and removes replies with their parent', async () => {
      const postA = await publish(travelerSession, { title: 'Entry A' });
      const postB = await publish(travelerSession, { title: 'Entry B' });

      const root = await comment(travelerSession, postA, 'Top level');
      const rootId = root.body.id as string;
      const reply = await comment(viewerSession, postA, 'A reply', rootId);
      expect(reply.status).toBe(201);
      expect(reply.body.parentId).toBe(rootId);

      // Replying to a reply keeps one flat thread under the root comment.
      const nested = await comment(otherSession, postA, 'A reply to the reply', reply.body.id);
      expect(nested.status).toBe(201);
      expect(nested.body.parentId).toBe(rootId);

      const crossPost = await comment(viewerSession, postB, 'Wrong entry', rootId);
      expect(crossPost.status).toBe(400);
      expect(crossPost.body.message).toBe('Replies must belong to the same entry as their parent comment.');

      const list = await api(app, viewerSession.token).get(`/api/posts/${postA}/comments`);
      expect(list.status).toBe(200);
      expect(list.body.items).toHaveLength(1);
      expect(list.body.items[0].id).toBe(rootId);
      expect(list.body.items[0].replies.map((item: { body: string }) => item.body)).toEqual([
        'A reply',
        'A reply to the reply',
      ]);
      expect(list.body.items[0].replies[0].replies).toEqual([]);

      const countOnPostB = await api(app, viewerSession.token).get(`/api/posts/${postB}`);
      expect(countOnPostB.body.commentCount).toBe(0);
      const countOnPostA = await api(app, viewerSession.token).get(`/api/posts/${postA}`);
      expect(countOnPostA.body.commentCount).toBe(3);

      // Deleting the root removes its replies too.
      const removed = await api(app, travelerSession.token).delete(`/api/comments/${rootId}`);
      expect(removed.status).toBe(200);
      expect(removed.body).toEqual({ postId: postA, commentCount: 0 });
      const remaining = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM comments WHERE post_id = $1', [
        postA,
      ]);
      expect(remaining.rows[0]!.count).toBe(0);
      expect((await api(app, viewerSession.token).get(`/api/posts/${postA}/comments`)).body).toEqual({
        items: [],
        nextCursor: null,
      });
    });

    it('paginates top-level comments and includes the viewer like state', async () => {
      const postId = await publish(travelerSession);
      const ids: string[] = [];
      for (let index = 0; index < 3; index += 1) {
        const created = await comment(travelerSession, postId, `Comment ${index + 1}`);
        ids.push(created.body.id);
        await db.query(`UPDATE comments SET created_at = $2 WHERE id = $1`, [
          created.body.id,
          new Date(Date.UTC(2026, 0, 1, 10, index)).toISOString(),
        ]);
      }

      const pageOne = await api(app, viewerSession.token).get(`/api/posts/${postId}/comments`).query({ limit: 2 });
      expect(pageOne.status).toBe(200);
      expect(pageOne.body.items.map((item: { id: string }) => item.id)).toEqual([ids[0], ids[1]]);
      expect(pageOne.body.nextCursor).toEqual(expect.any(String));
      const pageTwo = await api(app, viewerSession.token)
        .get(`/api/posts/${postId}/comments`)
        .query({ limit: 2, cursor: pageOne.body.nextCursor });
      expect(pageTwo.body.items.map((item: { id: string }) => item.id)).toEqual([ids[2]]);
      expect(pageTwo.body.nextCursor).toBeNull();
      expect((await api(app, viewerSession.token).get(`/api/posts/${postId}/comments`).query({ limit: 51 })).status).toBe(400);
      expect((await api(app, viewerSession.token).get(`/api/posts/${postId}/comments`).query({ cursor: 'broken' })).status).toBe(400);
    });

    it('allows one like per person per comment and lets any role like or unlike', async () => {
      const postId = await publish(travelerSession);
      const created = await comment(travelerSession, postId, 'Like this one');
      const commentId = created.body.id as string;
      const likePath = `/api/comments/${commentId}/like`;

      const viewerLike = await api(app, viewerSession.token).put(likePath);
      expect(viewerLike.status).toBe(200);
      expect(viewerLike.body).toEqual({ likeCount: 1, likedByMe: true });

      // Repeating the like does not create a duplicate.
      const repeat = await api(app, viewerSession.token).put(likePath);
      expect(repeat.status).toBe(200);
      expect(repeat.body).toEqual({ likeCount: 1, likedByMe: true });
      const rows = await db.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM comment_likes WHERE comment_id = $1 AND user_id = $2',
        [commentId, viewer.id],
      );
      expect(rows.rows[0]!.count).toBe(1);

      const otherLike = await api(app, otherSession.token).put(likePath);
      expect(otherLike.body).toEqual({ likeCount: 2, likedByMe: true });
      const adminLike = await api(app, adminSession.token).put(likePath);
      expect(adminLike.body).toEqual({ likeCount: 3, likedByMe: true });

      const listForViewer = await api(app, viewerSession.token).get(`/api/posts/${postId}/comments`);
      expect(listForViewer.body.items[0]).toMatchObject({ likeCount: 3, likedByMe: true });
      const listForTraveler = await api(app, travelerSession.token).get(`/api/posts/${postId}/comments`);
      expect(listForTraveler.body.items[0]).toMatchObject({ likeCount: 3, likedByMe: false });

      const unlike = await api(app, viewerSession.token).delete(likePath);
      expect(unlike.status).toBe(200);
      expect(unlike.body).toEqual({ likeCount: 2, likedByMe: false });
      const unlikeAgain = await api(app, viewerSession.token).delete(likePath);
      expect(unlikeAgain.body).toEqual({ likeCount: 2, likedByMe: false });

      expect((await api(app, viewerSession.token).put('/api/comments/00000000-0000-4000-8000-000000000000/like')).status).toBe(404);
      expect((await api(app, viewerSession.token).delete('/api/comments/00000000-0000-4000-8000-000000000000/like')).status).toBe(404);
    });
  });

  describe('notifications and announcements', () => {
    it('notifies about comments, replies and reactions, but never about your own actions', async () => {
      const postId = await publish(travelerSession);

      const viewerComment = await comment(viewerSession, postId, 'Grandma says hello from home.');
      expect(viewerComment.status).toBe(201);
      let mayaNotifications = await api(app, travelerSession.token).get('/api/notifications');
      expect(mayaNotifications.status).toBe(200);
      expect(mayaNotifications.body.unreadCount).toBe(1);
      expect(mayaNotifications.body.items[0]).toMatchObject({
        type: 'COMMENT_ON_POST',
        readAt: null,
        actor: { id: viewer.id, fullName: 'Grandma Ruth', relationship: 'Grandmother' },
        post: { id: postId, title: 'Harbour morning' },
        commentPreview: 'Grandma says hello from home.',
        announcement: null,
      });

      // The author commenting on their own entry does not create a notice.
      await comment(travelerSession, postId, 'Thank you!');
      mayaNotifications = await api(app, travelerSession.token).get('/api/notifications');
      expect(mayaNotifications.body.unreadCount).toBe(1);

      // A reply notifies the parent comment author, not the post author.
      const reply = await comment(otherTravelerSession(), postId, 'Hello Grandma!', viewerComment.body.id);
      expect(reply.status).toBe(201);
      const viewerNotifications = await api(app, viewerSession.token).get('/api/notifications');
      expect(viewerNotifications.body.unreadCount).toBe(1);
      expect(viewerNotifications.body.items[0]).toMatchObject({ type: 'REPLY_TO_COMMENT', actor: { id: otherTraveler.id } });
      mayaNotifications = await api(app, travelerSession.token).get('/api/notifications');
      expect(mayaNotifications.body.unreadCount).toBe(1);

      // Replying to a reply notifies that reply's author.
      const nested = await comment(travelerSession, postId, 'Welcome aboard.', reply.body.id);
      expect(nested.status).toBe(201);
      const liamNotifications = await api(app, otherSession.token).get('/api/notifications');
      expect(liamNotifications.body.unreadCount).toBe(1);
      expect(liamNotifications.body.items[0]).toMatchObject({ type: 'REPLY_TO_COMMENT', actor: { id: traveler.id } });

      // A reaction notifies the post author once while unread.
      const reaction = await api(app, otherSession.token).put(`/api/posts/${postId}/reaction`).send({ emoji: '❤️' });
      expect(reaction.status).toBe(200);
      mayaNotifications = await api(app, travelerSession.token).get('/api/notifications');
      expect(mayaNotifications.body.unreadCount).toBe(2);
      const reactionNotice = mayaNotifications.body.items.find(
        (item: { type: string }) => item.type === 'REACTION_ON_POST',
      );
      expect(reactionNotice).toMatchObject({
        type: 'REACTION_ON_POST',
        actor: { id: otherTraveler.id, fullName: 'Liam Sunday' },
        post: { id: postId, title: 'Harbour morning' },
      });

      // Changing the reaction while the notice is unread does not add another one.
      await api(app, otherSession.token).put(`/api/posts/${postId}/reaction`).send({ emoji: '😂' });
      mayaNotifications = await api(app, travelerSession.token).get('/api/notifications');
      expect(mayaNotifications.body.unreadCount).toBe(2);

      // The author reacting to their own entry never notifies themselves.
      await api(app, travelerSession.token).put(`/api/posts/${postId}/reaction`).send({ emoji: '🎉' });
      mayaNotifications = await api(app, travelerSession.token).get('/api/notifications');
      expect(mayaNotifications.body.unreadCount).toBe(2);

      // Self notifications are also blocked by the database.
      const selfRows = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM notifications WHERE user_id = actor_id');
      expect(selfRows.rows[0]!.count).toBe(0);
    });

    it('keeps notifications private and supports mark-as-read and mark-all-as-read', async () => {
      const mayaPost = await publish(travelerSession);
      await comment(viewerSession, mayaPost, 'First note');
      await comment(otherSession, mayaPost, 'Second note');

      const liamPost = await publish(otherSession);
      await api(app, viewerSession.token).put(`/api/posts/${liamPost}/reaction`).send({ emoji: '👍' });

      const viewerList = await api(app, viewerSession.token).get('/api/notifications');
      expect(viewerList.status).toBe(200);
      expect(viewerList.body.items).toEqual([]);
      expect(viewerList.body.unreadCount).toBe(0);

      const mayaList = await api(app, travelerSession.token).get('/api/notifications');
      expect(mayaList.body.unreadCount).toBe(2);
      const noticeId = mayaList.body.items[0].id as string;

      // Another member's notice is invisible and cannot be marked read.
      const foreignRead = await api(app, viewerSession.token).patch(`/api/notifications/${noticeId}/read`);
      expect(foreignRead.status).toBe(404);
      expect((await api(app, viewerSession.token).patch('/api/notifications/00000000-0000-4000-8000-000000000000/read')).status).toBe(404);

      const readOne = await api(app, travelerSession.token).patch(`/api/notifications/${noticeId}/read`);
      expect(readOne.status).toBe(200);
      expect(readOne.body).toEqual({ unreadCount: 1 });
      const readAgain = await api(app, travelerSession.token).patch(`/api/notifications/${noticeId}/read`);
      expect(readAgain.body).toEqual({ unreadCount: 1 });

      const liamBefore = await api(app, otherSession.token).get('/api/notifications/unread-count');
      expect(liamBefore.body.unreadCount).toBe(1);

      const readAll = await api(app, travelerSession.token).post('/api/notifications/read-all');
      expect(readAll.status).toBe(200);
      expect(readAll.body).toEqual({ unreadCount: 0 });
      const afterAll = await api(app, travelerSession.token).get('/api/notifications');
      expect(afterAll.body.unreadCount).toBe(0);
      expect(afterAll.body.items.every((item: { readAt: string | null }) => item.readAt !== null)).toBe(true);

      // Reading your own notices does not touch anyone else's.
      expect((await api(app, otherSession.token).get('/api/notifications/unread-count')).body.unreadCount).toBe(1);

      // Pagination keeps pages small and stable.
      const pageOne = await api(app, travelerSession.token).get('/api/notifications').query({ limit: 1 });
      expect(pageOne.body.items).toHaveLength(1);
      expect(pageOne.body.nextCursor).toEqual(expect.any(String));
      const pageTwo = await api(app, travelerSession.token)
        .get('/api/notifications')
        .query({ limit: 1, cursor: pageOne.body.nextCursor });
      expect(pageTwo.body.items).toHaveLength(1);
      expect(pageTwo.body.items[0].id).not.toBe(pageOne.body.items[0].id);
      expect((await request(app.getHttpServer()).get('/api/notifications')).status).toBe(401);
      expect((await api(app, viewerSession.token).get('/api/notifications').query({ limit: 51 })).status).toBe(400);
    });

    it('lets only admins publish announcements and notifies every other active member', async () => {
      const disabled = await createUser(app, { username: 'inactive', role: 'FAMILY_VIEWER', isActive: false });

      expect(
        (await api(app, travelerSession.token).post('/api/announcements').send({ title: 'Packing list', body: 'Bring layers.' }))
          .status,
      ).toBe(403);
      expect(
        (await api(app, viewerSession.token).post('/api/announcements').send({ title: 'Packing list', body: 'Bring layers.' }))
          .status,
      ).toBe(403);

      const created = await api(app, adminSession.token)
        .post('/api/announcements')
        .send({ title: '  Early start tomorrow  ', body: 'We leave at 6:30 for the ferry.' });
      expect(created.status).toBe(201);
      expect(created.body).toMatchObject({
        title: 'Early start tomorrow',
        body: 'We leave at 6:30 for the ferry.',
        author: { id: admin.id, fullName: 'Sunday Admin' },
      });

      const rows = await db.query<{ user_id: string; type: string; announcement_id: string }>(
        'SELECT user_id, type, announcement_id FROM notifications WHERE announcement_id = $1',
        [created.body.id],
      );
      expect(rows.rows).toHaveLength(3);
      expect(rows.rows.map((row) => row.user_id).sort()).toEqual([traveler.id, otherTraveler.id, viewer.id].sort());
      expect(rows.rows.every((row) => row.type === 'ANNOUNCEMENT')).toBe(true);
      expect(rows.rows.some((row) => row.user_id === admin.id || row.user_id === disabled.id)).toBe(false);

      const viewerList = await api(app, viewerSession.token).get('/api/announcements');
      expect(viewerList.status).toBe(200);
      expect(viewerList.body.items[0]).toMatchObject({ title: 'Early start tomorrow' });

      const viewerNotice = await api(app, viewerSession.token).get('/api/notifications');
      expect(viewerNotice.body.items[0]).toMatchObject({
        type: 'ANNOUNCEMENT',
        actor: { id: admin.id },
        announcement: { id: created.body.id, title: 'Early start tomorrow' },
      });

      // Validation.
      for (const payload of [{ title: 'A', body: 'Hi' }, { title: 'Hi', body: '   ' }, { title: 'Hi', body: 'x'.repeat(2001) }, { title: 'Hi' }, { title: 'Hi', body: 'Hi', authorId: admin.id }]) {
        expect((await api(app, adminSession.token).post('/api/announcements').send(payload)).status).toBe(400);
      }

      expect((await api(app, travelerSession.token).delete(`/api/announcements/${created.body.id}`)).status).toBe(403);
      expect((await api(app, adminSession.token).delete(`/api/announcements/${created.body.id}`)).status).toBe(204);
      expect((await api(app, viewerSession.token).get('/api/announcements')).body.items).toEqual([]);
      expect((await api(app, adminSession.token).delete(`/api/announcements/${created.body.id}`)).status).toBe(404);
      const remaining = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM notifications');
      expect(remaining.rows[0]!.count).toBe(0);
    });
  });

  describe('family photo gallery', () => {
    async function setupPhotos() {
      const mayaPostId = await publish(travelerSession);
      const mayaImage = await uploadImage(app, travelerSession.token);
      const adminImage = await uploadImage(app, adminSession.token);
      expect(
        (await api(app, travelerSession.token).patch(`/api/posts/${mayaPostId}`).send({ imageIds: [mayaImage.body.id] }))
          .status,
      ).toBe(200);
      // An admin can add their own pending photo to Maya's entry.
      const attached = await api(app, adminSession.token)
        .patch(`/api/posts/${mayaPostId}`)
        .send({ imageIds: [mayaImage.body.id, adminImage.body.id] });
      expect(attached.status).toBe(200);

      const liamPostId = await publish(otherSession, { title: 'Liam entry' });
      const liamImage = await uploadImage(app, otherSession.token);
      expect(
        (await api(app, otherSession.token).patch(`/api/posts/${liamPostId}`).send({ imageIds: [liamImage.body.id] })).status,
      ).toBe(200);

      // A pending photo that is not attached to an entry must stay out of the gallery.
      const pending = await uploadImage(app, travelerSession.token);

      await db.query('UPDATE post_images SET created_at = $2 WHERE id = $1', [
        mayaImage.body.id,
        '2026-12-10T10:00:00.000Z',
      ]);
      await db.query('UPDATE post_images SET created_at = $2 WHERE id = $1', [
        adminImage.body.id,
        '2026-12-15T10:00:00.000Z',
      ]);
      await db.query('UPDATE post_images SET created_at = $2 WHERE id = $1', [
        liamImage.body.id,
        '2026-12-18T10:00:00.000Z',
      ]);

      return { mayaPostId, mayaImageId: mayaImage.body.id as string, adminImageId: adminImage.body.id as string, liamImageId: liamImage.body.id as string, pendingId: pending.body.id as string };
    }

    it('lets all roles browse attached photos with uploader and date filters', async () => {
      const { mayaImageId, adminImageId, liamImageId, pendingId } = await setupPhotos();

      const asViewer = await api(app, viewerSession.token).get('/api/gallery/photos');
      expect(asViewer.status).toBe(200);
      expect(asViewer.body.items.map((photo: { id: string }) => photo.id)).toEqual([
        liamImageId,
        adminImageId,
        mayaImageId,
      ]);
      expect(asViewer.body.items.some((photo: { id: string }) => photo.id === pendingId)).toBe(false);
      expect(asViewer.body.items[0]).toMatchObject({
        caption: null,
        uploader: { id: otherTraveler.id, fullName: 'Liam Sunday', relationship: 'Son' },
        post: { title: 'Liam entry' },
        albumIds: [],
      });
      expect(asViewer.body.items[0].url).toContain('/api/uploads/local/');

      const byUploader = await api(app, viewerSession.token)
        .get('/api/gallery/photos')
        .query({ uploaderId: admin.id });
      expect(byUploader.body.items.map((photo: { id: string }) => photo.id)).toEqual([adminImageId]);

      const byDate = await api(app, viewerSession.token)
        .get('/api/gallery/photos')
        .query({ from: '2026-12-11T00:00:00.000Z', to: '2026-12-16T00:00:00.000Z' });
      expect(byDate.body.items.map((photo: { id: string }) => photo.id)).toEqual([adminImageId]);

      const paged = await api(app, viewerSession.token).get('/api/gallery/photos').query({ limit: 2 });
      expect(paged.body.items).toHaveLength(2);
      const pageTwo = await api(app, viewerSession.token)
        .get('/api/gallery/photos')
        .query({ limit: 2, cursor: paged.body.nextCursor });
      expect(pageTwo.body.items.map((photo: { id: string }) => photo.id)).toEqual([mayaImageId]);

      const uploaders = await api(app, viewerSession.token).get('/api/gallery/uploaders');
      expect(uploaders.status).toBe(200);
      expect(uploaders.body.uploaders.map((item: { fullName: string }) => item.fullName)).toEqual([
        'Liam Sunday',
        'Maya Sunday',
        'Sunday Admin',
      ].sort((a, b) => a.localeCompare(b)));
      expect(uploaders.body.uploaders.every((item: { photoCount: number }) => item.photoCount >= 1)).toBe(true);

      expect(
        (await api(app, viewerSession.token).get('/api/gallery/photos').query({ from: '2026-12-20T00:00:00.000Z', to: '2026-12-01T00:00:00.000Z' })).status,
      ).toBe(400);
      expect((await api(app, viewerSession.token).get('/api/gallery/photos').query({ uploaderId: 'nope' })).status).toBe(400);
      expect((await api(app, viewerSession.token).get('/api/gallery/photos').query({ albumId: '00000000-0000-4000-8000-000000000000' })).status).toBe(404);
      expect((await request(app.getHttpServer()).get('/api/gallery/photos')).status).toBe(401);
    });

    it('manages private albums and captions with backend ownership checks', async () => {
      const { mayaPostId, mayaImageId, adminImageId, liamImageId, pendingId } = await setupPhotos();

      // Only writers can create albums.
      expect((await api(app, viewerSession.token).post('/api/gallery/albums').send({ name: 'Beach days' })).status).toBe(403);
      const create = await api(app, travelerSession.token)
        .post('/api/gallery/albums')
        .send({ name: '  Beach days  ', description: '  Salt and sand.  ' });
      expect(create.status).toBe(201);
      expect(create.body).toMatchObject({
        name: 'Beach days',
        description: 'Salt and sand.',
        createdBy: { id: traveler.id, fullName: 'Maya Sunday' },
        photoCount: 0,
        cover: null,
      });
      const albumId = create.body.id as string;

      expect((await api(app, travelerSession.token).post('/api/gallery/albums').send({ name: 'beach days' })).status).toBe(409);
      expect((await api(app, travelerSession.token).post('/api/gallery/albums').send({ name: '   ' })).status).toBe(400);
      expect((await api(app, travelerSession.token).post('/api/gallery/albums').send({ name: 'Long', description: 'x'.repeat(301) })).status).toBe(400);

      // Another traveler cannot manage Maya's album, but an admin can.
      expect((await api(app, otherSession.token).patch(`/api/gallery/albums/${albumId}`).send({ name: 'Not mine' })).status).toBe(403);
      expect((await api(app, otherSession.token).delete(`/api/gallery/albums/${albumId}`)).status).toBe(403);
      expect((await api(app, otherSession.token).put(`/api/gallery/albums/${albumId}/photos/${mayaImageId}`)).status).toBe(403);
      expect((await api(app, viewerSession.token).put(`/api/gallery/albums/${albumId}/photos/${mayaImageId}`)).status).toBe(403);

      expect((await api(app, travelerSession.token).put(`/api/gallery/albums/${albumId}/photos/${mayaImageId}`)).status).toBe(204);
      expect((await api(app, travelerSession.token).put(`/api/gallery/albums/${albumId}/photos/${mayaImageId}`)).status).toBe(204);
      expect((await api(app, travelerSession.token).put(`/api/gallery/albums/${albumId}/photos/${pendingId}`)).status).toBe(404);

      const inAlbum = await api(app, viewerSession.token).get('/api/gallery/photos').query({ albumId });
      expect(inAlbum.body.items.map((photo: { id: string }) => photo.id)).toEqual([mayaImageId]);
      expect(inAlbum.body.items[0].albumIds).toEqual([albumId]);

      const albums = await api(app, viewerSession.token).get('/api/gallery/albums');
      expect(albums.status).toBe(200);
      expect(albums.body.albums[0]).toMatchObject({
        id: albumId,
        photoCount: 1,
        cover: { id: mayaImageId, url: expect.stringContaining('/api/uploads/local/') },
      });

      const adminRename = await api(app, adminSession.token).patch(`/api/gallery/albums/${albumId}`).send({ name: 'Best beach days' });
      expect(adminRename.status).toBe(200);
      expect(adminRename.body.name).toBe('Best beach days');
      const secondAlbum = await api(app, travelerSession.token).post('/api/gallery/albums').send({ name: 'Second album' });
      expect(secondAlbum.status).toBe(201);
      expect(
        (await api(app, adminSession.token).patch(`/api/gallery/albums/${secondAlbum.body.id}`).send({ name: 'best BEACH days' })).status,
      ).toBe(409);
      expect((await api(app, adminSession.token).delete(`/api/gallery/albums/${secondAlbum.body.id}`)).status).toBe(204);

      // Captions: uploader, post author or admin only; the viewer cannot edit.
      expect((await api(app, viewerSession.token).patch(`/api/gallery/photos/${mayaImageId}`).send({ caption: 'Nope' })).status).toBe(403);
      expect((await api(app, otherSession.token).patch(`/api/gallery/photos/${mayaImageId}`).send({ caption: 'Nope' })).status).toBe(403);
      const travelerCaption = await api(app, travelerSession.token)
        .patch(`/api/gallery/photos/${mayaImageId}`)
        .send({ caption: '  Morning swim  ' });
      expect(travelerCaption.status).toBe(200);
      expect(travelerCaption.body).toEqual({ id: mayaImageId, caption: 'Morning swim' });
      const adminCaption = await api(app, adminSession.token)
        .patch(`/api/gallery/photos/${liamImageId}`)
        .send({ caption: 'Liam with the map' });
      expect(adminCaption.status).toBe(200);
      expect((await api(app, travelerSession.token).patch(`/api/gallery/photos/${adminImageId}`).send({ caption: 'x'.repeat(301) })).status).toBe(400);
      const cleared = await api(app, travelerSession.token).patch(`/api/gallery/photos/${mayaImageId}`).send({ caption: '   ' });
      expect(cleared.body.caption).toBeNull();
      expect((await api(app, travelerSession.token).patch('/api/gallery/photos/00000000-0000-4000-8000-000000000000').send({ caption: 'Hi' })).status).toBe(404);

      // Captions also appear on the entry feed.
      const adminSet = await api(app, travelerSession.token).patch(`/api/gallery/photos/${mayaImageId}`).send({ caption: 'Morning swim' });
      expect(adminSet.status).toBe(200);
      const feed = await api(app, viewerSession.token).get(`/api/posts/${mayaPostId}`);
      expect(feed.body.images.find((image: { id: string }) => image.id === mayaImageId).caption).toBe('Morning swim');

      expect((await api(app, travelerSession.token).delete(`/api/gallery/albums/${albumId}/photos/${mayaImageId}`)).status).toBe(204);
      expect((await api(app, viewerSession.token).get('/api/gallery/albums')).body.albums[0].photoCount).toBe(0);
      expect((await api(app, travelerSession.token).delete(`/api/gallery/albums/${albumId}`)).status).toBe(204);
      expect((await api(app, viewerSession.token).get('/api/gallery/albums')).body.albums).toEqual([]);
      // Photos remain in the gallery after their album is deleted.
      const photos = await api(app, viewerSession.token).get('/api/gallery/photos');
      expect(photos.body.items).toHaveLength(3);
      expect((await api(app, travelerSession.token).delete(`/api/gallery/albums/${albumId}`)).status).toBe(404);
    });
  });

  describe('family polls', () => {
    it('lets admins create polls, all roles vote once, and validates options and expiry', async () => {
      expect((await createPoll(travelerSession)).status).toBe(403);
      expect((await createPoll(viewerSession)).status).toBe(403);

      const created = await createPoll(adminSession, { expiresAt: futureIso(), description: '  Pick one place.  ' });
      expect(created.status).toBe(201);
      const pollId = created.body.id as string;
      const optionIds = created.body.options.map((option: { id: string }) => option.id) as string[];
      expect(created.body).toMatchObject({
        question: 'Where should we eat on the last night?',
        description: 'Pick one place.',
        status: 'open',
        totalVotes: 0,
        myVoteOptionId: null,
        createdBy: { id: admin.id, fullName: 'Sunday Admin' },
      });
      expect(created.body.options.map((option: { label: string }) => option.label)).toEqual([
        'Harbour grill',
        'Pasta place',
        'Picnic on the beach',
      ]);
      expect(created.body.options.every((option: { voteCount: number; percentage: number }) => option.voteCount === 0 && option.percentage === 0)).toBe(true);

      // Validation.
      const badPayloads: Record<string, unknown>[] = [
        { question: 'No', options: ['A', 'B'] },
        { question: 'Only one option', options: ['A'] },
        { question: 'Too many options', options: Array.from({ length: 11 }, (_, index) => `Option ${index}`) },
        { question: 'Duplicates', options: ['Beach', ' beach '] },
        { question: 'Blank option', options: ['Beach', '   '] },
        { question: 'Bad expiry', options: ['A', 'B'], expiresAt: 'tomorrow' },
        { question: 'Past expiry', options: ['A', 'B'], expiresAt: '2020-01-01T00:00:00.000Z' },
        { question: 'Unknown field', options: ['A', 'B'], createdBy: admin.id },
      ];
      for (const payload of badPayloads) {
        expect((await createPoll(adminSession, payload)).status).toBe(400);
      }

      // All roles can read and vote.
      expect((await api(app, viewerSession.token).get('/api/polls')).status).toBe(200);
      const viewerVote = await api(app, viewerSession.token).post(`/api/polls/${pollId}/vote`).send({ optionId: optionIds[0] });
      expect(viewerVote.status).toBe(200);
      expect(viewerVote.body).toMatchObject({ totalVotes: 1, myVoteOptionId: optionIds[0], status: 'open' });
      expect(viewerVote.body.options[0]).toMatchObject({ voteCount: 1, percentage: 100 });
      expect(viewerVote.body.options[1]).toMatchObject({ voteCount: 0, percentage: 0 });

      // One vote per person per poll, even if they try another option.
      const repeat = await api(app, viewerSession.token).post(`/api/polls/${pollId}/vote`).send({ optionId: optionIds[1] });
      expect(repeat.status).toBe(409);
      expect(repeat.body.message).toBe('You have already voted in this poll.');
      const votesForViewer = await db.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM poll_votes WHERE poll_id = $1 AND user_id = $2',
        [pollId, viewer.id],
      );
      expect(votesForViewer.rows[0]!.count).toBe(1);

      const travelerVote = await api(app, travelerSession.token).post(`/api/polls/${pollId}/vote`).send({ optionId: optionIds[1] });
      expect(travelerVote.status).toBe(200);
      expect(travelerVote.body.totalVotes).toBe(2);
      expect(travelerVote.body.myVoteOptionId).toBe(optionIds[1]);
      expect(travelerVote.body.options.map((option: { voteCount: number; percentage: number }) => [option.voteCount, option.percentage])).toEqual([
        [1, 50],
        [1, 50],
        [0, 0],
      ]);
      const adminVote = await api(app, adminSession.token).post(`/api/polls/${pollId}/vote`).send({ optionId: optionIds[2] });
      expect(adminVote.status).toBe(200);
      expect(adminVote.body.totalVotes).toBe(3);

      // The viewer still sees their own choice, not someone else's.
      const list = await api(app, viewerSession.token).get('/api/polls');
      expect(list.body.items[0].myVoteOptionId).toBe(optionIds[0]);
      expect(list.body.items[0].totalVotes).toBe(3);

      // An option from a different poll is rejected.
      const otherPoll = await createPoll(adminSession, { question: 'Second question?', options: ['Yes', 'No'] });
      const foreignOptionId = otherPoll.body.options[0].id as string;
      const wrongOption = await api(app, otherSession.token).post(`/api/polls/${pollId}/vote`).send({ optionId: foreignOptionId });
      expect(wrongOption.status).toBe(400);
      expect(wrongOption.body.message).toBe('That answer does not belong to this poll.');
      expect((await api(app, otherSession.token).post(`/api/polls/${pollId}/vote`).send({ optionId: 'not-a-uuid' })).status).toBe(400);
      expect((await api(app, otherSession.token).post('/api/polls/00000000-0000-4000-8000-000000000000/vote').send({ optionId: optionIds[0] })).status).toBe(404);

      // Only admins can edit or delete polls.
      expect((await api(app, travelerSession.token).patch(`/api/polls/${pollId}`).send({ question: 'Changed?' })).status).toBe(403);
      expect((await api(app, travelerSession.token).delete(`/api/polls/${pollId}`)).status).toBe(403);
      const edited = await api(app, adminSession.token)
        .patch(`/api/polls/${pollId}`)
        .send({ question: 'Where should we eat on our final night?', expiresAt: null });
      expect(edited.status).toBe(200);
      expect(edited.body.question).toBe('Where should we eat on our final night?');
      expect(edited.body.expiresAt).toBeNull();
      expect((await api(app, adminSession.token).patch(`/api/polls/${pollId}`).send({ expiresAt: '2020-01-01T00:00:00.000Z' })).status).toBe(400);

      // Expired polls show as closed and reject new votes.
      await db.query(`UPDATE polls SET expires_at = now() - interval '1 minute' WHERE id = $1`, [pollId]);
      const closed = await api(app, otherSession.token).get(`/api/polls/${pollId}`);
      expect(closed.body.status).toBe('closed');
      const lateVote = await api(app, otherSession.token).post(`/api/polls/${pollId}/vote`).send({ optionId: optionIds[0] });
      expect(lateVote.status).toBe(400);
      expect(lateVote.body.message).toBe('This poll has closed. Voting is no longer open.');
      expect((await api(app, otherSession.token).get('/api/polls').query({ cursor: 'broken' })).status).toBe(400);

      expect((await api(app, adminSession.token).delete(`/api/polls/${pollId}`)).status).toBe(204);
      expect((await api(app, viewerSession.token).get(`/api/polls/${pollId}`)).status).toBe(404);
      const remainingVotes = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM poll_votes WHERE poll_id = $1', [pollId]);
      expect(remainingVotes.rows[0]!.count).toBe(0);
      expect((await request(app.getHttpServer()).get('/api/polls')).status).toBe(401);
    });

    it('paginates polls newest first', async () => {
      const first = await createPoll(adminSession, { question: 'First poll?' });
      const second = await createPoll(adminSession, { question: 'Second poll?' });
      await db.query('UPDATE polls SET created_at = $2 WHERE id = $1', [first.body.id, '2026-12-01T10:00:00.000Z']);
      await db.query('UPDATE polls SET created_at = $2 WHERE id = $1', [second.body.id, '2026-12-02T10:00:00.000Z']);

      const pageOne = await api(app, viewerSession.token).get('/api/polls').query({ limit: 1 });
      expect(pageOne.body.items.map((poll: { id: string }) => poll.id)).toEqual([second.body.id]);
      expect(pageOne.body.nextCursor).toEqual(expect.any(String));
      const pageTwo = await api(app, viewerSession.token)
        .get('/api/polls')
        .query({ limit: 1, cursor: pageOne.body.nextCursor });
      expect(pageTwo.body.items.map((poll: { id: string }) => poll.id)).toEqual([first.body.id]);
      expect(pageTwo.body.nextCursor).toBeNull();
    });
  });

  describe('trip timeline', () => {
    const eventBase = {
      title: 'Sunrise at the harbour',
      description: 'Warm pastries on the pier while the boats came back in.',
      location: 'Old Harbour',
    };

    it('shows a chronological timeline to all roles and lets only admins manage it', async () => {
      const create = (session: Session, startsAt: string, overrides: Record<string, unknown> = {}) =>
        api(app, session.token)
          .post('/api/timeline')
          .send({ ...eventBase, startsAt, ...overrides });

      expect((await create(travelerSession, '2026-12-18T08:00:00.000Z')).status).toBe(403);
      expect((await create(viewerSession, '2026-12-18T08:00:00.000Z')).status).toBe(403);

      const late = await create(adminSession, '2026-12-20T09:00:00.000Z', { title: 'Ferry home' });
      const early = await create(adminSession, '2026-12-18T08:00:00.000Z');
      const middle = await create(adminSession, '2026-12-19T10:00:00.000Z', { title: 'Market lunch' });
      expect(early.status).toBe(201);
      expect(early.body).toMatchObject({
        ...eventBase,
        startsAt: '2026-12-18T08:00:00.000Z',
        createdBy: { id: admin.id, fullName: 'Sunday Admin' },
      });

      const list = await api(app, viewerSession.token).get('/api/timeline');
      expect(list.status).toBe(200);
      expect(list.body.items.map((item: { id: string }) => item.id)).toEqual([
        early.body.id,
        middle.body.id,
        late.body.id,
      ]);
      expect(list.body.items[0]).toMatchObject({
        title: eventBase.title,
        description: eventBase.description,
        location: eventBase.location,
        startsAt: '2026-12-18T08:00:00.000Z',
      });

      // Filters and pagination.
      const filtered = await api(app, viewerSession.token)
        .get('/api/timeline')
        .query({ from: '2026-12-19T00:00:00.000Z', to: '2026-12-19T23:59:59.999Z' });
      expect(filtered.body.items.map((item: { id: string }) => item.id)).toEqual([middle.body.id]);

      const pageOne = await api(app, viewerSession.token).get('/api/timeline').query({ limit: 2 });
      expect(pageOne.body.items.map((item: { id: string }) => item.id)).toEqual([early.body.id, middle.body.id]);
      expect(pageOne.body.nextCursor).toEqual(expect.any(String));
      const pageTwo = await api(app, viewerSession.token)
        .get('/api/timeline')
        .query({ limit: 2, cursor: pageOne.body.nextCursor });
      expect(pageTwo.body.items.map((item: { id: string }) => item.id)).toEqual([late.body.id]);
      expect(pageTwo.body.nextCursor).toBeNull();

      expect(
        (await api(app, viewerSession.token).get('/api/timeline').query({ from: '2026-12-20T00:00:00.000Z', to: '2026-12-19T00:00:00.000Z' })).status,
      ).toBe(400);
      expect((await api(app, viewerSession.token).get('/api/timeline').query({ cursor: 'broken' })).status).toBe(400);
      expect((await api(app, viewerSession.token).get('/api/timeline').query({ limit: 51 })).status).toBe(400);
      expect((await request(app.getHttpServer()).get('/api/timeline')).status).toBe(401);

      // Validation.
      const badPayloads: Record<string, unknown>[] = [
        { ...eventBase, startsAt: 'not-a-date' },
        { ...eventBase, startsAt: '2026-12-18T08:00:00.000Z', title: 'A' },
        { ...eventBase, startsAt: '2026-12-18T08:00:00.000Z', location: '  ' },
        { ...eventBase, startsAt: '2026-12-18T08:00:00.000Z', description: 'x'.repeat(2001) },
        { ...eventBase },
        { ...eventBase, startsAt: '2026-12-18T08:00:00.000Z', createdBy: admin.id },
      ];
      for (const payload of badPayloads) {
        expect((await api(app, adminSession.token).post('/api/timeline').send(payload)).status).toBe(400);
      }

      // Only admins can edit or remove activities.
      expect((await api(app, travelerSession.token).patch(`/api/timeline/${early.body.id}`).send({ title: 'Changed' })).status).toBe(403);
      expect((await api(app, viewerSession.token).delete(`/api/timeline/${early.body.id}`)).status).toBe(403);
      const updated = await api(app, adminSession.token)
        .patch(`/api/timeline/${early.body.id}`)
        .send({ title: 'Sunrise on the pier', location: 'New Pier', startsAt: '2026-12-17T07:00:00.000Z' });
      expect(updated.status).toBe(200);
      expect(updated.body).toMatchObject({
        id: early.body.id,
        title: 'Sunrise on the pier',
        location: 'New Pier',
        startsAt: '2026-12-17T07:00:00.000Z',
      });
      expect(
        (await api(app, adminSession.token).patch(`/api/timeline/${early.body.id}`).send({ startsAt: 'never' })).status,
      ).toBe(400);

      expect((await api(app, adminSession.token).delete(`/api/timeline/${early.body.id}`)).status).toBe(204);
      expect((await api(app, adminSession.token).delete(`/api/timeline/${early.body.id}`)).status).toBe(404);
      expect((await api(app, adminSession.token).patch('/api/timeline/00000000-0000-4000-8000-000000000000').send({ title: 'Nope' })).status).toBe(404);
      const remaining = await api(app, viewerSession.token).get('/api/timeline');
      expect(remaining.body.items.map((item: { id: string }) => item.id)).toEqual([middle.body.id, late.body.id]);
    });
  });

  describe('disabled accounts', () => {
    it('cannot comment, like, vote, read notifications or use any protected action', async () => {
      const postId = await publish(travelerSession);
      const created = await comment(viewerSession, postId, 'Before disabling');
      expect(created.status).toBe(201);
      const commentId = created.body.id as string;
      const poll = await createPoll(adminSession);
      const optionId = poll.body.options[0].id as string;
      const album = await api(app, travelerSession.token).post('/api/gallery/albums').send({ name: 'Beach days' });

      expect((await api(app, adminSession.token).post(`/api/admin/users/${viewer.id}/disable`)).status).toBe(200);

      const oldToken = viewerSession.token;
      expect((await api(app, oldToken).post(`/api/posts/${postId}/comments`).send({ body: 'After disabling' })).status).toBe(401);
      expect((await api(app, oldToken).put(`/api/comments/${commentId}/like`)).status).toBe(401);
      expect((await api(app, oldToken).post(`/api/polls/${poll.body.id}/vote`).send({ optionId })).status).toBe(401);
      expect((await api(app, oldToken).get('/api/notifications')).status).toBe(401);
      expect((await api(app, oldToken).get('/api/timeline')).status).toBe(401);
      expect((await api(app, oldToken).get('/api/gallery/photos')).status).toBe(401);
      expect((await api(app, oldToken).get('/api/announcements')).status).toBe(401);
      expect((await api(app, oldToken).delete(`/api/gallery/albums/${album.body.id}`)).status).toBe(401);
      const login = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', '10.250.250.1')
        .send({ username: 'grandma', pin: DEFAULT_PIN });
      expect(login.status).toBe(403);

      // Comments and likes made before disabling stay intact.
      const list = await api(app, travelerSession.token).get(`/api/posts/${postId}/comments`);
      expect(list.body.items[0].body).toBe('Before disabling');
      expect((await api(app, travelerSession.token).get('/api/polls')).body.items[0].totalVotes).toBe(0);
      expect((await api(app, travelerSession.token).get('/api/gallery/photos')).status).toBe(200);
    });
  });

  function otherTravelerSession(): Session {
    return otherSession;
  }
});
