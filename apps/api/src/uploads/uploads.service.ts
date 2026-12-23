import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { MAX_IMAGE_BYTES } from '../common/domain';
import type { AuthenticatedUser } from '../common/domain';
import { DatabaseService } from '../database/database.service';
import { detectImageType } from './image-type';
import { StorageService, type SignableImage } from './storage.service';

const MAX_PENDING_PER_USER = 30;
const PENDING_MAX_AGE_HOURS = 24;

export interface ImageRecord {
  id: string;
  post_id: string | null;
  uploaded_by: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  display_order: number;
  created_at: Date;
}

export interface UploadedImageView {
  id: string;
  url: string;
}

@Injectable()
export class UploadsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
  ) {}

  async uploadImage(user: AuthenticatedUser, file: Express.Multer.File | undefined): Promise<UploadedImageView> {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('Choose a photo to upload.');
    }
    if (file.buffer.length > MAX_IMAGE_BYTES) {
      throw new PayloadTooLargeException('Each photo must be 8 MB or smaller.');
    }

    const detected = detectImageType(file.buffer);
    if (!detected) {
      throw new BadRequestException('Only JPEG, PNG and WebP photos are allowed.');
    }

    await this.cleanupStalePending(user.id);

    const pending = await this.db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM post_images WHERE uploaded_by = $1 AND post_id IS NULL',
      [user.id],
    );
    if ((pending.rows[0]?.count ?? 0) >= MAX_PENDING_PER_USER) {
      throw new BadRequestException('You have too many unpublished photos. Publish or remove them first.');
    }

    const storagePath = `journal/${user.id}/${randomUUID()}.${detected.extension}`;
    await this.storage.upload(storagePath, file.buffer, detected.mimeType);

    let image: ImageRecord;
    try {
      const inserted = await this.db.query<ImageRecord>(
        `INSERT INTO post_images (post_id, uploaded_by, storage_path, mime_type, size_bytes)
         VALUES (NULL, $1, $2, $3, $4)
         RETURNING *`,
        [user.id, storagePath, detected.mimeType, file.buffer.length],
      );
      image = inserted.rows[0]!;
    } catch (error) {
      // Avoid an orphaned object when the metadata insert fails.
      await this.storage.remove([storagePath]).catch(() => undefined);
      throw error;
    }

    const urls = await this.storage.createSignedUrls([{ id: image.id, storagePath: image.storage_path }]);
    return { id: image.id, url: urls.get(image.id)! };
  }

  async deletePendingImage(user: AuthenticatedUser, imageId: string): Promise<void> {
    const result = await this.db.query<ImageRecord>('SELECT * FROM post_images WHERE id = $1', [imageId]);
    const image = result.rows[0];
    if (!image) throw new NotFoundException('Photo not found.');
    if (image.uploaded_by !== user.id) {
      throw new ForbiddenException('You can only remove photos you uploaded.');
    }
    if (image.post_id) {
      throw new BadRequestException('This photo is already part of an entry. Edit the entry to remove it.');
    }

    await this.db.query('DELETE FROM post_images WHERE id = $1', [imageId]);
    await this.storage.remove([image.storage_path]).catch(() => undefined);
  }

  async findImage(imageId: string): Promise<ImageRecord | null> {
    const result = await this.db.query<ImageRecord>('SELECT * FROM post_images WHERE id = $1', [imageId]);
    return result.rows[0] ?? null;
  }

  signImages(images: SignableImage[]): Promise<Map<string, string>> {
    return this.storage.createSignedUrls(images);
  }

  removeImages(storagePaths: string[]): Promise<void> {
    return this.storage.remove(storagePaths);
  }

  private async cleanupStalePending(userId: string): Promise<void> {
    try {
      const stale = await this.db.query<{ id: string; storage_path: string }>(
        `DELETE FROM post_images
         WHERE id IN (
           SELECT id FROM post_images
           WHERE uploaded_by = $1 AND post_id IS NULL
             AND created_at < now() - ($2 || ' hours')::interval
           LIMIT 50
         )
         RETURNING id, storage_path`,
        [userId, String(PENDING_MAX_AGE_HOURS)],
      );
      if (stale.rows.length > 0) {
        await this.storage.remove(stale.rows.map((row) => row.storage_path));
      }
    } catch {
      // Cleanup is best effort and must never block a new upload.
    }
  }
}
