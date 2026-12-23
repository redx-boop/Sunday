import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import {
  toAuthenticatedUser,
  type AuthenticatedUser,
  type UserRecord,
} from '../common/domain';
import { AuditService } from '../audit/audit.service';
import { DatabaseService } from '../database/database.service';
import { UsersService } from '../users/users.service';
import type { ChangePinDto } from '../account/dto/change-pin.dto';
import type { AccessTokenPayload, AuthResult, RefreshTokenRow } from './auth.types';
import type { LoginDto } from './dto/login.dto';
import { PinService } from '../users/pin.service';

export const ACCESS_TOKEN_ISSUER = 'sunday-trip-journal';
export const ACCESS_TOKEN_AUDIENCE = 'sunday-trip-journal-web';

const GENERIC_LOGIN_ERROR = 'That username and PIN do not match. Check them and try again.';

function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function generateRefreshToken(): string {
  return randomBytes(48).toString('base64url');
}

function truncateUserAgent(userAgent: string | undefined): string | null {
  if (!userAgent) return null;
  return userAgent.slice(0, 255);
}

function waitMessage(lockedUntil: Date): string {
  const minutes = Math.max(1, Math.ceil((lockedUntil.getTime() - Date.now()) / 60_000));
  return `Too many tries. Please wait ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} and try again.`;
}

@Injectable()
export class AuthService {
  private readonly refreshTtlMs: number;

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly db: DatabaseService,
    private readonly users: UsersService,
    private readonly pins: PinService,
    private readonly audit: AuditService,
  ) {
    const days = Number(this.config.get('REFRESH_TOKEN_TTL_DAYS') ?? 14);
    this.refreshTtlMs = days * 24 * 60 * 60 * 1000;
  }

  getRefreshTtlMs(): number {
    return this.refreshTtlMs;
  }

  /** Validates a bearer token and re-checks live account state on every request. */
  async authenticateAccessToken(token: string): Promise<AuthenticatedUser> {
    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token);
    } catch {
      throw new UnauthorizedException('Your session has ended. Please sign in again.');
    }

    if (payload.typ !== 'access' || typeof payload.sub !== 'string' || typeof payload.sv !== 'number') {
      throw new UnauthorizedException('Your session has ended. Please sign in again.');
    }

    const user = await this.users.findById(payload.sub);
    if (!user || !user.is_active || user.session_version !== payload.sv) {
      throw new UnauthorizedException('Your session has ended. Please sign in again.');
    }

    return toAuthenticatedUser(user);
  }

  async login(dto: LoginDto, userAgent?: string): Promise<AuthResult> {
    const user = await this.users.findByUsername(dto.username);

    if (!user) {
      await this.pins.verifyDummy(dto.pin);
      throw new UnauthorizedException(GENERIC_LOGIN_ERROR);
    }

    const now = new Date();
    if (user.locked_until && user.locked_until.getTime() > now.getTime()) {
      throw new HttpException(waitMessage(user.locked_until), HttpStatus.TOO_MANY_REQUESTS);
    }

    const pinIsValid = await this.pins.verify(user.pin_hash, dto.pin);
    if (!pinIsValid) {
      const { lockedUntil } = await this.users.registerFailedLogin(user);
      if (lockedUntil) {
        throw new HttpException(waitMessage(lockedUntil), HttpStatus.TOO_MANY_REQUESTS);
      }
      throw new UnauthorizedException(GENERIC_LOGIN_ERROR);
    }

    if (!user.is_active) {
      throw new ForbiddenException('This account is disabled. Ask a family admin to turn it back on.');
    }

    await this.users.registerLoginSuccess(user.id);
    const result = await this.db.transaction((client) => this.createSession(client, user, randomUUID(), userAgent));
    return this.withAvatar(result);
  }

  /**
   * Rotates a refresh token. Reuse of an already-rotated token is treated as
   * theft: every session for that account is revoked.
   */
  async refresh(rawToken: string | undefined, userAgent?: string): Promise<AuthResult | null> {
    if (!rawToken) return null;
    const tokenHash = hashRefreshToken(rawToken);

    const result = await this.db.transaction(async (client) => {
      const initial = await client.query<RefreshTokenRow>(
        'SELECT * FROM refresh_tokens WHERE token_hash = $1',
        [tokenHash],
      );
      if (!initial.rows[0]) return null;

      // Lock order is always user first, then token rows, matching admin actions.
      const userResult = await client.query<UserRecord>(
        `SELECT id, full_name, username, relationship, role, avatar_id, pin_hash, is_active,
                failed_login_attempts, locked_until, last_login_at, session_version, created_at, updated_at
         FROM users WHERE id = $1 FOR UPDATE`,
        [initial.rows[0].user_id],
      );
      const user = userResult.rows[0];
      const tokenResult = await client.query<RefreshTokenRow>(
        'SELECT * FROM refresh_tokens WHERE id = $1 FOR UPDATE',
        [initial.rows[0].id],
      );
      const token = tokenResult.rows[0];
      if (!token) return null;

      if (token.revoked_at) {
        if (token.replaced_by_id && user) {
          await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [
            user.id,
          ]);
          await client.query('UPDATE users SET session_version = session_version + 1 WHERE id = $1', [user.id]);
        }
        return null;
      }

      if (
        !user ||
        !user.is_active ||
        new Date(token.expires_at).getTime() <= Date.now() ||
        token.session_version !== user.session_version
      ) {
        await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1', [token.id]);
        return null;
      }

      const newId = randomUUID();
      const newRaw = generateRefreshToken();
      const expiresAt = new Date(Date.now() + this.refreshTtlMs);

      await client.query(
        `INSERT INTO refresh_tokens (id, user_id, family_id, token_hash, session_version, expires_at, user_agent)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [newId, user.id, token.family_id, hashRefreshToken(newRaw), user.session_version, expiresAt, truncateUserAgent(userAgent) ?? null],
      );
      await client.query('UPDATE refresh_tokens SET revoked_at = now(), replaced_by_id = $1 WHERE id = $2', [
        newId,
        token.id,
      ]);

      const accessToken = await this.signAccessToken(user);
      return { accessToken, refreshToken: newRaw, user: toAuthenticatedUser(user) };
    });
    return result ? this.withAvatar(result) : null;
  }

  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;
    await this.db.query(
      'UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL',
      [hashRefreshToken(rawToken)],
    );
  }

  /** Returns the current user with a fresh signed avatar URL. */
  async getSessionUser(userId: string): Promise<AuthenticatedUser> {
    const user = await this.users.findById(userId);
    if (!user || !user.is_active) {
      throw new UnauthorizedException('Your session has ended. Please sign in again.');
    }
    return this.withAvatarUser(toAuthenticatedUser(user));
  }

  /**
   * Verifies the current PIN, stores the new Argon2id hash, invalidates every
   * other session and issues a fresh token pair for the calling device.
   */
  async changeOwnPin(
    userId: string,
    dto: ChangePinDto,
    actor: AuthenticatedUser,
    userAgent?: string,
  ): Promise<AuthResult> {
    const current = await this.users.findById(userId);
    if (!current || !current.is_active) {
      throw new UnauthorizedException('Your session has ended. Please sign in again.');
    }
    const currentValid = await this.pins.verify(current.pin_hash, dto.currentPin);
    if (!currentValid) {
      throw new BadRequestException('Your current PIN is not correct.');
    }
    if (dto.newPin === dto.currentPin) {
      throw new BadRequestException('Choose a PIN that is different from your current PIN.');
    }

    const pinHash = await this.pins.hash(dto.newPin);
    const result = await this.db.transaction(async (client) => {
      const updatedResult = await client.query<UserRecord>(
        `UPDATE users
         SET pin_hash = $1, failed_login_attempts = 0, locked_until = NULL,
             session_version = session_version + 1
         WHERE id = $2 AND is_active = true
         RETURNING id, full_name, username, relationship, role, avatar_id, pin_hash, is_active,
                   failed_login_attempts, locked_until, last_login_at, session_version, created_at, updated_at`,
        [pinHash, userId],
      );
      const updated = updatedResult.rows[0];
      if (!updated) {
        throw new UnauthorizedException('Your session has ended. Please sign in again.');
      }

      // End every existing session, then start one fresh session for this device.
      await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [
        userId,
      ]);

      const accessToken = await this.signAccessToken(updated);
      const refreshToken = generateRefreshToken();
      const expiresAt = new Date(Date.now() + this.refreshTtlMs);
      await client.query(
        `INSERT INTO refresh_tokens (user_id, family_id, token_hash, session_version, expires_at, user_agent)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          userId,
          randomUUID(),
          hashRefreshToken(refreshToken),
          updated.session_version,
          expiresAt,
          truncateUserAgent(userAgent) ?? null,
        ],
      );

      await this.audit.log(
        {
          actorId: actor.id,
          action: 'account.pin_changed',
          targetType: 'user',
          targetId: userId,
          metadata: { username: updated.username, sessionsRevoked: true },
        },
        client,
      );

      return { accessToken, refreshToken, user: toAuthenticatedUser(updated) };
    });

    return this.withAvatar(result);
  }

  private async withAvatarUser(user: AuthenticatedUser): Promise<AuthenticatedUser> {
    const avatarUrl = await this.users.avatarUrlForUser(user.id);
    return { ...user, avatarUrl };
  }

  private async withAvatar(result: AuthResult): Promise<AuthResult> {
    return { ...result, user: await this.withAvatarUser(result.user) };
  }

  private async createSession(
    client: PoolClient,
    user: UserRecord,
    familyId: string,
    userAgent?: string,
  ): Promise<AuthResult> {
    const accessToken = await this.signAccessToken(user);
    const refreshToken = generateRefreshToken();
    const expiresAt = new Date(Date.now() + this.refreshTtlMs);

    await client.query(
      `INSERT INTO refresh_tokens (user_id, family_id, token_hash, session_version, expires_at, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [user.id, familyId, hashRefreshToken(refreshToken), user.session_version, expiresAt, truncateUserAgent(userAgent)],
    );

    return { accessToken, refreshToken, user: toAuthenticatedUser(user) };
  }

  private signAccessToken(user: UserRecord): Promise<string> {
    return this.jwt.signAsync({
      sub: user.id,
      role: user.role,
      sv: user.session_version,
      typ: 'access',
    } satisfies AccessTokenPayload);
  }
}
