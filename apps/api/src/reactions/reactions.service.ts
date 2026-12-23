import { Injectable, NotFoundException } from '@nestjs/common';
import { REACTION_EMOJIS, type AuthenticatedUser, type ReactionEmoji } from '../common/domain';
import { DatabaseService } from '../database/database.service';
import { NotificationsService } from '../notifications/notifications.service';

export interface ReactionSummaryItem {
  emoji: ReactionEmoji;
  count: number;
}

export interface ReactionState {
  summary: ReactionSummaryItem[];
  mine: ReactionEmoji | null;
}

function emptyState(): ReactionState {
  return { summary: REACTION_EMOJIS.map((emoji) => ({ emoji, count: 0 })), mine: null };
}

function isForeignKeyViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23503';
}

@Injectable()
export class ReactionsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly notifications: NotificationsService,
  ) {}

  async getState(postId: string, viewerId: string): Promise<ReactionState> {
    const states = await this.getStates([postId], viewerId);
    return states.get(postId) ?? emptyState();
  }

  /** Loads reaction totals and the viewer's own reaction for a page of posts in two queries. */
  async getStates(postIds: string[], viewerId: string): Promise<Map<string, ReactionState>> {
    const states = new Map<string, ReactionState>();
    for (const postId of postIds) states.set(postId, emptyState());
    if (postIds.length === 0) return states;

    const [summaryResult, mineResult] = await Promise.all([
      this.db.query<{ post_id: string; emoji: ReactionEmoji; count: number }>(
        `SELECT post_id, emoji, count(*)::int AS count
         FROM reactions
         WHERE post_id = ANY($1::uuid[])
         GROUP BY post_id, emoji`,
        [postIds],
      ),
      this.db.query<{ post_id: string; emoji: ReactionEmoji }>(
        'SELECT post_id, emoji FROM reactions WHERE user_id = $1 AND post_id = ANY($2::uuid[])',
        [viewerId, postIds],
      ),
    ]);

    const order = new Map(REACTION_EMOJIS.map((emoji, index) => [emoji, index]));
    for (const row of summaryResult.rows) {
      const state = states.get(row.post_id);
      if (!state) continue;
      const item = state.summary.find((entry) => entry.emoji === row.emoji);
      if (item) item.count = Number(row.count);
    }
    for (const state of states.values()) {
      state.summary.sort((a, b) => (order.get(a.emoji) ?? 0) - (order.get(b.emoji) ?? 0));
    }
    for (const row of mineResult.rows) {
      const state = states.get(row.post_id);
      if (state) state.mine = row.emoji;
    }
    return states;
  }

  async setReaction(user: AuthenticatedUser, postId: string, emoji: ReactionEmoji): Promise<ReactionState> {
    const postAuthorId = await this.getPostAuthorId(postId);
    const previous = await this.db.query<{ emoji: ReactionEmoji }>(
      'SELECT emoji FROM reactions WHERE user_id = $1 AND post_id = $2',
      [user.id, postId],
    );
    try {
      await this.db.query(
        `INSERT INTO reactions (user_id, post_id, emoji)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, post_id)
         DO UPDATE SET emoji = EXCLUDED.emoji, created_at = now()`,
        [user.id, postId, emoji],
      );
    } catch (error) {
      if (isForeignKeyViolation(error)) throw new NotFoundException('Entry not found.');
      throw error;
    }
    // Only a new or changed reaction notifies the author, and never for their own action.
    if (previous.rows[0]?.emoji !== emoji) {
      await this.notifications.notifyReaction(postId, postAuthorId, user.id);
    }
    return this.getState(postId, user.id);
  }

  async removeReaction(user: AuthenticatedUser, postId: string): Promise<ReactionState> {
    await this.ensurePostExists(postId);
    await this.db.query('DELETE FROM reactions WHERE user_id = $1 AND post_id = $2', [user.id, postId]);
    return this.getState(postId, user.id);
  }

  private async ensurePostExists(postId: string): Promise<void> {
    const result = await this.db.query('SELECT 1 FROM posts WHERE id = $1', [postId]);
    if (!result.rowCount) throw new NotFoundException('Entry not found.');
  }

  private async getPostAuthorId(postId: string): Promise<string> {
    const result = await this.db.query<{ author_id: string }>('SELECT author_id FROM posts WHERE id = $1', [postId]);
    const row = result.rows[0];
    if (!row) throw new NotFoundException('Entry not found.');
    return row.author_id;
  }
}
