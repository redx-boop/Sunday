import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { AuditService } from '../audit/audit.service';
import { MAX_IMAGE_BYTES, type AuthenticatedUser, type PublicUserRecord, type Role, type UserRecord } from '../common/domain';
import { DatabaseService } from '../database/database.service';
import { detectImageType } from '../uploads/image-type';
import { StorageService, type SignableImage } from '../uploads/storage.service';
import type { UpdateProfileDto } from '../account/dto/update-profile.dto';
import type { CreateUserDto } from './dto/create-user.dto';
import type { UpdateUserDto } from './dto/update-user.dto';
import { PinService } from './pin.service';

const ADMIN_MUTATION_LOCK = 77331142;

const USER_COLUMNS = `
  id, full_name, username, relationship, role, avatar_id, pin_hash, is_active,
  failed_login_attempts, locked_until, last_login_at, session_version, created_at, updated_at
`;

const ACCOUNT_COLUMNS = `
  u.id, u.full_name, u.username, u.relationship, u.role, u.is_active,
  u.avatar_id, av.storage_path AS avatar_storage_path,
  u.created_at, u.updated_at, u.last_login_at,
  (
    SELECT count(*)::int FROM refresh_tokens rt
    WHERE rt.user_id = u.id AND rt.revoked_at IS NULL AND rt.expires_at > now()
      AND rt.session_version = u.session_version
  ) AS active_sessions
`;

export interface AccountView {
  id: string;
  fullName: string;
  username: string;
  relationship: string;
  role: Role;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  activeSessions: number;
  avatarUrl: string | null;
}

interface AccountRow {
  id: string;
  full_name: string;
  username: string;
  relationship: string;
  role: Role;
  is_active: boolean;
  avatar_id: string | null;
  avatar_storage_path: string | null;
  created_at: Date;
  updated_at: Date;
  last_login_at: Date | null;
  active_sessions: number;
}

interface UserAvatarRow {
  id: string;
  user_id: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  created_at: Date;
}

export interface PublicAvatarRecord {
  id: string;
  storage_path: string;
  mime_type: string;
}

function toAccountView(row: AccountRow, avatarUrl: string | null): AccountView {
  return {
    id: row.id,
    fullName: row.full_name,
    username: row.username,
    relationship: row.relationship,
    role: row.role,
    isActive: row.is_active,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
    activeSessions: Number(row.active_sessions),
    avatarUrl,
  };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
}

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);
  private readonly avatarUrlCache = new Map<string, { url: string; expiresAt: number }>();

  constructor(
    private readonly db: DatabaseService,
    private readonly pins: PinService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  async findByUsername(username: string): Promise<UserRecord | null> {
    const result = await this.db.query<UserRecord>(
      `SELECT ${USER_COLUMNS} FROM users WHERE username = $1`,
      [username],
    );
    return result.rows[0] ?? null;
  }

  async findById(id: string): Promise<UserRecord | null> {
    const result = await this.db.query<UserRecord>(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [id]);
    return result.rows[0] ?? null;
  }

  async findPublicById(id: string): Promise<PublicUserRecord | null> {
    const result = await this.db.query<PublicUserRecord>(
      `SELECT id, full_name, username, relationship, role, is_active, failed_login_attempts,
              locked_until, last_login_at, session_version, created_at, updated_at
       FROM users WHERE id = $1`,
      [id],
    );
    return result.rows[0] ?? null;
  }

  async listAccounts(): Promise<AccountView[]> {
    const result = await this.db.query<AccountRow>(
      `SELECT ${ACCOUNT_COLUMNS}
       FROM users u
       LEFT JOIN user_avatars av ON av.id = u.avatar_id
       ORDER BY u.is_active DESC,
                CASE u.role WHEN 'ADMIN' THEN 0 WHEN 'TRAVELER' THEN 1 ELSE 2 END,
                u.full_name ASC`,
    );
    return Promise.all(result.rows.map((row) => this.presentAccount(row)));
  }

  private async getAccountRow(client: PoolClient, id: string): Promise<AccountRow | null> {
    const result = await client.query<AccountRow>(
      `SELECT ${ACCOUNT_COLUMNS}
       FROM users u
       LEFT JOIN user_avatars av ON av.id = u.avatar_id
       WHERE u.id = $1`,
      [id],
    );
    return result.rows[0] ?? null;
  }

  private async presentAccount(row: AccountRow): Promise<AccountView> {
    const urls = await this.resolveAvatarUrls([
      { userId: row.id, avatarId: row.avatar_id, storagePath: row.avatar_storage_path },
    ]);
    return toAccountView(row, urls.get(row.id) ?? null);
  }

  /** Signs avatar URLs for many members with one batched storage call. */
  private async resolveAvatarUrls(
    entries: { userId: string; avatarId: string | null; storagePath: string | null }[],
  ): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    const ttlMs = this.storage.getSignedUrlTtlSeconds() * 1000;
    const cacheMs = ttlMs > 60_000 ? ttlMs - 60_000 : 0;
    const pending: SignableImage[] = [];
    const pendingIds = new Set<string>();
    const pendingEntryIds = new Map<string, { avatarId: string; storagePath: string }>();

    for (const entry of entries) {
      if (!entry.avatarId || !entry.storagePath) continue;
      const cached = this.avatarUrlCache.get(entry.avatarId);
      if (cached && cached.expiresAt > Date.now()) {
        result.set(entry.userId, cached.url);
        continue;
      }
      pendingIds.add(entry.avatarId);
      pendingEntryIds.set(entry.avatarId, { avatarId: entry.avatarId, storagePath: entry.storagePath });
    }

    for (const avatarId of pendingIds) {
      const item = pendingEntryIds.get(avatarId)!;
      pending.push({ id: avatarId, storagePath: item.storagePath, resource: 'avatars' });
    }

    if (pending.length > 0) {
      const signed = await this.storage.createSignedUrls(pending);
      for (const item of pending) {
        const url = signed.get(item.id);
        if (!url) continue;
        if (cacheMs > 0) this.avatarUrlCache.set(item.id, { url, expiresAt: Date.now() + cacheMs });
      }
    }

    for (const entry of entries) {
      if (!entry.avatarId) continue;
      const cached = this.avatarUrlCache.get(entry.avatarId);
      if (cached) result.set(entry.userId, cached.url);
    }
    return result;
  }

  async avatarUrlForUser(userId: string): Promise<string | null> {
    const urls = await this.avatarUrlsForUsers([userId]);
    return urls.get(userId) ?? null;
  }

  async avatarUrlsForUsers(userIds: string[]): Promise<Map<string, string>> {
    if (userIds.length === 0) return new Map();
    const result = await this.db.query<{
      user_id: string;
      avatar_id: string | null;
      avatar_storage_path: string | null;
    }>(
      `SELECT u.id AS user_id, u.avatar_id, av.storage_path AS avatar_storage_path
       FROM users u
       LEFT JOIN user_avatars av ON av.id = u.avatar_id
       WHERE u.id = ANY($1::uuid[])`,
      [userIds],
    );
    return this.resolveAvatarUrls(
      result.rows.map((row) => ({
        userId: row.user_id,
        avatarId: row.avatar_id,
        storagePath: row.avatar_storage_path,
      })),
    );
  }

  async findAvatarById(id: string): Promise<PublicAvatarRecord | null> {
    const result = await this.db.query<Pick<UserAvatarRow, 'id' | 'storage_path' | 'mime_type'>>(
      'SELECT id, storage_path, mime_type FROM user_avatars WHERE id = $1',
      [id],
    );
    return result.rows[0] ?? null;
  }

  private async revokeAllRefreshTokens(client: PoolClient, userId: string): Promise<void> {
    await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
  }

  private async countOtherActiveAdmins(client: PoolClient, excludeId: string): Promise<number> {
    const result = await client.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM users WHERE role = 'ADMIN' AND is_active = true AND id <> $1`,
      [excludeId],
    );
    return result.rows[0]?.count ?? 0;
  }

  async createAccount(input: CreateUserDto, actor: AuthenticatedUser): Promise<AccountView> {
    const existing = await this.db.query('SELECT 1 FROM users WHERE username = $1', [input.username]);
    if (existing.rowCount) {
      throw new ConflictException('That username is already in use. Choose another one.');
    }

    const pinHash = await this.pins.hash(input.pin);

    try {
      return await this.db.transaction(async (client) => {
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO users (full_name, username, relationship, role, pin_hash)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [input.fullName, input.username, input.relationship, input.role, pinHash],
        );
        const id = inserted.rows[0]!.id;
        await this.audit.log(
          {
            actorId: actor.id,
            action: 'account.created',
            targetType: 'user',
            targetId: id,
            metadata: { username: input.username, role: input.role, relationship: input.relationship },
          },
          client,
        );
        return (await this.getAccountRow(client, id))!;
      }).then((row) => this.presentAccount(row));
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('That username is already in use. Choose another one.');
      }
      throw error;
    }
  }

  async updateAccount(id: string, input: UpdateUserDto, actor: AuthenticatedUser): Promise<AccountView> {
    return this.db.transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1)', [ADMIN_MUTATION_LOCK]);
      const targetResult = await client.query<UserRecord>(
        `SELECT ${USER_COLUMNS} FROM users WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const target = targetResult.rows[0];
      if (!target) throw new NotFoundException('Family member not found.');

      const setters: string[] = [];
      const params: unknown[] = [];
      const changedFields: string[] = [];

      const setColumn = (column: string, value: unknown, field: string): void => {
        params.push(value);
        setters.push(`${column} = $${params.length}`);
        changedFields.push(field);
      };

      if (input.fullName !== undefined && input.fullName !== target.full_name) {
        setColumn('full_name', input.fullName, 'fullName');
      }
      if (input.relationship !== undefined && input.relationship !== target.relationship) {
        setColumn('relationship', input.relationship, 'relationship');
      }
      if (input.username !== undefined && input.username !== target.username) {
        const duplicate = await client.query('SELECT 1 FROM users WHERE username = $1 AND id <> $2', [
          input.username,
          id,
        ]);
        if (duplicate.rowCount) {
          throw new ConflictException('That username is already in use. Choose another one.');
        }
        setColumn('username', input.username, 'username');
      }

      const roleChanged = input.role !== undefined && input.role !== target.role;
      if (roleChanged) {
        if (target.id === actor.id) {
          throw new ForbiddenException('You cannot change your own role. Ask another administrator.');
        }
        if (target.role === 'ADMIN' && target.is_active) {
          const otherAdmins = await this.countOtherActiveAdmins(client, target.id);
          if (otherAdmins === 0) {
            throw new ConflictException('At least one active administrator is required.');
          }
        }
        setColumn('role', input.role, 'role');
        setters.push('session_version = session_version + 1');
      }

      if (setters.length === 0) {
        return (await this.getAccountRow(client, id))!;
      }

      params.push(id);
      try {
        await client.query(`UPDATE users SET ${setters.join(', ')} WHERE id = $${params.length}`, params);
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictException('That username is already in use. Choose another one.');
        }
        throw error;
      }

      if (roleChanged) {
        await this.revokeAllRefreshTokens(client, id);
      }

      await this.audit.log(
        {
          actorId: actor.id,
          action: roleChanged ? 'account.role_changed' : 'account.updated',
          targetType: 'user',
          targetId: id,
          metadata: roleChanged
            ? { username: input.username ?? target.username, fromRole: target.role, toRole: input.role, changedFields }
            : { username: input.username ?? target.username, changedFields },
        },
        client,
      );

      return (await this.getAccountRow(client, id))!;
    }).then((row) => this.presentAccount(row));
  }

  async resetPin(id: string, pin: string, actor: AuthenticatedUser): Promise<void> {
    const pinHash = await this.pins.hash(pin);
    await this.db.transaction(async (client) => {
      const targetResult = await client.query<UserRecord>(
        `SELECT ${USER_COLUMNS} FROM users WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const target = targetResult.rows[0];
      if (!target) throw new NotFoundException('Family member not found.');

      await client.query(
        `UPDATE users
         SET pin_hash = $1, failed_login_attempts = 0, locked_until = NULL,
             session_version = session_version + 1
         WHERE id = $2`,
        [pinHash, id],
      );
      await this.revokeAllRefreshTokens(client, id);
      await this.audit.log(
        {
          actorId: actor.id,
          action: 'account.pin_reset',
          targetType: 'user',
          targetId: id,
          metadata: { username: target.username, sessionsRevoked: true },
        },
        client,
      );
    });
  }

  async setAccountActive(id: string, active: boolean, actor: AuthenticatedUser): Promise<AccountView> {
    return this.db.transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1)', [ADMIN_MUTATION_LOCK]);
      const targetResult = await client.query<UserRecord>(
        `SELECT ${USER_COLUMNS} FROM users WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const target = targetResult.rows[0];
      if (!target) throw new NotFoundException('Family member not found.');

      if (target.is_active === active) {
        return (await this.getAccountRow(client, id))!;
      }

      if (!active) {
        if (target.id === actor.id) {
          throw new BadRequestException('You cannot disable your own account.');
        }
        if (target.role === 'ADMIN') {
          const otherAdmins = await this.countOtherActiveAdmins(client, target.id);
          if (otherAdmins === 0) {
            throw new ConflictException('At least one active administrator is required.');
          }
        }

        await client.query(
          `UPDATE users
           SET is_active = false, failed_login_attempts = 0, locked_until = NULL,
               session_version = session_version + 1
           WHERE id = $1`,
          [id],
        );
        await this.revokeAllRefreshTokens(client, id);
        await this.audit.log(
          {
            actorId: actor.id,
            action: 'account.disabled',
            targetType: 'user',
            targetId: id,
            metadata: { username: target.username, role: target.role, sessionsRevoked: true },
          },
          client,
        );
      } else {
        await client.query(
          `UPDATE users
           SET is_active = true, failed_login_attempts = 0, locked_until = NULL,
               session_version = session_version + 1
           WHERE id = $1`,
          [id],
        );
        await this.audit.log(
          {
            actorId: actor.id,
            action: 'account.reactivated',
            targetType: 'user',
            targetId: id,
            metadata: { username: target.username, role: target.role },
          },
          client,
        );
      }

      return (await this.getAccountRow(client, id))!;
    }).then((row) => this.presentAccount(row));
  }

  async revokeSessions(id: string, actor: AuthenticatedUser): Promise<void> {
    await this.db.transaction(async (client) => {
      const targetResult = await client.query<UserRecord>(
        `SELECT ${USER_COLUMNS} FROM users WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const target = targetResult.rows[0];
      if (!target) throw new NotFoundException('Family member not found.');

      await client.query('UPDATE users SET session_version = session_version + 1 WHERE id = $1', [id]);
      await this.revokeAllRefreshTokens(client, id);
      await this.audit.log(
        {
          actorId: actor.id,
          action: 'account.sessions_revoked',
          targetType: 'user',
          targetId: id,
          metadata: { username: target.username },
        },
        client,
      );
    });
  }

  async getOwnAccount(id: string): Promise<AccountView> {
    const result = await this.db.query<AccountRow>(
      `SELECT ${ACCOUNT_COLUMNS}
       FROM users u
       LEFT JOIN user_avatars av ON av.id = u.avatar_id
       WHERE u.id = $1`,
      [id],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundException('Account not found.');
    return this.presentAccount(row);
  }

  /**
   * Updates only the signed-in administrator's own display fields. The target
   * always comes from the session, never from the request, and role/is_active
   * are not writable here.
   */
  async updateOwnProfile(id: string, input: UpdateProfileDto, actor: AuthenticatedUser): Promise<AccountView> {
    const row = await this.db.transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1)', [ADMIN_MUTATION_LOCK]);
      const targetResult = await client.query<UserRecord>(
        `SELECT ${USER_COLUMNS} FROM users WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const target = targetResult.rows[0];
      if (!target) throw new NotFoundException('Account not found.');

      const setters: string[] = [];
      const params: unknown[] = [];
      const changedFields: string[] = [];
      const setColumn = (column: string, value: unknown, field: string): void => {
        params.push(value);
        setters.push(`${column} = $${params.length}`);
        changedFields.push(field);
      };

      if (input.fullName !== undefined && input.fullName !== target.full_name) {
        setColumn('full_name', input.fullName, 'fullName');
      }
      if (input.relationship !== undefined && input.relationship !== target.relationship) {
        setColumn('relationship', input.relationship, 'relationship');
      }
      if (input.username !== undefined && input.username !== target.username) {
        const duplicate = await client.query('SELECT 1 FROM users WHERE username = $1 AND id <> $2', [
          input.username,
          id,
        ]);
        if (duplicate.rowCount) {
          throw new ConflictException('That username is already in use. Choose another one.');
        }
        setColumn('username', input.username, 'username');
      }

      if (setters.length === 0) {
        return (await this.getAccountRow(client, id))!;
      }

      params.push(id);
      try {
        await client.query(`UPDATE users SET ${setters.join(', ')} WHERE id = $${params.length}`, params);
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictException('That username is already in use. Choose another one.');
        }
        throw error;
      }

      await this.audit.log(
        {
          actorId: actor.id,
          action: 'account.profile_updated',
          targetType: 'user',
          targetId: id,
          metadata: { username: input.username ?? target.username, changedFields },
        },
        client,
      );

      return (await this.getAccountRow(client, id))!;
    });
    return this.presentAccount(row);
  }

  async uploadOwnAvatar(
    userId: string,
    file: Express.Multer.File | undefined,
    actor: AuthenticatedUser,
  ): Promise<AccountView> {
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

    const storagePath = `avatars/${userId}/${randomUUID()}.${detected.extension}`;
    await this.storage.upload(storagePath, file.buffer, detected.mimeType);

    let oldPath: string | null = null;
    let row: AccountRow;
    try {
      row = await this.db.transaction(async (client) => {
        const targetResult = await client.query<UserRecord>(
          `SELECT ${USER_COLUMNS} FROM users WHERE id = $1 FOR UPDATE`,
          [userId],
        );
        if (!targetResult.rows[0]) throw new NotFoundException('Account not found.');

        const oldAvatar = await client.query<{ id: string; storage_path: string }>(
          'SELECT id, storage_path FROM user_avatars WHERE user_id = $1 FOR UPDATE',
          [userId],
        );
        oldPath = oldAvatar.rows[0]?.storage_path ?? null;
        if (oldAvatar.rows[0]) {
          await client.query('DELETE FROM user_avatars WHERE id = $1', [oldAvatar.rows[0].id]);
        }

        const inserted = await client.query<{ id: string }>(
          `INSERT INTO user_avatars (user_id, storage_path, mime_type, size_bytes)
           VALUES ($1, $2, $3, $4)
           RETURNING id`,
          [userId, storagePath, detected.mimeType, file.buffer.length],
        );
        const newAvatarId = inserted.rows[0]!.id;
        await client.query('UPDATE users SET avatar_id = $1 WHERE id = $2', [newAvatarId, userId]);

        await this.audit.log(
          {
            actorId: actor.id,
            action: 'account.avatar_updated',
            targetType: 'user',
            targetId: userId,
            metadata: { mimeType: detected.mimeType, sizeBytes: file.buffer.length },
          },
          client,
        );

        return (await this.getAccountRow(client, userId))!;
      });
    } catch (error) {
      await this.storage.remove([storagePath]).catch(() => undefined);
      throw error;
    }

    if (oldPath) {
      await this.storage.remove([oldPath]).catch((error: unknown) => {
        this.logger.warn(
          `Avatar for user ${userId} was replaced, but the old file could not be removed: ${error instanceof Error ? error.message : 'unknown error'}`,
        );
      });
    }

    return this.presentAccount(row);
  }

  async removeOwnAvatar(userId: string, actor: AuthenticatedUser): Promise<AccountView> {
    let oldPath: string | null = null;
    const row = await this.db.transaction(async (client) => {
      const targetResult = await client.query<UserRecord>(
        `SELECT ${USER_COLUMNS} FROM users WHERE id = $1 FOR UPDATE`,
        [userId],
      );
      if (!targetResult.rows[0]) throw new NotFoundException('Account not found.');

      const oldAvatar = await client.query<{ id: string; storage_path: string }>(
        'SELECT id, storage_path FROM user_avatars WHERE user_id = $1 FOR UPDATE',
        [userId],
      );
      oldPath = oldAvatar.rows[0]?.storage_path ?? null;
      if (oldAvatar.rows[0]) {
        await client.query('UPDATE users SET avatar_id = NULL WHERE id = $1', [userId]);
        await client.query('DELETE FROM user_avatars WHERE id = $1', [oldAvatar.rows[0].id]);
        await this.audit.log(
          {
            actorId: actor.id,
            action: 'account.avatar_removed',
            targetType: 'user',
            targetId: userId,
          },
          client,
        );
      }
      return (await this.getAccountRow(client, userId))!;
    });

    if (oldPath) {
      await this.storage.remove([oldPath]).catch((error: unknown) => {
        this.logger.warn(
          `Avatar for user ${userId} was removed, but the file could not be deleted: ${error instanceof Error ? error.message : 'unknown error'}`,
        );
      });
    }

    return this.presentAccount(row);
  }

  /** Returns the lock expiry when this failure triggers a lockout. */
  async registerFailedLogin(user: UserRecord): Promise<{ lockedUntil: Date | null; failedAttempts: number }> {
    const failedAttempts = user.failed_login_attempts + 1;
    const lockMs =
      failedAttempts >= 10 ? 15 * 60_000 : failedAttempts >= 7 ? 5 * 60_000 : failedAttempts >= 5 ? 60_000 : 0;
    const lockedUntil = lockMs > 0 ? new Date(Date.now() + lockMs) : null;

    await this.db.query('UPDATE users SET failed_login_attempts = $1, locked_until = $2 WHERE id = $3', [
      failedAttempts,
      lockedUntil,
      user.id,
    ]);
    return { lockedUntil, failedAttempts };
  }

  async registerLoginSuccess(userId: string): Promise<void> {
    await this.db.query(
      'UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = now() WHERE id = $1',
      [userId],
    );
  }
}
