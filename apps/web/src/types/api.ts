export type Role = 'ADMIN' | 'TRAVELER' | 'FAMILY_VIEWER';
export type Category = 'travel' | 'food' | 'activities' | 'funny' | 'places' | 'memories';
export type ReactionEmoji = '❤️' | '😂' | '😍' | '👍' | '🎉' | '🥰';

export interface User {
  id: string;
  fullName: string;
  username: string;
  relationship: string;
  role: Role;
  createdAt: string;
  avatarUrl: string | null;
}

export interface AuthPayload {
  accessToken: string;
  user: User;
}

export interface Account {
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

export interface PostImage {
  id: string;
  url: string;
  caption: string | null;
}

export interface ReactionSummaryItem {
  emoji: ReactionEmoji;
  count: number;
}

export interface ReactionState {
  summary: ReactionSummaryItem[];
  mine: ReactionEmoji | null;
}

export interface Post {
  id: string;
  title: string;
  content: string;
  category: Category;
  createdAt: string;
  updatedAt: string;
  author: {
    id: string;
    fullName: string;
    relationship: string;
    role: Role;
    avatarUrl: string | null;
  };
  images: PostImage[];
  reactions: ReactionState;
  commentCount: number;
}

export interface FeedPage {
  items: Post[];
  nextCursor: string | null;
}

export interface AuthorFilter {
  id: string;
  fullName: string;
  relationship: string;
  postCount: number;
  avatarUrl: string | null;
}

export interface FiltersResponse {
  authors: AuthorFilter[];
}

export interface CategoryCount {
  category: Category;
  count: number;
}

export interface StatsResponse {
  totalPosts: number;
  totalPhotos: number;
  storytellers: number;
  categories: CategoryCount[];
  authors: AuthorFilter[];
}

export interface UploadedImage {
  id: string;
  url: string;
}

export interface CommentAuthor {
  id: string;
  fullName: string;
  relationship: string;
  role: Role;
  avatarUrl: string | null;
}

export interface Comment {
  id: string;
  postId: string;
  parentId: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
  author: CommentAuthor;
  likeCount: number;
  likedByMe: boolean;
  replies: Comment[];
}

export interface CommentPage {
  items: Comment[];
  nextCursor: string | null;
}

export interface CommentLikeState {
  likeCount: number;
  likedByMe: boolean;
}

export type NotificationType = 'COMMENT_ON_POST' | 'REPLY_TO_COMMENT' | 'REACTION_ON_POST' | 'ANNOUNCEMENT';

export interface AppNotification {
  id: string;
  type: NotificationType;
  createdAt: string;
  readAt: string | null;
  actor: { id: string; fullName: string; relationship: string; avatarUrl: string | null } | null;
  post: { id: string; title: string } | null;
  announcement: { id: string; title: string } | null;
  commentPreview: string | null;
}

export interface NotificationPage {
  items: AppNotification[];
  nextCursor: string | null;
  unreadCount: number;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  author: { id: string; fullName: string; relationship: string };
}

export interface AnnouncementPage {
  items: Announcement[];
  nextCursor: string | null;
}

export interface GalleryPhoto {
  id: string;
  url: string;
  caption: string | null;
  createdAt: string;
  uploader: { id: string; fullName: string; relationship: string };
  post: { id: string; title: string };
  albumIds: string[];
}

export interface GalleryAlbum {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: { id: string; fullName: string };
  photoCount: number;
  cover: { id: string; url: string } | null;
}

export interface GalleryUploader {
  id: string;
  fullName: string;
  relationship: string;
  photoCount: number;
}

export interface GalleryPhotoPage {
  items: GalleryPhoto[];
  nextCursor: string | null;
}

export interface PollOption {
  id: string;
  label: string;
  voteCount: number;
  percentage: number;
}

export interface Poll {
  id: string;
  question: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  status: 'open' | 'closed';
  createdBy: { id: string; fullName: string; relationship: string };
  totalVotes: number;
  options: PollOption[];
  myVoteOptionId: string | null;
}

export interface PollPage {
  items: Poll[];
  nextCursor: string | null;
}

export interface TimelineEvent {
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
  items: TimelineEvent[];
  nextCursor: string | null;
}
