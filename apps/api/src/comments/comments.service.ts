import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { decodeCursor, encodeCursor } from '../common/cursor';
import type { AuthenticatedUser, Role } from '../common/domain';
import { DatabaseService } from '../database/database.service';
import { NotificationsService } from '../notifications/notifications.service';
import { UsersService } from '../users/users.service';
import type { CreateCommentDto, QueryCommentsDto, UpdateCommentDto } from './dto/comment.dto';

export interface CommentAuthor {
  id: string;
  fullName: string;
  relationship: string;
  role: Role;
  avatarUrl: string | null;
}

export interface CommentView {
  id: string;
  postId: string;
  parentId: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
  author: CommentAuthor;
  likeCount: number;
  likedByMe: boolean;
  replies: CommentView[];
}

export interface CommentPage {
  items: CommentView[];
  nextCursor: string | null;
}

export interface CommentLikeState {
  likeCount: number;
  likedByMe: boolean;
}

interface CommentRow {
  id: string;
  post_id: string;
  parent_id: string | null;
  body: string;
  created_at: Date;
  updated_at: Date;
  author_id: string;
  author_full_name: string;
  author_relationship: string;
  author_role: Role;
}

const COMMENT_SELECT = `
  SELECT c.id, c.post_id, c.parent_id, c.body, c.created_at, c.updated_at,
         u.id AS author_id, u.full_name AS author_full_name,
         u.relationship AS author_relationship, u.role AS author_role
  FROM comments c
  JOIN users u ON u.id = c.author_id
`;

interface CommentRecord {
  id: string;
  post_id: string;
  author_id: string;
  parent_id: string | null;
}

@Injectable()
export class CommentsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly users: UsersService,
  ) {}

  async listComments(postId: string, query: QueryCommentsDto, viewer: AuthenticatedUser): Promise<CommentPage> {
    await this.ensurePostExists(postId);

    const params: unknown[] = [postId];
    let cursorSql = '';
    if (query.cursor) {
      const cursor = decodeCursor(query.cursor);
      params.push(cursor.timestamp, cursor.id);
      cursorSql = `AND (c.created_at, c.id) > ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
    }
    const limit = query.limit ?? 20;
    params.push(limit + 1);

    const topResult = await this.db.query<CommentRow>(
      `${COMMENT_SELECT}
       WHERE c.post_id = $1 AND c.parent_id IS NULL ${cursorSql}
       ORDER BY c.created_at ASC, c.id ASC
       LIMIT $${params.length}`,
      params,
    );
    const hasMore = topResult.rows.length > limit;
    const topRows = hasMore ? topResult.rows.slice(0, limit) : topResult.rows;
    const last = topRows[topRows.length - 1];
    const nextCursor = hasMore && last ? encodeCursor(new Date(last.created_at), last.id) : null;
    if (topRows.length === 0) return { items: [], nextCursor };

    const topIds = topRows.map((row) => row.id);
    const repliesResult = await this.db.query<CommentRow>(
      `${COMMENT_SELECT}
       WHERE c.parent_id = ANY($1::uuid[])
       ORDER BY c.created_at ASC, c.id ASC`,
      [topIds],
    );

    const allIds = [...topIds, ...repliesResult.rows.map((row) => row.id)];
    const [{ counts, mine }, avatarUrls] = await Promise.all([
      this.loadLikes(allIds, viewer.id),
      this.users.avatarUrlsForUsers(
        [...new Set([...topRows, ...repliesResult.rows].map((row) => row.author_id))],
      ),
    ]);

    const repliesByParent = new Map<string, CommentView[]>();
    for (const reply of repliesResult.rows) {
      const parentId = reply.parent_id!;
      const list = repliesByParent.get(parentId) ?? [];
      list.push(this.toView(reply, counts, mine, [], avatarUrls));
      repliesByParent.set(parentId, list);
    }

    return {
      items: topRows.map((row) => this.toView(row, counts, mine, repliesByParent.get(row.id) ?? [], avatarUrls)),
      nextCursor,
    };
  }

  async createComment(user: AuthenticatedUser, postId: string, dto: CreateCommentDto): Promise<CommentView> {
    const commentId = await this.db.transaction(async (client) => {
      const postResult = await client.query<{ id: string; author_id: string }>(
        'SELECT id, author_id FROM posts WHERE id = $1',
        [postId],
      );
      const post = postResult.rows[0];
      if (!post) throw new NotFoundException('Entry not found.');

      let parentId: string | null = null;
      let replyRecipientId: string | null = null;
      if (dto.parentId) {
        const parentResult = await client.query<CommentRecord>(
          'SELECT id, post_id, author_id, parent_id FROM comments WHERE id = $1',
          [dto.parentId],
        );
        const parent = parentResult.rows[0];
        if (!parent) throw new NotFoundException('The comment you are replying to no longer exists.');
        if (parent.post_id !== postId) {
          throw new BadRequestException('Replies must belong to the same entry as their parent comment.');
        }
        // Threads are two levels: a reply to a reply joins the same thread.
        parentId = parent.parent_id ?? parent.id;
        replyRecipientId = parent.author_id;
      }

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO comments (post_id, author_id, parent_id, body)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [postId, user.id, parentId, dto.body],
      );
      const id = inserted.rows[0]!.id;

      if (parentId && replyRecipientId) {
        await this.notifications.create(
          {
            userId: replyRecipientId,
            actorId: user.id,
            type: 'REPLY_TO_COMMENT',
            postId,
            commentId: id,
          },
          client,
        );
      } else {
        await this.notifications.create(
          {
            userId: post.author_id,
            actorId: user.id,
            type: 'COMMENT_ON_POST',
            postId,
            commentId: id,
          },
          client,
        );
      }
      return id;
    });

    return this.getCommentView(commentId, user.id);
  }

  async updateComment(user: AuthenticatedUser, commentId: string, dto: UpdateCommentDto): Promise<CommentView> {
    const result = await this.db.transaction(async (client) => {
      const existing = await client.query<CommentRecord>(
        'SELECT id, post_id, author_id, parent_id FROM comments WHERE id = $1 FOR UPDATE',
        [commentId],
      );
      const comment = existing.rows[0];
      if (!comment) throw new NotFoundException('Comment not found.');
      if (comment.author_id !== user.id) {
        throw new ForbiddenException('You can only edit your own comments.');
      }
      await client.query('UPDATE comments SET body = $1 WHERE id = $2', [dto.body, commentId]);
      return comment;
    });

    return this.getCommentView(result.id, user.id);
  }

  async deleteComment(user: AuthenticatedUser, commentId: string): Promise<{ postId: string; commentCount: number }> {
    return this.db.transaction(async (client) => {
      const existing = await client.query<CommentRecord>(
        'SELECT id, post_id, author_id, parent_id FROM comments WHERE id = $1 FOR UPDATE',
        [commentId],
      );
      const comment = existing.rows[0];
      if (!comment) throw new NotFoundException('Comment not found.');
      if (comment.author_id !== user.id && user.role !== 'ADMIN') {
        throw new ForbiddenException('You can only delete your own comments.');
      }

      await client.query('DELETE FROM comments WHERE id = $1', [commentId]);
      if (comment.author_id !== user.id) {
        await this.audit.log(
          {
            actorId: user.id,
            action: 'comment.delete',
            targetType: 'comment',
            targetId: commentId,
            metadata: { postId: comment.post_id, authorId: comment.author_id },
          },
          client,
        );
      }
      const countResult = await client.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM comments WHERE post_id = $1',
        [comment.post_id],
      );
      return { postId: comment.post_id, commentCount: Number(countResult.rows[0]?.count ?? 0) };
    });
  }

  async likeComment(user: AuthenticatedUser, commentId: string): Promise<CommentLikeState> {
    await this.ensureCommentExists(commentId);
    // The (comment_id, user_id) primary key makes repeated likes harmless.
    await this.db.query(
      `INSERT INTO comment_likes (comment_id, user_id)
       VALUES ($1, $2)
       ON CONFLICT (comment_id, user_id) DO NOTHING`,
      [commentId, user.id],
    );
    return this.getLikeState(commentId, user.id);
  }

  async unlikeComment(user: AuthenticatedUser, commentId: string): Promise<CommentLikeState> {
    await this.ensureCommentExists(commentId);
    await this.db.query('DELETE FROM comment_likes WHERE comment_id = $1 AND user_id = $2', [commentId, user.id]);
    return this.getLikeState(commentId, user.id);
  }

  private async getCommentView(commentId: string, viewerId: string): Promise<CommentView> {
    const result = await this.db.query<CommentRow>(`${COMMENT_SELECT} WHERE c.id = $1`, [commentId]);
    const row = result.rows[0];
    if (!row) throw new NotFoundException('Comment not found.');

    let replies: CommentView[] = [];
    const ids = [row.id];
    if (!row.parent_id) {
      const replyRows = await this.db.query<CommentRow>(
        `${COMMENT_SELECT} WHERE c.parent_id = $1 ORDER BY c.created_at ASC, c.id ASC`,
        [row.id],
      );
      ids.push(...replyRows.rows.map((reply) => reply.id));
      const authorIds = [...new Set([row, ...replyRows.rows].map((item) => item.author_id))];
      const [{ counts, mine }, avatarUrls] = await Promise.all([
        this.loadLikes(ids, viewerId),
        this.users.avatarUrlsForUsers(authorIds),
      ]);
      replies = replyRows.rows.map((reply) => this.toView(reply, counts, mine, [], avatarUrls));
      return this.toView(row, counts, mine, replies, avatarUrls);
    }

    const [{ counts, mine }, avatarUrls] = await Promise.all([
      this.loadLikes(ids, viewerId),
      this.users.avatarUrlsForUsers([row.author_id]),
    ]);
    return this.toView(row, counts, mine, replies, avatarUrls);
  }

  private toView(
    row: CommentRow,
    counts: Map<string, number>,
    mine: Set<string>,
    replies: CommentView[],
    avatarUrls: Map<string, string>,
  ): CommentView {
    return {
      id: row.id,
      postId: row.post_id,
      parentId: row.parent_id,
      body: row.body,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
      author: {
        id: row.author_id,
        fullName: row.author_full_name,
        relationship: row.author_relationship,
        role: row.author_role,
        avatarUrl: avatarUrls.get(row.author_id) ?? null,
      },
      likeCount: counts.get(row.id) ?? 0,
      likedByMe: mine.has(row.id),
      replies,
    };
  }

  private async loadLikes(
    commentIds: string[],
    viewerId: string,
  ): Promise<{ counts: Map<string, number>; mine: Set<string> }> {
    const counts = new Map<string, number>();
    const mine = new Set<string>();
    if (commentIds.length === 0) return { counts, mine };

    const [countResult, mineResult] = await Promise.all([
      this.db.query<{ comment_id: string; count: number }>(
        `SELECT comment_id, count(*)::int AS count
         FROM comment_likes
         WHERE comment_id = ANY($1::uuid[])
         GROUP BY comment_id`,
        [commentIds],
      ),
      this.db.query<{ comment_id: string }>(
        'SELECT comment_id FROM comment_likes WHERE user_id = $1 AND comment_id = ANY($2::uuid[])',
        [viewerId, commentIds],
      ),
    ]);
    for (const row of countResult.rows) counts.set(row.comment_id, Number(row.count));
    for (const row of mineResult.rows) mine.add(row.comment_id);
    return { counts, mine };
  }

  private async getLikeState(commentId: string, viewerId: string): Promise<CommentLikeState> {
    const result = await this.db.query<{ like_count: number; liked_by_me: boolean }>(
      `SELECT
         (SELECT count(*)::int FROM comment_likes WHERE comment_id = $1) AS like_count,
         EXISTS (SELECT 1 FROM comment_likes WHERE comment_id = $1 AND user_id = $2) AS liked_by_me`,
      [commentId, viewerId],
    );
    const row = result.rows[0];
    return { likeCount: Number(row?.like_count ?? 0), likedByMe: Boolean(row?.liked_by_me) };
  }

  private async ensurePostExists(postId: string): Promise<void> {
    const result = await this.db.query('SELECT 1 FROM posts WHERE id = $1', [postId]);
    if (!result.rowCount) throw new NotFoundException('Entry not found.');
  }

  private async ensureCommentExists(commentId: string): Promise<void> {
    const result = await this.db.query('SELECT 1 FROM comments WHERE id = $1', [commentId]);
    if (!result.rowCount) throw new NotFoundException('Comment not found.');
  }
}
