import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { decodeCursor, encodeCursor } from '../common/cursor';
import type { AuthenticatedUser } from '../common/domain';
import { DatabaseService } from '../database/database.service';
import { NotificationsService } from '../notifications/notifications.service';
import type { CreateAnnouncementDto, QueryAnnouncementsDto } from './dto/announcements.dto';

export interface AnnouncementView {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  author: { id: string; fullName: string; relationship: string };
}

export interface AnnouncementPage {
  items: AnnouncementView[];
  nextCursor: string | null;
}

interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  created_at: Date;
  author_id: string;
  author_full_name: string;
  author_relationship: string;
}

const ANNOUNCEMENT_SELECT = `
  SELECT a.id, a.title, a.body, a.created_at,
         u.id AS author_id, u.full_name AS author_full_name, u.relationship AS author_relationship
  FROM announcements a
  JOIN users u ON u.id = a.author_id
`;

function toView(row: AnnouncementRow): AnnouncementView {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    createdAt: new Date(row.created_at).toISOString(),
    author: { id: row.author_id, fullName: row.author_full_name, relationship: row.author_relationship },
  };
}

@Injectable()
export class AnnouncementsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  async list(query: QueryAnnouncementsDto): Promise<AnnouncementPage> {
    const params: unknown[] = [];
    let where = '';
    if (query.cursor) {
      const cursor = decodeCursor(query.cursor);
      params.push(cursor.timestamp, cursor.id);
      where = `WHERE (a.created_at, a.id) < ($1::timestamptz, $2::uuid)`;
    }
    const limit = query.limit ?? 10;
    params.push(limit + 1);
    const result = await this.db.query<AnnouncementRow>(
      `${ANNOUNCEMENT_SELECT}
       ${where}
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT $${params.length}`,
      params,
    );
    const hasMore = result.rows.length > limit;
    const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
    const last = rows[rows.length - 1];
    return {
      items: rows.map(toView),
      nextCursor: hasMore && last ? encodeCursor(new Date(last.created_at), last.id) : null,
    };
  }

  async create(actor: AuthenticatedUser, dto: CreateAnnouncementDto): Promise<AnnouncementView> {
    if (actor.role !== 'ADMIN') {
      throw new ForbiddenException('Only administrators can publish announcements.');
    }
    const id = await this.db.transaction(async (client) => {
      const inserted = await client.query<{ id: string }>(
        'INSERT INTO announcements (author_id, title, body) VALUES ($1, $2, $3) RETURNING id',
        [actor.id, dto.title, dto.body],
      );
      const announcementId = inserted.rows[0]!.id;
      await this.notifications.notifyAnnouncement(announcementId, actor.id, client);
      await this.audit.log(
        { actorId: actor.id, action: 'announcement.create', targetType: 'announcement', targetId: announcementId },
        client,
      );
      return announcementId;
    });
    const result = await this.db.query<AnnouncementRow>(`${ANNOUNCEMENT_SELECT} WHERE a.id = $1`, [id]);
    return toView(result.rows[0]!);
  }

  async remove(actor: AuthenticatedUser, announcementId: string): Promise<void> {
    if (actor.role !== 'ADMIN') {
      throw new ForbiddenException('Only administrators can remove announcements.');
    }
    const result = await this.db.query<{ id: string }>(
      'DELETE FROM announcements WHERE id = $1 RETURNING id',
      [announcementId],
    );
    if (!result.rowCount) throw new NotFoundException('Announcement not found.');
    await this.audit.log({
      actorId: actor.id,
      action: 'announcement.delete',
      targetType: 'announcement',
      targetId: announcementId,
    });
  }
}
