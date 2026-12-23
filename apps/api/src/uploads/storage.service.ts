import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface SignableImage {
  id: string;
  storagePath: string;
  /** Public local route used for the signed URL. Defaults to 'uploads'. */
  resource?: 'uploads' | 'avatars';
}

interface SignedUrlItem {
  path: string;
  signedUrl: string;
  error: string | null;
}

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly driver: 'supabase' | 'local';
  private readonly supabase: SupabaseClient | null = null;
  private readonly bucket: string;
  private readonly signedTtlSeconds: number;
  private readonly localRoot: string;
  private readonly publicApiUrl: string;
  private readonly signingSecret: string;

  constructor(config: ConfigService) {
    this.driver = (config.get('STORAGE_DRIVER') ?? 'supabase') as 'supabase' | 'local';
    this.bucket = config.get('STORAGE_BUCKET') ?? 'journal-media';
    this.signedTtlSeconds = Number(config.get('MEDIA_SIGNED_URL_TTL_SECONDS') ?? 3600);
    this.localRoot = path.resolve(config.get('LOCAL_STORAGE_DIR') ?? './var/uploads');
    this.publicApiUrl = (config.get('PUBLIC_API_URL') ?? '/api').replace(/\/+$/, '');
    this.signingSecret = createHash('sha256')
      .update(`stj-media:${config.getOrThrow<string>('JWT_ACCESS_SECRET')}`)
      .digest('hex');

    if (this.driver === 'supabase') {
      this.supabase = createClient(
        config.getOrThrow<string>('SUPABASE_URL'),
        config.getOrThrow<string>('SUPABASE_SERVICE_ROLE_KEY'),
        { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
      );
    }
  }

  isLocalDriver(): boolean {
    return this.driver === 'local';
  }

  getSignedUrlTtlSeconds(): number {
    return this.signedTtlSeconds;
  }

  async upload(storagePath: string, buffer: Buffer, contentType: string): Promise<void> {
    if (this.driver === 'local') {
      const target = this.resolveLocalPath(storagePath);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, buffer, { flag: 'wx' });
      return;
    }

    const { error } = await this.supabase!.storage.from(this.bucket).upload(storagePath, buffer, {
      contentType,
      cacheControl: '31536000',
      upsert: false,
    });
    if (error) {
      this.logger.error(`Supabase upload failed: ${error.message}`);
      throw new InternalServerErrorException('Photo storage is not available right now. Please try again.');
    }
  }

  async remove(storagePaths: string[]): Promise<void> {
    if (storagePaths.length === 0) return;

    if (this.driver === 'local') {
      await Promise.all(
        storagePaths.map(async (storagePath) => {
          try {
            await fs.unlink(this.resolveLocalPath(storagePath));
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
          }
        }),
      );
      return;
    }

    const { error } = await this.supabase!.storage.from(this.bucket).remove(storagePaths);
    if (error) {
      this.logger.error(`Supabase remove failed: ${error.message}`);
      throw new InternalServerErrorException('Could not remove the photo from storage.');
    }
  }

  async createSignedUrls(images: SignableImage[]): Promise<Map<string, string>> {
    const urls = new Map<string, string>();
    if (images.length === 0) return urls;

    if (this.driver === 'local') {
      for (const image of images) {
        urls.set(image.id, this.createLocalSignedUrl(image.id, image.resource ?? 'uploads'));
      }
      return urls;
    }

    const paths = images.map((image) => image.storagePath);
    const { data, error } = await this.supabase!.storage
      .from(this.bucket)
      .createSignedUrls(paths, this.signedTtlSeconds);

    if (error || !data) {
      this.logger.error(`Supabase signed URL request failed: ${error?.message ?? 'no data'}`);
      throw new InternalServerErrorException('Could not prepare photo links. Please try again.');
    }

    const byPath = new Map<string, SignedUrlItem>();
    for (const item of data as SignedUrlItem[]) byPath.set(item.path, item);
    for (const image of images) {
      const item = byPath.get(image.storagePath);
      if (!item || item.error || !item.signedUrl) {
        this.logger.error(`Supabase signed URL missing for path ${image.storagePath}`);
        throw new InternalServerErrorException('Could not prepare photo links. Please try again.');
      }
      urls.set(image.id, item.signedUrl);
    }
    return urls;
  }

  /** Local driver only: checks the HMAC and expiry embedded in a media URL. */
  verifyLocalSignature(imageId: string, expires: string | undefined, signature: string | undefined): boolean {
    if (this.driver !== 'local' || !expires || !signature) return false;
    const expiresAt = Number(expires);
    if (!Number.isFinite(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000)) return false;

    const expected = createHmac('sha256', this.signingSecret).update(`${imageId}:${expires}`).digest('base64url');
    const provided = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    return provided.length === expectedBuffer.length && timingSafeEqual(provided, expectedBuffer);
  }

  resolveLocalPath(storagePath: string): string {
    const target = path.resolve(this.localRoot, storagePath);
    const rootWithSeparator = `${this.localRoot}${path.sep}`;
    if (!target.startsWith(rootWithSeparator)) {
      throw new Error('Invalid storage path');
    }
    return target;
  }

  private createLocalSignedUrl(imageId: string, resource: 'uploads' | 'avatars'): string {
    const expires = String(Math.floor(Date.now() / 1000) + this.signedTtlSeconds);
    const signature = createHmac('sha256', this.signingSecret).update(`${imageId}:${expires}`).digest('base64url');
    return `${this.publicApiUrl}/${resource}/local/${imageId}?expires=${expires}&signature=${signature}`;
  }
}
