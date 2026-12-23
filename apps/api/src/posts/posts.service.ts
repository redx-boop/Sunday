import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { CATEGORIES, type AuthenticatedUser, type Category, type Role } from '../common/domain';
import { DatabaseService } from '../database/database.service';
import { ReactionsService, type ReactionState } from '../reactions/reactions.service';
import { UploadsService } from '../uploads/uploads.service';
import { UsersService } from '../users/users.service';
import { decodeFeedCursor, encodeFeedCursor } from './cursor';
import type { CreatePostDto } from './dto/create-post.dto';
import type { QueryPostsDto } from './dto/query-posts.dto';
import type { UpdatePostDto } from './dto/update-post.dto';

export interface PostImageView {
  id: string;
  url: string;
  caption: string | null;
}

export interface PostView {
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
  images: PostImageView[];
  reactions: ReactionState;
  commentCount: number;
}

export interface FeedPage {
  items: PostView[];
  nextCursor: string | null;
}

export interface AuthorFilter {
  id: string;
  fullName: string;
  relationship: string;
  postCount: number;
  avatarUrl: string | null;
}

export interface CategoryCount {
  category: Category;
  count: number;
}

export interface ExploreStats {
  totalPosts: number;
  totalPhotos: number;
  storytellers: number;
  categories: CategoryCount[];
  authors: AuthorFilter[];
}

interface PostRow {
  id: string;
  title: string;
  content: string;
  category: Category;
  created_at: Date;
  updated_at: Date;
  author_id: string;
  author_full_name: string;
  author_relationship: string;
  author_role: Role;
}

interface ImageRow {
  id: string;
  post_id: string | null;
  uploaded_by: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  display_order: number;
  caption: string | null;
  created_at: Date;
}

const POST_SELECT = `
  SELECT p.id, p.title, p.content, p.category, p.created_at, p.updated_at,
         u.id AS author_id, u.full_name AS author_full_name,
         u.relationship AS author_relationship, u.role AS author_role
  FROM posts p
  JOIN users u ON u.id = p.author_id
`;

function parseInstant(value: string | undefined, field: string): string | undefined {
  if (value === undefined) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException(`${field} must be a valid ISO 8601 date or timestamp.`);
  }
  return date.toISOString();
}

@Injectable()
export class PostsService {
  private readonly logger = new Logger(PostsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly uploads: UploadsService,
    private readonly reactions: ReactionsService,
    private readonly users: UsersService,
  ) {}

  async listPosts(query: QueryPostsDto, viewer: AuthenticatedUser): Promise<FeedPage> {
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (value: unknown): string => {
      params.push(value);
      return `$${params.length}`;
    };

    if (query.category) where.push(`p.category = ${add(query.category)}`);
    if (query.authorId) where.push(`p.author_id = ${add(query.authorId)}::uuid`);

    const from = parseInstant(query.from, 'from');
    const to = parseInstant(query.to, 'to');
    if (from && to && new Date(from).getTime() > new Date(to).getTime()) {
      throw new BadRequestException('The "from" date must be before the "to" date.');
    }
    if (from) where.push(`p.created_at >= ${add(from)}::timestamptz`);
    if (to) where.push(`p.created_at <= ${add(to)}::timestamptz`);

    if (query.cursor) {
      const cursor = decodeFeedCursor(query.cursor);
      where.push(`(p.created_at, p.id) < (${add(cursor.createdAt)}::timestamptz, ${add(cursor.id)}::uuid)`);
    }

    const limit = query.limit ?? 8;
    const limitParam = add(limit + 1);
    const sql = `
      ${POST_SELECT}
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT ${limitParam}
    `;

    const result = await this.db.query<PostRow>(sql, params);
    const hasMore = result.rows.length > limit;
    const pageRows = hasMore ? result.rows.slice(0, limit) : result.rows;
    const last = pageRows[pageRows.length - 1];
    const nextCursor = hasMore && last ? encodeFeedCursor(new Date(last.created_at), last.id) : null;

    return { items: await this.hydrate(pageRows, viewer.id), nextCursor };
  }

  async getPost(id: string, viewer: AuthenticatedUser): Promise<PostView> {
    const result = await this.db.query<PostRow>(`${POST_SELECT} WHERE p.id = $1`, [id]);
    const row = result.rows[0];
    if (!row) throw new NotFoundException('Entry not found.');
    const [post] = await this.hydrate([row], viewer.id);
    return post!;
  }

  async createPost(author: AuthenticatedUser, dto: CreatePostDto): Promise<PostView> {
    if (author.role === 'FAMILY_VIEWER') {
      throw new ForbiddenException('Family viewers can read and react, but cannot publish entries.');
    }
    const imageIds = dto.imageIds ?? [];

    const postId = await this.db.transaction(async (client) => {
      if (imageIds.length > 0) {
        const pending = await client.query<{ id: string }>(
          `SELECT id FROM post_images
           WHERE id = ANY($1::uuid[]) AND uploaded_by = $2 AND post_id IS NULL
           FOR UPDATE`,
          [imageIds, author.id],
        );
        if (pending.rowCount !== imageIds.length) {
          throw new BadRequestException(
            'One or more photos are missing, already used, or were not uploaded by you. Please upload them again.',
          );
        }
      }

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO posts (author_id, title, content, category)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [author.id, dto.title, dto.content, dto.category],
      );
      const newPostId = inserted.rows[0]!.id;

      for (let index = 0; index < imageIds.length; index += 1) {
        await client.query('UPDATE post_images SET post_id = $1, display_order = $2 WHERE id = $3', [
          newPostId,
          index,
          imageIds[index],
        ]);
      }
      return newPostId;
    });

    return this.getPost(postId, author);
  }

  async updatePost(id: string, dto: UpdatePostDto, editor: AuthenticatedUser): Promise<PostView> {
    if (editor.role === 'FAMILY_VIEWER') {
      throw new ForbiddenException('Family viewers cannot edit entries.');
    }
    let removedPaths: string[] = [];

    await this.db.transaction(async (client) => {
      const postResult = await client.query<{ id: string; author_id: string }>(
        'SELECT id, author_id FROM posts WHERE id = $1 FOR UPDATE',
        [id],
      );
      const post = postResult.rows[0];
      if (!post) throw new NotFoundException('Entry not found.');
      if (post.author_id !== editor.id && editor.role !== 'ADMIN') {
        throw new ForbiddenException('You can only edit your own entries.');
      }

      const setters: string[] = [];
      const params: unknown[] = [];
      const setColumn = (column: string, value: unknown): void => {
        params.push(value);
        setters.push(`${column} = $${params.length}`);
      };
      if (dto.title !== undefined) setColumn('title', dto.title);
      if (dto.content !== undefined) setColumn('content', dto.content);
      if (dto.category !== undefined) setColumn('category', dto.category);

      if (setters.length > 0) {
        params.push(id);
        await client.query(`UPDATE posts SET ${setters.join(', ')} WHERE id = $${params.length}`, params);
      }

      if (dto.imageIds !== undefined) {
        const finalIds = dto.imageIds;
        const existingResult = await client.query<ImageRow>(
          'SELECT * FROM post_images WHERE post_id = $1 ORDER BY display_order ASC, created_at ASC FOR UPDATE',
          [id],
        );
        const existing = existingResult.rows;
        const existingIds = new Set(existing.map((image) => image.id));
        const newIds = finalIds.filter((imageId) => !existingIds.has(imageId));

        if (newIds.length > 0) {
          const pending = await client.query<{ id: string }>(
            `SELECT id FROM post_images
             WHERE id = ANY($1::uuid[]) AND uploaded_by = $2 AND post_id IS NULL
             FOR UPDATE`,
            [newIds, editor.id],
          );
          if (pending.rowCount !== newIds.length) {
            throw new BadRequestException(
              'One or more new photos are missing, already used, or were not uploaded by you. Please upload them again.',
            );
          }
        }

        const keepIds = new Set(finalIds);
        const removed = existing.filter((image) => !keepIds.has(image.id));
        if (removed.length > 0) {
          await client.query('DELETE FROM post_images WHERE id = ANY($1::uuid[])', [removed.map((image) => image.id)]);
          removedPaths = removed.map((image) => image.storage_path);
        }

        for (let index = 0; index < finalIds.length; index += 1) {
          await client.query('UPDATE post_images SET post_id = $1, display_order = $2 WHERE id = $3', [
            id,
            index,
            finalIds[index],
          ]);
        }
      }
    });

    if (removedPaths.length > 0) {
      await this.uploads.removeImages(removedPaths).catch((error: unknown) => {
        this.logger.warn(
          `Entry ${id} was updated, but removed photo files could not be deleted: ${error instanceof Error ? error.message : 'unknown error'}`,
        );
      });
    }

    return this.getPost(id, editor);
  }

  async deletePost(id: string, actor: AuthenticatedUser): Promise<void> {
    if (actor.role === 'FAMILY_VIEWER') {
      throw new ForbiddenException('Family viewers cannot delete entries.');
    }
    const removedPaths = await this.db.transaction(async (client) => {
      const postResult = await client.query<{ author_id: string }>(
        'SELECT author_id FROM posts WHERE id = $1 FOR UPDATE',
        [id],
      );
      const post = postResult.rows[0];
      if (!post) throw new NotFoundException('Entry not found.');
      if (post.author_id !== actor.id && actor.role !== 'ADMIN') {
        throw new ForbiddenException('You can only delete your own entries.');
      }

      const images = await client.query<{ storage_path: string }>(
        'SELECT storage_path FROM post_images WHERE post_id = $1',
        [id],
      );
      await client.query('DELETE FROM posts WHERE id = $1', [id]);
      return images.rows.map((image) => image.storage_path);
    });

    if (removedPaths.length > 0) {
      await this.uploads.removeImages(removedPaths).catch((error: unknown) => {
        this.logger.warn(
          `Entry ${id} was deleted, but its photo files could not be removed: ${error instanceof Error ? error.message : 'unknown error'}`,
        );
      });
    }
  }

  async getFilters(): Promise<{ authors: AuthorFilter[] }> {
    return { authors: await this.loadAuthors() };
  }

  async getStats(): Promise<ExploreStats> {
    const [totalsResult, categoryResult, authors] = await Promise.all([
      this.db.query<{ total_posts: number; total_photos: number; storytellers: number }>(
        `SELECT
           (SELECT count(*)::int FROM posts) AS total_posts,
           (SELECT count(*)::int FROM post_images WHERE post_id IS NOT NULL) AS total_photos,
           (SELECT count(DISTINCT author_id)::int FROM posts) AS storytellers`,
      ),
      this.db.query<{ category: Category; count: number }>(
        'SELECT category, count(*)::int AS count FROM posts GROUP BY category',
      ),
      this.loadAuthors(),
    ]);

    const totals = totalsResult.rows[0] ?? { total_posts: 0, total_photos: 0, storytellers: 0 };
    const counts = new Map(categoryResult.rows.map((row) => [row.category, Number(row.count)]));
    return {
      totalPosts: Number(totals.total_posts),
      totalPhotos: Number(totals.total_photos),
      storytellers: Number(totals.storytellers),
      categories: CATEGORIES.map((category) => ({ category, count: counts.get(category) ?? 0 })),
      authors,
    };
  }

  private async loadAuthors(): Promise<AuthorFilter[]> {
    const result = await this.db.query<{ id: string; full_name: string; relationship: string; post_count: number }>(
      `SELECT u.id, u.full_name, u.relationship, count(p.id)::int AS post_count
       FROM users u
       JOIN posts p ON p.author_id = u.id
       GROUP BY u.id
       ORDER BY u.full_name ASC`,
    );
    const avatarUrls = await this.users.avatarUrlsForUsers(result.rows.map((row) => row.id));
    return result.rows.map((row) => ({
      id: row.id,
      fullName: row.full_name,
      relationship: row.relationship,
      postCount: Number(row.post_count),
      avatarUrl: avatarUrls.get(row.id) ?? null,
    }));
  }

  /** Loads photos, signed image URLs and reactions for a page without N+1 queries. */
  private async hydrate(rows: PostRow[], viewerId: string): Promise<PostView[]> {
    if (rows.length === 0) return [];
    const postIds = rows.map((row) => row.id);

    const imagesResult = await this.db.query<ImageRow>(
      `SELECT * FROM post_images
       WHERE post_id = ANY($1::uuid[])
       ORDER BY display_order ASC, created_at ASC`,
      [postIds],
    );

    const authorIds = [...new Set(rows.map((row) => row.author_id))];
    const [urlById, reactionStates, avatarUrls, commentCountResult] = await Promise.all([
      this.uploads.signImages(imagesResult.rows.map((image) => ({ id: image.id, storagePath: image.storage_path }))),
      this.reactions.getStates(postIds, viewerId),
      this.users.avatarUrlsForUsers(authorIds),
      this.db.query<{ post_id: string; count: number }>(
        `SELECT post_id, count(*)::int AS count
         FROM comments
         WHERE post_id = ANY($1::uuid[])
         GROUP BY post_id`,
        [postIds],
      ),
    ]);
    const commentCounts = new Map(commentCountResult.rows.map((row) => [row.post_id, Number(row.count)]));

    const imagesByPost = new Map<string, PostImageView[]>();
    for (const image of imagesResult.rows) {
      if (!image.post_id) continue;
      const list = imagesByPost.get(image.post_id) ?? [];
      list.push({ id: image.id, url: urlById.get(image.id) ?? '', caption: image.caption ?? null });
      imagesByPost.set(image.post_id, list);
    }

    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      content: row.content,
      category: row.category,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
      author: {
        id: row.author_id,
        fullName: row.author_full_name,
        relationship: row.author_relationship,
        role: row.author_role,
        avatarUrl: avatarUrls.get(row.author_id) ?? null,
      },
      images: imagesByPost.get(row.id) ?? [],
      reactions: reactionStates.get(row.id) ?? {
        summary: [],
        mine: null,
      },
      commentCount: commentCounts.get(row.id) ?? 0,
    }));
  }
}
