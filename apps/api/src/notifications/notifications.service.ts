import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { decodeCursor, encodeCursor } from '../common/cursor';
import { DatabaseService } from '../database/database.service';
import { UsersService } from '../users/users.service';
import type { QueryNotificationsDto } from './dto/query-notifications.dto';

export type NotificationType = 'COMMENT_ON_POST' | 'REPLY_TO_COMMENT' | 'REACTION_ON_POST' | 'ANNOUNCEMENT';

export interface NotificationView {
  id: string;
  type: NotificationType;
  createdAt: string;
  readAt: string | null;
  actor: {
    id: string;
    fullName: string;
    relationship: string;
    avatarUrl: string | null;
  } | null;
  post: { id: string; title: string } | null;
  announcement: { id: string; title: string } | null;
  commentPreview: string | null;
}

export interface NotificationPage {
  items: NotificationView[];
  nextCursor: string | null;
  unreadCount: number;
}

interface NotificationRow {
  id: string;
  type: NotificationType;
  created_at: Date;
  read_at: Date | null;
  actor_id: string | null;
  actor_full_name: string | null;
  actor_relationship: string | null;
  post_id: string | null;
  post_title: string | null;
  comment_body: string | null;
  announcement_id: string | null;
  announcement_title: string | null;
}

export interface CreateNotificationInput {
  userId: string;
  actorId: string;
  type: NotificationType;
  postId?: string | null;
  commentId?: string | null;
  announcementId?: string | null;
}

const PREVIEW_LENGTH = 140;

const NOTIFICATION_SELECT = `
  SELECT n.id, n.type, n.created_at, n.read_at,
         u.id AS actor_id, u.full_name AS actor_full_name, u.relationship AS actor_relationship,
         p.id AS post_id, p.title AS post_title,
         c.body AS comment_body,
         a.id AS announcement_id, a.title AS announcement_title
  FROM notifications n
  LEFT JOIN users u ON u.id = n.actor_id
  LEFT JOIN posts p ON p.id = n.post_id
  LEFT JOIN comments c ON c.id = n.comment_id
  LEFT JOIN announcements a ON a.id = n.announcement_id
`;

function toView(row: NotificationRow, avatarUrls: Map<string, string>): NotificationView {
  const preview = row.comment_body ? row.comment_body.slice(0, PREVIEW_LENGTH) : null;
  return {
    id: row.id,
    type: row.type,
    createdAt: new Date(row.created_at).toISOString(),
    readAt: row.read_at ? new Date(row.read_at).toISOString() : null,
    actor:
      row.actor_id && row.actor_full_name
        ? {
            id: row.actor_id,
            fullName: row.actor_full_name,
            relationship: row.actor_relationship ?? '',
            avatarUrl: avatarUrls.get(row.actor_id) ?? null,
          }
        : null,
    post: row.post_id && row.post_title ? { id: row.post_id, title: row.post_title } : null,
    announcement:
      row.announcement_id && row.announcement_title
        ? { id: row.announcement_id, title: row.announcement_title }
        : null,
    commentPreview: preview,
  };
}

@Injectable()
export class NotificationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly users: UsersService,
  ) {}

  async create(input: CreateNotificationInput, client?: PoolClient): Promise<void> {
    // Never notify someone about their own action.
    if (input.userId === input.actorId) return;
    const sql = `
      INSERT INTO notifications (user_id, actor_id, type, post_id, comment_id, announcement_id)
      VALUES ($1, $2, $3, $4, $5, $6)
    `;
    const params = [
      input.userId,
      input.actorId,
      input.type,
      input.postId ?? null,
      input.commentId ?? null,
      input.announcementId ?? null,
    ];
    if (client) await client.query(sql, params);
    else await this.db.query(sql, params);
  }

  /** Reaction notifications keep at most one unread notice per actor, post and type. */
  async notifyReaction(postId: string, postAuthorId: string, actorId: string): Promise<void> {
    if (postAuthorId === actorId) return;
    await this.db.query(
      `INSERT INTO notifications (user_id, actor_id, type, post_id)
       SELECT $1, $2, 'REACTION_ON_POST', $3
       WHERE NOT EXISTS (
         SELECT 1 FROM notifications
         WHERE user_id = $1 AND actor_id = $2 AND type = 'REACTION_ON_POST'
           AND post_id = $3 AND read_at IS NULL
       )`,
      [postAuthorId, actorId, postId],
    );
  }

  /** Sends an announcement notice to every active family member except its author. */
  async notifyAnnouncement(announcementId: string, actorId: string, client?: PoolClient): Promise<void> {
    const sql = `
      INSERT INTO notifications (user_id, actor_id, type, announcement_id)
      SELECT id, $1, 'ANNOUNCEMENT', $2
      FROM users
      WHERE is_active = true AND id <> $1
    `;
    const params = [actorId, announcementId];
    if (client) await client.query(sql, params);
    else await this.db.query(sql, params);
  }

  async unreadCount(userId: string): Promise<number> {
    const result = await this.db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM notifications WHERE user_id = $1 AND read_at IS NULL',
      [userId],
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  async list(userId: string, query: QueryNotificationsDto): Promise<NotificationPage> {
    const params: unknown[] = [userId];
    const where = ['n.user_id = $1'];
    if (query.cursor) {
      const cursor = decodeCursor(query.cursor);
      params.push(cursor.timestamp, cursor.id);
      where.push(`(n.created_at, n.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
    }
    const limit = query.limit ?? 20;
    params.push(limit + 1);
    const [result, unreadCount] = await Promise.all([
      this.db.query<NotificationRow>(
        `${NOTIFICATION_SELECT}
         WHERE ${where.join(' AND ')}
         ORDER BY n.created_at DESC, n.id DESC
         LIMIT $${params.length}`,
        params,
      ),
      this.unreadCount(userId),
    ]);
    const hasMore = result.rows.length > limit;
    const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
    const last = rows[rows.length - 1];
    const avatarUrls = await this.users.avatarUrlsForUsers(
      [...new Set(rows.map((row) => row.actor_id).filter((id): id is string => Boolean(id)))],
    );
    return {
      items: rows.map((row) => toView(row, avatarUrls)),
      nextCursor: hasMore && last ? encodeCursor(new Date(last.created_at), last.id) : null,
      unreadCount,
    };
  }

  /** Marks one of the caller's notifications as read. Other users' notices look missing. */
  async markRead(userId: string, notificationId: string): Promise<{ unreadCount: number } | null> {
    const updated = await this.db.query(
      'UPDATE notifications SET read_at = now() WHERE id = $1 AND user_id = $2 AND read_at IS NULL',
      [notificationId, userId],
    );
    if (updated.rowCount === 0) {
      const exists = await this.db.query('SELECT 1 FROM notifications WHERE id = $1 AND user_id = $2', [
        notificationId,
        userId,
      ]);
      if (!exists.rowCount) return null;
    }
    return { unreadCount: await this.unreadCount(userId) };
  }

  async markAllRead(userId: string): Promise<{ unreadCount: number }> {
    await this.db.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [userId]);
    return { unreadCount: 0 };
  }
}
