import type { AuthenticatedUser, Role } from '../common/domain';

export interface AccessTokenPayload {
  sub: string;
  role: Role;
  sv: number;
  typ: 'access';
  iat?: number;
  exp?: number;
}

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
  user: AuthenticatedUser;
}

export interface RefreshTokenRow {
  id: string;
  user_id: string;
  family_id: string;
  token_hash: string;
  session_version: number;
  expires_at: Date;
  revoked_at: Date | null;
  replaced_by_id: string | null;
  user_agent: string | null;
  created_at: Date;
}
