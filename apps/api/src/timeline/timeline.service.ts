import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { decodeCursor, encodeCursor, parseInstant } from '../common/cursor';
import type { AuthenticatedUser } from '../common/domain';
import { DatabaseService } from '../database/database.service';
import type { CreateTimelineEventDto, QueryTimelineDto, UpdateTimelineEventDto } from './dto/timeline.dto';

export interface TimelineEventView {
  id: string;
  title: string;
  description: string;
  location: string;
  startsAt: string;
  createdAt: string;
  updatedAt: string;
  createdBy: { id: string; fullName: string };
}

export interface TimelinePage {
  items: TimelineEventView[];
  nextCursor: string | null;
}

interface EventRow {
  id: string;
  title: string;
  description: string;
  location: string;
  starts_at: Date;
  created_at: Date;
  updated_at: Date;
  creator_id: string;
  creator_full_name: string;
}

const EVENT_SELECT = `
  SELECT e.id, e.title, e.description, e.location, e.starts_at, e.created_at, e.updated_at,
         u.id AS creator_id, u.full_name AS creator_full_name
  FROM trip_events e
  JOIN users u ON u.id = e.created_by
`;

function toView(row: EventRow): TimelineEventView {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    location: row.location,
    startsAt: new Date(row.starts_at).toISOString(),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    createdBy: { id: row.creator_id, fullName: row.creator_full_name },
  };
}

@Injectable()
export class TimelineService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  /** Activities are listed in chronological order, earliest first. */
  async list(query: QueryTimelineDto): Promise<TimelinePage> {
    const params: unknown[] = [];
    const where: string[] = [];
    const add = (value: unknown): string => {
      params.push(value);
      return `$${params.length}`;
    };

    const from = parseInstant(query.from, 'from');
    const to = parseInstant(query.to, 'to');
    if (from && to && new Date(from).getTime() > new Date(to).getTime()) {
      throw new BadRequestException('The "from" date must be before the "to" date.');
    }
    if (from) where.push(`e.starts_at >= ${add(from)}::timestamptz`);
    if (to) where.push(`e.starts_at <= ${add(to)}::timestamptz`);
    if (query.cursor) {
      const cursor = decodeCursor(query.cursor);
      where.push(`(e.starts_at, e.id) > (${add(cursor.timestamp)}::timestamptz, ${add(cursor.id)}::uuid)`);
    }

    const limit = query.limit ?? 20;
    params.push(limit + 1);
    const result = await this.db.query<EventRow>(
      `${EVENT_SELECT}
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY e.starts_at ASC, e.id ASC
       LIMIT $${params.length}`,
      params,
    );
    const hasMore = result.rows.length > limit;
    const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
    const last = rows[rows.length - 1];
    return {
      items: rows.map(toView),
      nextCursor: hasMore && last ? encodeCursor(new Date(last.starts_at), last.id) : null,
    };
  }

  async create(actor: AuthenticatedUser, dto: CreateTimelineEventDto): Promise<TimelineEventView> {
    if (actor.role !== 'ADMIN') throw new ForbiddenException('Only administrators can manage the timeline.');
    const startsAt = parseInstant(dto.startsAt, 'startsAt')!;
    const inserted = await this.db.query<{ id: string }>(
      `INSERT INTO trip_events (title, description, location, starts_at, created_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [dto.title, dto.description, dto.location, startsAt, actor.id],
    );
    const id = inserted.rows[0]!.id;
    await this.audit.log({ actorId: actor.id, action: 'timeline.create', targetType: 'trip_event', targetId: id });
    return this.getEvent(id);
  }

  async update(actor: AuthenticatedUser, eventId: string, dto: UpdateTimelineEventDto): Promise<TimelineEventView> {
    if (actor.role !== 'ADMIN') throw new ForbiddenException('Only administrators can manage the timeline.');
    const existing = await this.db.query<{ id: string }>('SELECT id FROM trip_events WHERE id = $1', [eventId]);
    if (!existing.rowCount) throw new NotFoundException('Timeline activity not found.');

    const setters: string[] = [];
    const params: unknown[] = [];
    const setColumn = (column: string, value: unknown): void => {
      params.push(value);
      setters.push(`${column} = $${params.length}`);
    };
    if (dto.title !== undefined) setColumn('title', dto.title);
    if (dto.description !== undefined) setColumn('description', dto.description);
    if (dto.location !== undefined) setColumn('location', dto.location);
    if (dto.startsAt !== undefined) setColumn('starts_at', parseInstant(dto.startsAt, 'startsAt')!);
    if (setters.length === 0) return this.getEvent(eventId);

    params.push(eventId);
    await this.db.query(`UPDATE trip_events SET ${setters.join(', ')} WHERE id = $${params.length}`, params);
    await this.audit.log({ actorId: actor.id, action: 'timeline.update', targetType: 'trip_event', targetId: eventId });
    return this.getEvent(eventId);
  }

  async remove(actor: AuthenticatedUser, eventId: string): Promise<void> {
    if (actor.role !== 'ADMIN') throw new ForbiddenException('Only administrators can manage the timeline.');
    const result = await this.db.query('DELETE FROM trip_events WHERE id = $1 RETURNING id', [eventId]);
    if (!result.rowCount) throw new NotFoundException('Timeline activity not found.');
    await this.audit.log({ actorId: actor.id, action: 'timeline.delete', targetType: 'trip_event', targetId: eventId });
  }

  private async getEvent(eventId: string): Promise<TimelineEventView> {
    const result = await this.db.query<EventRow>(`${EVENT_SELECT} WHERE e.id = $1`, [eventId]);
    const row = result.rows[0];
    if (!row) throw new NotFoundException('Timeline activity not found.');
    return toView(row);
  }
}
