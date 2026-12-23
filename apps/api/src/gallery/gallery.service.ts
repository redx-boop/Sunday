import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { decodeCursor, encodeCursor, parseInstant } from '../common/cursor';
import type { AuthenticatedUser } from '../common/domain';
import { DatabaseService } from '../database/database.service';
import { UploadsService } from '../uploads/uploads.service';
import type { CreateAlbumDto, QueryGalleryPhotosDto, UpdateAlbumDto, UpdateCaptionDto } from './dto/gallery.dto';

export interface GalleryPhotoView {
  id: string;
  url: string;
  caption: string | null;
  createdAt: string;
  uploader: { id: string; fullName: string; relationship: string };
  post: { id: string; title: string };
  albumIds: string[];
}

export interface GalleryAlbumView {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: { id: string; fullName: string };
  photoCount: number;
  cover: { id: string; url: string } | null;
}

export interface GalleryUploaderFilter {
  id: string;
  fullName: string;
  relationship: string;
  photoCount: number;
}

interface PhotoRow {
  id: string;
  storage_path: string;
  caption: string | null;
  created_at: Date;
  post_id: string;
  post_title: string;
  uploader_id: string;
  uploader_full_name: string;
  uploader_relationship: string;
}

interface AlbumRow {
  id: string;
  name: string;
  description: string | null;
  created_by: string;
  created_at: Date;
  updated_at: Date;
  creator_full_name: string;
  photo_count: number;
}

interface AlbumRecord {
  id: string;
  created_by: string;
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
}

@Injectable()
export class GalleryService {
  constructor(
    private readonly db: DatabaseService,
    private readonly uploads: UploadsService,
    private readonly audit: AuditService,
  ) {}

  async listPhotos(
    query: QueryGalleryPhotosDto,
  ): Promise<{ items: GalleryPhotoView[]; nextCursor: string | null }> {
    const params: unknown[] = [];
    const where: string[] = ['pi.post_id IS NOT NULL'];
    const add = (value: unknown): string => {
      params.push(value);
      return `$${params.length}`;
    };

    if (query.albumId) {
      await this.getAlbumRecord(query.albumId);
      where.push(
        `EXISTS (SELECT 1 FROM gallery_album_photos gap WHERE gap.image_id = pi.id AND gap.album_id = ${add(query.albumId)}::uuid)`,
      );
    }
    if (query.uploaderId) where.push(`pi.uploaded_by = ${add(query.uploaderId)}::uuid`);

    const from = parseInstant(query.from, 'from');
    const to = parseInstant(query.to, 'to');
    if (from && to && new Date(from).getTime() > new Date(to).getTime()) {
      throw new BadRequestException('The "from" date must be before the "to" date.');
    }
    if (from) where.push(`pi.created_at >= ${add(from)}::timestamptz`);
    if (to) where.push(`pi.created_at <= ${add(to)}::timestamptz`);

    if (query.cursor) {
      const cursor = decodeCursor(query.cursor);
      where.push(`(pi.created_at, pi.id) < (${add(cursor.timestamp)}::timestamptz, ${add(cursor.id)}::uuid)`);
    }

    const limit = query.limit ?? 12;
    params.push(limit + 1);
    const result = await this.db.query<PhotoRow>(
      `SELECT pi.id, pi.storage_path, pi.caption, pi.created_at,
              p.id AS post_id, p.title AS post_title,
              u.id AS uploader_id, u.full_name AS uploader_full_name, u.relationship AS uploader_relationship
       FROM post_images pi
       JOIN posts p ON p.id = pi.post_id
       JOIN users u ON u.id = pi.uploaded_by
       WHERE ${where.join(' AND ')}
       ORDER BY pi.created_at DESC, pi.id DESC
       LIMIT $${params.length}`,
      params,
    );

    const hasMore = result.rows.length > limit;
    const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
    const last = rows[rows.length - 1];
    if (rows.length === 0) return { items: [], nextCursor: null };

    const ids = rows.map((row) => row.id);
    const [urls, albumRows] = await Promise.all([
      this.uploads.signImages(rows.map((row) => ({ id: row.id, storagePath: row.storage_path }))),
      this.db.query<{ album_id: string; image_id: string }>(
        'SELECT album_id, image_id FROM gallery_album_photos WHERE image_id = ANY($1::uuid[]) ORDER BY added_at ASC',
        [ids],
      ),
    ]);
    const albumsByImage = new Map<string, string[]>();
    for (const row of albumRows.rows) {
      const list = albumsByImage.get(row.image_id) ?? [];
      list.push(row.album_id);
      albumsByImage.set(row.image_id, list);
    }

    return {
      items: rows.map((row) => ({
        id: row.id,
        url: urls.get(row.id) ?? '',
        caption: row.caption,
        createdAt: new Date(row.created_at).toISOString(),
        uploader: { id: row.uploader_id, fullName: row.uploader_full_name, relationship: row.uploader_relationship },
        post: { id: row.post_id, title: row.post_title },
        albumIds: albumsByImage.get(row.id) ?? [],
      })),
      nextCursor: hasMore && last ? encodeCursor(new Date(last.created_at), last.id) : null,
    };
  }

  async listUploaders(): Promise<{ uploaders: GalleryUploaderFilter[] }> {
    const result = await this.db.query<{
      id: string;
      full_name: string;
      relationship: string;
      photo_count: number;
    }>(
      `SELECT u.id, u.full_name, u.relationship, count(*)::int AS photo_count
       FROM post_images pi
       JOIN users u ON u.id = pi.uploaded_by
       WHERE pi.post_id IS NOT NULL
       GROUP BY u.id
       ORDER BY u.full_name ASC`,
    );
    return {
      uploaders: result.rows.map((row) => ({
        id: row.id,
        fullName: row.full_name,
        relationship: row.relationship,
        photoCount: Number(row.photo_count),
      })),
    };
  }

  async listAlbums(): Promise<{ albums: GalleryAlbumView[] }> {
    const result = await this.db.query<AlbumRow>(
      `SELECT a.id, a.name, a.description, a.created_by, a.created_at, a.updated_at,
              u.full_name AS creator_full_name,
              (SELECT count(*)::int
               FROM gallery_album_photos gap
               JOIN post_images pi ON pi.id = gap.image_id AND pi.post_id IS NOT NULL
               WHERE gap.album_id = a.id) AS photo_count
       FROM gallery_albums a
       JOIN users u ON u.id = a.created_by
       ORDER BY a.created_at DESC, a.id DESC`,
    );
    return { albums: await this.hydrateAlbums(result.rows) };
  }

  async getAlbum(albumId: string): Promise<GalleryAlbumView> {
    const record = await this.getAlbumRecord(albumId);
    const result = await this.db.query<AlbumRow>(
      `SELECT a.id, a.name, a.description, a.created_by, a.created_at, a.updated_at,
              u.full_name AS creator_full_name,
              (SELECT count(*)::int
               FROM gallery_album_photos gap
               JOIN post_images pi ON pi.id = gap.image_id AND pi.post_id IS NOT NULL
               WHERE gap.album_id = a.id) AS photo_count
       FROM gallery_albums a
       JOIN users u ON u.id = a.created_by
       WHERE a.id = $1`,
      [record.id],
    );
    const [album] = await this.hydrateAlbums(result.rows);
    return album!;
  }

  async createAlbum(actor: AuthenticatedUser, dto: CreateAlbumDto): Promise<GalleryAlbumView> {
    if (actor.role === 'FAMILY_VIEWER') {
      throw new ForbiddenException('Family viewers cannot create albums.');
    }
    const description = dto.description ? dto.description : null;
    try {
      const inserted = await this.db.query<{ id: string }>(
        'INSERT INTO gallery_albums (name, description, created_by) VALUES ($1, $2, $3) RETURNING id',
        [dto.name, description, actor.id],
      );
      const id = inserted.rows[0]!.id;
      await this.audit.log({ actorId: actor.id, action: 'album.create', targetType: 'gallery_album', targetId: id });
      return this.getAlbum(id);
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('An album with that name already exists.');
      throw error;
    }
  }

  async updateAlbum(actor: AuthenticatedUser, albumId: string, dto: UpdateAlbumDto): Promise<GalleryAlbumView> {
    if (actor.role === 'FAMILY_VIEWER') {
      throw new ForbiddenException('Family viewers cannot manage albums.');
    }
    const album = await this.getAlbumRecord(albumId);
    this.assertAlbumManager(album, actor);

    const setters: string[] = [];
    const params: unknown[] = [];
    const setColumn = (column: string, value: unknown): void => {
      params.push(value);
      setters.push(`${column} = $${params.length}`);
    };
    if (dto.name !== undefined) setColumn('name', dto.name);
    if (dto.description !== undefined) setColumn('description', dto.description ? dto.description : null);
    if (setters.length === 0) return this.getAlbum(albumId);

    params.push(albumId);
    try {
      await this.db.query(`UPDATE gallery_albums SET ${setters.join(', ')} WHERE id = $${params.length}`, params);
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('An album with that name already exists.');
      throw error;
    }
    await this.audit.log({ actorId: actor.id, action: 'album.update', targetType: 'gallery_album', targetId: albumId });
    return this.getAlbum(albumId);
  }

  async deleteAlbum(actor: AuthenticatedUser, albumId: string): Promise<void> {
    if (actor.role === 'FAMILY_VIEWER') {
      throw new ForbiddenException('Family viewers cannot manage albums.');
    }
    const album = await this.getAlbumRecord(albumId);
    this.assertAlbumManager(album, actor);
    await this.db.query('DELETE FROM gallery_albums WHERE id = $1', [albumId]);
    await this.audit.log({ actorId: actor.id, action: 'album.delete', targetType: 'gallery_album', targetId: albumId });
  }

  async addPhoto(actor: AuthenticatedUser, albumId: string, imageId: string): Promise<void> {
    if (actor.role === 'FAMILY_VIEWER') {
      throw new ForbiddenException('Family viewers cannot manage albums.');
    }
    const album = await this.getAlbumRecord(albumId);
    this.assertAlbumManager(album, actor);
    const image = await this.db.query('SELECT 1 FROM post_images WHERE id = $1 AND post_id IS NOT NULL', [imageId]);
    if (!image.rowCount) throw new NotFoundException('Photo not found.');
    await this.db.query(
      `INSERT INTO gallery_album_photos (album_id, image_id, added_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (album_id, image_id) DO NOTHING`,
      [albumId, imageId, actor.id],
    );
  }

  async removePhoto(actor: AuthenticatedUser, albumId: string, imageId: string): Promise<void> {
    if (actor.role === 'FAMILY_VIEWER') {
      throw new ForbiddenException('Family viewers cannot manage albums.');
    }
    const album = await this.getAlbumRecord(albumId);
    this.assertAlbumManager(album, actor);
    await this.db.query('DELETE FROM gallery_album_photos WHERE album_id = $1 AND image_id = $2', [albumId, imageId]);
  }

  async updateCaption(
    actor: AuthenticatedUser,
    imageId: string,
    dto: UpdateCaptionDto,
  ): Promise<{ id: string; caption: string | null }> {
    if (actor.role === 'FAMILY_VIEWER') {
      throw new ForbiddenException('Family viewers cannot edit photo captions.');
    }
    const result = await this.db.query<{ id: string; uploaded_by: string; author_id: string }>(
      `SELECT pi.id, pi.uploaded_by, p.author_id
       FROM post_images pi
       JOIN posts p ON p.id = pi.post_id
       WHERE pi.id = $1`,
      [imageId],
    );
    const image = result.rows[0];
    if (!image) throw new NotFoundException('Photo not found.');
    if (actor.role !== 'ADMIN' && image.uploaded_by !== actor.id && image.author_id !== actor.id) {
      throw new ForbiddenException('You can only edit captions for photos you uploaded or entries you wrote.');
    }
    const normalized = dto.caption.trim();
    const caption = normalized.length > 0 ? normalized : null;
    await this.db.query('UPDATE post_images SET caption = $1 WHERE id = $2', [caption, imageId]);
    return { id: imageId, caption };
  }

  private assertAlbumManager(album: AlbumRecord, actor: AuthenticatedUser): void {
    if (album.created_by !== actor.id && actor.role !== 'ADMIN') {
      throw new ForbiddenException('You can only manage albums you created.');
    }
  }

  private async getAlbumRecord(albumId: string): Promise<AlbumRecord> {
    const result = await this.db.query<AlbumRecord>('SELECT id, created_by FROM gallery_albums WHERE id = $1', [albumId]);
    const album = result.rows[0];
    if (!album) throw new NotFoundException('Album not found.');
    return album;
  }

  private async hydrateAlbums(rows: AlbumRow[]): Promise<GalleryAlbumView[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((row) => row.id);
    const coverResult = await this.db.query<{ album_id: string; id: string; storage_path: string }>(
      `SELECT DISTINCT ON (gap.album_id) gap.album_id, pi.id, pi.storage_path
       FROM gallery_album_photos gap
       JOIN post_images pi ON pi.id = gap.image_id AND pi.post_id IS NOT NULL
       WHERE gap.album_id = ANY($1::uuid[])
       ORDER BY gap.album_id, gap.added_at DESC, pi.id DESC`,
      [ids],
    );
    const urls = await this.uploads.signImages(
      coverResult.rows.map((row) => ({ id: row.id, storagePath: row.storage_path })),
    );
    const covers = new Map<string, { id: string; url: string }>();
    for (const row of coverResult.rows) {
      covers.set(row.album_id, { id: row.id, url: urls.get(row.id) ?? '' });
    }
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
      createdBy: { id: row.created_by, fullName: row.creator_full_name },
      photoCount: Number(row.photo_count),
      cover: covers.get(row.id) ?? null,
    }));
  }
}
