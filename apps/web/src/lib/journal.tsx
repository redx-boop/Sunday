import {
  HeartHandshake,
  Laugh,
  MapPin,
  PlaneTakeoff,
  UtensilsCrossed,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import type { Category, ReactionEmoji, ReactionSummaryItem, Role } from '@/types/api';

export interface CategoryMeta {
  label: string;
  description: string;
  icon: LucideIcon;
  /** Small accent used by the category marker. */
  accent: string;
}

export const CATEGORY_ORDER: Category[] = ['travel', 'food', 'activities', 'funny', 'places', 'memories'];

export const CATEGORY_META: Record<Category, CategoryMeta> = {
  travel: {
    label: 'Travel update',
    description: 'Roads, harbours, and the places in between.',
    icon: PlaneTakeoff,
    accent: '#2f5d4a',
  },
  food: {
    label: 'Food',
    description: 'Meals, markets, and recipes worth keeping.',
    icon: UtensilsCrossed,
    accent: '#b47b38',
  },
  activities: {
    label: 'Activity',
    description: 'Swims, walks, games, and things we tried.',
    icon: Waves,
    accent: '#3f6d80',
  },
  funny: {
    label: 'Funny moment',
    description: 'The lines and mishaps that made everyone laugh.',
    icon: Laugh,
    accent: '#b7653f',
  },
  places: {
    label: 'Place',
    description: 'Views, stays, and corners worth remembering.',
    icon: MapPin,
    accent: '#6d5a86',
  },
  memories: {
    label: 'Family memory',
    description: 'Moments we want to hold on to.',
    icon: HeartHandshake,
    accent: '#9a5d63',
  },
};

export interface ReactionMeta {
  emoji: ReactionEmoji;
  label: string;
  ariaLabel: string;
}

export const REACTION_META: ReactionMeta[] = [
  { emoji: '❤️', label: 'Love', ariaLabel: 'React with love' },
  { emoji: '😂', label: 'Laugh', ariaLabel: 'React with laugh' },
  { emoji: '😍', label: 'Adore', ariaLabel: 'React with adore' },
  { emoji: '👍', label: 'Agree', ariaLabel: 'React with agree' },
  { emoji: '🎉', label: 'Celebrate', ariaLabel: 'React with celebrate' },
  { emoji: '🥰', label: 'Warm', ariaLabel: 'React with warm' },
];

export const ROLE_META: Record<Role, { label: string; summary: string; permissions: string[] }> = {
  ADMIN: {
    label: 'Admin',
    summary: 'Keeps the journal and the family list in order.',
    permissions: [
      'Read the whole journal, comment, reply and react',
      'Write, edit, and publish entries',
      'Edit or remove any entry and moderate any comment',
      'Create polls, announcements and timeline activities',
      'Create and manage family accounts',
      'Reset PINs, disable accounts, and revoke sessions',
    ],
  },
  TRAVELER: {
    label: 'Traveler',
    summary: 'Shares stories and photographs from the trip.',
    permissions: [
      'Read the whole journal, comment, reply and react',
      'Write, edit, and publish their own entries',
      'Edit or remove their own entries and comments',
      'Add photographs to their entries and create albums',
      'Vote in family polls',
    ],
  },
  FAMILY_VIEWER: {
    label: 'Family viewer',
    summary: 'Follows the trip from home.',
    permissions: [
      'Read published entries and announcements',
      'Browse the private family gallery',
      'Comment, reply, like comments and react to entries',
      'Vote in family polls and follow the trip timeline',
    ],
  },
};

export const ROLE_ORDER: Role[] = ['ADMIN', 'TRAVELER', 'FAMILY_VIEWER'];

export function canWrite(role: Role | undefined): boolean {
  return role === 'ADMIN' || role === 'TRAVELER';
}

export function canManagePost(
  post: { author: { id: string } },
  user: { id: string; role: Role } | null | undefined,
): boolean {
  if (!user || !canWrite(user.role)) return false;
  return user.role === 'ADMIN' || post.author.id === user.id;
}

export function canEditComment(
  comment: { author: { id: string } },
  user: { id: string; role: Role } | null | undefined,
): boolean {
  return Boolean(user && comment.author.id === user.id);
}

export function canDeleteComment(
  comment: { author: { id: string } },
  user: { id: string; role: Role } | null | undefined,
): boolean {
  if (!user) return false;
  return user.role === 'ADMIN' || comment.author.id === user.id;
}

export function canManageAlbum(
  album: { createdBy: { id: string } },
  user: { id: string; role: Role } | null | undefined,
): boolean {
  if (!user || !canWrite(user.role)) return false;
  return user.role === 'ADMIN' || album.createdBy.id === user.id;
}

export function canEditCaption(
  photo: { uploader: { id: string }; post?: { id: string } },
  postAuthorId: string | undefined,
  user: { id: string; role: Role } | null | undefined,
): boolean {
  if (!user || !canWrite(user.role)) return false;
  if (user.role === 'ADMIN') return true;
  return photo.uploader.id === user.id || (postAuthorId !== undefined && postAuthorId === user.id);
}

export function formatRelativeTime(iso: string, now = Date.now()): string {
  const then = new Date(iso).getTime();
  const diffSeconds = Math.round((then - now) / 1000);
  const abs = Math.abs(diffSeconds);
  const formatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (abs < 60) return 'just now';
  if (abs < 3600) return formatter.format(Math.round(diffSeconds / 60), 'minute');
  if (abs < 86400) return formatter.format(Math.round(diffSeconds / 3600), 'hour');
  if (abs < 604800) return formatter.format(Math.round(diffSeconds / 86400), 'day');
  return formatShortDate(iso);
}

export function formatTimeOfDay(iso: string): string {
  return new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
}

export function formatFullDate(iso: string): string {
  return new Intl.DateTimeFormat('en', { month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(iso));
}

export function formatShortDate(iso: string): string {
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(iso));
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

export function formatFeedTimestamp(iso: string): string {
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

export function getInitials(fullName: string): string {
  const parts = fullName
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

const AVATAR_TONES = [
  { background: '#dce6d8', color: '#264c3b' },
  { background: '#f0e2ca', color: '#7a5124' },
  { background: '#eadccf', color: '#6d4735' },
  { background: '#dde5ea', color: '#345166' },
  { background: '#eadfe4', color: '#634457' },
  { background: '#e7e2cd', color: '#54512e' },
];

export function avatarTone(seed: string): { background: string; color: string } {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length]!;
}

export function reactionCount(summary: ReactionSummaryItem[], emoji: ReactionEmoji): number {
  return summary.find((item) => item.emoji === emoji)?.count ?? 0;
}

export function isDateInput(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/** Converts a local calendar date (YYYY-MM-DD) to the first instant of that day as UTC ISO. */
export function startOfLocalDayIso(value: string | null | undefined): string | undefined {
  if (!isDateInput(value)) return undefined;
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  return new Date(year, month - 1, day, 0, 0, 0, 0).toISOString();
}

/** Converts a local calendar date (YYYY-MM-DD) to the last instant of that day as UTC ISO. */
export function endOfLocalDayIso(value: string | null | undefined): string | undefined {
  if (!isDateInput(value)) return undefined;
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  return new Date(year, month - 1, day, 23, 59, 59, 999).toISOString();
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
