import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { decodeCursor, encodeCursor } from '../common/cursor';
import type { AuthenticatedUser } from '../common/domain';
import { DatabaseService } from '../database/database.service';
import {
  MAX_POLL_OPTIONS,
  MIN_POLL_OPTIONS,
  type CreatePollDto,
  type QueryPollsDto,
  type UpdatePollDto,
} from './dto/polls.dto';

export interface PollOptionView {
  id: string;
  label: string;
  voteCount: number;
  percentage: number;
}

export interface PollView {
  id: string;
  question: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  status: 'open' | 'closed';
  createdBy: { id: string; fullName: string; relationship: string };
  totalVotes: number;
  options: PollOptionView[];
  myVoteOptionId: string | null;
}

export interface PollPage {
  items: PollView[];
  nextCursor: string | null;
}

interface PollRow {
  id: string;
  question: string;
  description: string | null;
  created_at: Date;
  updated_at: Date;
  expires_at: Date | null;
  creator_id: string;
  creator_full_name: string;
  creator_relationship: string;
}

interface OptionRow {
  id: string;
  poll_id: string;
  label: string;
}

const POLL_SELECT = `
  SELECT p.id, p.question, p.description, p.created_at, p.updated_at, p.expires_at,
         u.id AS creator_id, u.full_name AS creator_full_name, u.relationship AS creator_relationship
  FROM polls p
  JOIN users u ON u.id = p.created_by
`;

@Injectable()
export class PollsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async listPolls(query: QueryPollsDto, viewer: AuthenticatedUser): Promise<PollPage> {
    const params: unknown[] = [];
    let cursorSql = '';
    if (query.cursor) {
      const cursor = decodeCursor(query.cursor);
      params.push(cursor.timestamp, cursor.id);
      cursorSql = `WHERE (p.created_at, p.id) < ($1::timestamptz, $2::uuid)`;
    }
    const limit = query.limit ?? 10;
    params.push(limit + 1);
    const result = await this.db.query<PollRow>(
      `${POLL_SELECT}
       ${cursorSql}
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT $${params.length}`,
      params,
    );
    const hasMore = result.rows.length > limit;
    const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
    const last = rows[rows.length - 1];
    return {
      items: await this.hydrate(rows, viewer.id),
      nextCursor: hasMore && last ? encodeCursor(new Date(last.created_at), last.id) : null,
    };
  }

  async getPoll(pollId: string, viewer: AuthenticatedUser): Promise<PollView> {
    const result = await this.db.query<PollRow>(`${POLL_SELECT} WHERE p.id = $1`, [pollId]);
    if (!result.rows[0]) throw new NotFoundException('Poll not found.');
    const [poll] = await this.hydrate([result.rows[0]], viewer.id);
    return poll!;
  }

  async createPoll(actor: AuthenticatedUser, dto: CreatePollDto): Promise<PollView> {
    if (actor.role !== 'ADMIN') throw new ForbiddenException('Only administrators can create polls.');

    const options = this.validateOptions(dto.options);
    const expiresAt = this.parseExpiry(dto.expiresAt);
    const description = dto.description ? dto.description : null;

    const pollId = await this.db.transaction(async (client) => {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO polls (question, description, created_by, expires_at)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [dto.question, description, actor.id, expiresAt],
      );
      const id = inserted.rows[0]!.id;
      for (let index = 0; index < options.length; index += 1) {
        await client.query('INSERT INTO poll_options (poll_id, label, display_order) VALUES ($1, $2, $3)', [
          id,
          options[index],
          index,
        ]);
      }
      await this.audit.log({ actorId: actor.id, action: 'poll.create', targetType: 'poll', targetId: id }, client);
      return id;
    });

    return this.getPoll(pollId, actor);
  }

  async updatePoll(actor: AuthenticatedUser, pollId: string, dto: UpdatePollDto): Promise<PollView> {
    if (actor.role !== 'ADMIN') throw new ForbiddenException('Only administrators can manage polls.');

    const existing = await this.db.query<{ id: string }>('SELECT id FROM polls WHERE id = $1', [pollId]);
    if (!existing.rowCount) throw new NotFoundException('Poll not found.');

    const setters: string[] = [];
    const params: unknown[] = [];
    const setColumn = (column: string, value: unknown): void => {
      params.push(value);
      setters.push(`${column} = $${params.length}`);
    };
    if (dto.question !== undefined) setColumn('question', dto.question);
    if (dto.description !== undefined) setColumn('description', dto.description ? dto.description : null);
    if (dto.expiresAt === null) {
      setColumn('expires_at', null);
    } else if (dto.expiresAt !== undefined) {
      setColumn('expires_at', this.parseExpiry(dto.expiresAt));
    }
    if (setters.length === 0) return this.getPoll(pollId, actor);

    params.push(pollId);
    await this.db.query(`UPDATE polls SET ${setters.join(', ')} WHERE id = $${params.length}`, params);
    await this.audit.log({ actorId: actor.id, action: 'poll.update', targetType: 'poll', targetId: pollId });
    return this.getPoll(pollId, actor);
  }

  async deletePoll(actor: AuthenticatedUser, pollId: string): Promise<void> {
    if (actor.role !== 'ADMIN') throw new ForbiddenException('Only administrators can manage polls.');
    const result = await this.db.query('DELETE FROM polls WHERE id = $1 RETURNING id', [pollId]);
    if (!result.rowCount) throw new NotFoundException('Poll not found.');
    await this.audit.log({ actorId: actor.id, action: 'poll.delete', targetType: 'poll', targetId: pollId });
  }

  async vote(user: AuthenticatedUser, pollId: string, optionId: string): Promise<PollView> {
    await this.db.transaction(async (client) => {
      const pollResult = await client.query<{ id: string; expires_at: Date | null }>(
        'SELECT id, expires_at FROM polls WHERE id = $1 FOR SHARE',
        [pollId],
      );
      const poll = pollResult.rows[0];
      if (!poll) throw new NotFoundException('Poll not found.');
      if (poll.expires_at && new Date(poll.expires_at).getTime() <= Date.now()) {
        throw new BadRequestException('This poll has closed. Voting is no longer open.');
      }

      const optionResult = await client.query('SELECT 1 FROM poll_options WHERE id = $1 AND poll_id = $2', [
        optionId,
        pollId,
      ]);
      if (!optionResult.rowCount) {
        throw new BadRequestException('That answer does not belong to this poll.');
      }

      // The (poll_id, user_id) primary key guarantees one vote per person per poll.
      const inserted = await client.query(
        `INSERT INTO poll_votes (poll_id, option_id, user_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (poll_id, user_id) DO NOTHING
         RETURNING poll_id`,
        [pollId, optionId, user.id],
      );
      if (inserted.rowCount === 0) {
        throw new ConflictException('You have already voted in this poll.');
      }
    });
    return this.getPoll(pollId, user);
  }

  private validateOptions(rawOptions: string[]): string[] {
    const options = rawOptions.map((option) => option.trim());
    if (options.length < MIN_POLL_OPTIONS) throw new BadRequestException('Add at least two options.');
    if (options.length > MAX_POLL_OPTIONS) {
      throw new BadRequestException(`A poll can have at most ${MAX_POLL_OPTIONS} options.`);
    }
    if (options.some((option) => option.length === 0 || option.length > 120)) {
      throw new BadRequestException('Each option must be 1 to 120 characters.');
    }
    const seen = new Set<string>();
    for (const option of options) {
      const key = option.toLowerCase();
      if (seen.has(key)) throw new BadRequestException('Poll options must be different from each other.');
      seen.add(key);
    }
    return options;
  }

  private parseExpiry(value: string | undefined): string | null {
    if (value === undefined) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException('expiresAt must be a valid ISO 8601 timestamp.');
    }
    if (date.getTime() <= Date.now()) {
      throw new BadRequestException('The poll expiry must be in the future.');
    }
    return date.toISOString();
  }

  private async hydrate(rows: PollRow[], viewerId: string): Promise<PollView[]> {
    if (rows.length === 0) return [];
    const pollIds = rows.map((row) => row.id);

    const [optionsResult, countsResult, mineResult] = await Promise.all([
      this.db.query<OptionRow>(
        `SELECT id, poll_id, label
         FROM poll_options
         WHERE poll_id = ANY($1::uuid[])
         ORDER BY poll_id ASC, display_order ASC, created_at ASC, id ASC`,
        [pollIds],
      ),
      this.db.query<{ option_id: string; count: number }>(
        `SELECT option_id, count(*)::int AS count
         FROM poll_votes
         WHERE poll_id = ANY($1::uuid[])
         GROUP BY option_id`,
        [pollIds],
      ),
      this.db.query<{ poll_id: string; option_id: string }>(
        'SELECT poll_id, option_id FROM poll_votes WHERE user_id = $1 AND poll_id = ANY($2::uuid[])',
        [viewerId, pollIds],
      ),
    ]);

    const countByOption = new Map(countsResult.rows.map((row) => [row.option_id, Number(row.count)]));
    const myVoteByPoll = new Map(mineResult.rows.map((row) => [row.poll_id, row.option_id]));
    const optionsByPoll = new Map<string, PollOptionView[]>();
    const totals = new Map<string, number>();
    for (const row of optionsResult.rows) {
      const list = optionsByPoll.get(row.poll_id) ?? [];
      list.push({ id: row.id, label: row.label, voteCount: countByOption.get(row.id) ?? 0, percentage: 0 });
      optionsByPoll.set(row.poll_id, list);
      totals.set(row.poll_id, (totals.get(row.poll_id) ?? 0) + (countByOption.get(row.id) ?? 0));
    }

    const now = Date.now();
    return rows.map((row) => {
      const totalVotes = totals.get(row.id) ?? 0;
      const options = (optionsByPoll.get(row.id) ?? []).map((option) => ({
        ...option,
        percentage: totalVotes === 0 ? 0 : Math.round((option.voteCount / totalVotes) * 100),
      }));
      const closed = row.expires_at !== null && new Date(row.expires_at).getTime() <= now;
      return {
        id: row.id,
        question: row.question,
        description: row.description,
        createdAt: new Date(row.created_at).toISOString(),
        updatedAt: new Date(row.updated_at).toISOString(),
        expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
        status: closed ? 'closed' : 'open',
        createdBy: {
          id: row.creator_id,
          fullName: row.creator_full_name,
          relationship: row.creator_relationship,
        },
        totalVotes,
        options,
        myVoteOptionId: myVoteByPoll.get(row.id) ?? null,
      };
    });
  }
}
