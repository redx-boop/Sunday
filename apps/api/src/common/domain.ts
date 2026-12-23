export const ROLES = ['ADMIN', 'TRAVELER', 'FAMILY_VIEWER'] as const;
export type Role = (typeof ROLES)[number];

export const CATEGORIES = ['travel', 'food', 'activities', 'funny', 'places', 'memories'] as const;
export type Category = (typeof CATEGORIES)[number];

export const REACTION_EMOJIS = ['❤️', '😂', '😍', '👍', '🎉', '🥰'] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

export const MAX_POST_IMAGES = 6;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_PAGE_SIZE = 20;

export interface AuthenticatedUser {
  id: string;
  fullName: string;
  username: string;
  relationship: string;
  role: Role;
  createdAt: string;
  avatarUrl: string | null;
}

export interface UserRecord {
  id: string;
  full_name: string;
  username: string;
  relationship: string;
  role: Role;
  avatar_id: string | null;
  pin_hash: string;
  is_active: boolean;
  failed_login_attempts: number;
  locked_until: Date | null;
  last_login_at: Date | null;
  session_version: number;
  created_at: Date;
  updated_at: Date;
}

export type PublicUserRecord = Omit<UserRecord, 'pin_hash'>;

export function toAuthenticatedUser(user: PublicUserRecord): AuthenticatedUser {
  return {
    id: user.id,
    fullName: user.full_name,
    username: user.username,
    relationship: user.relationship,
    role: user.role,
    createdAt: user.created_at.toISOString(),
    avatarUrl: null,
  };
}

export function isAdmin(user: Pick<AuthenticatedUser, 'role'>): boolean {
  return user.role === 'ADMIN';
}
