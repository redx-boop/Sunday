import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Client } from 'pg';
import { parseEnv } from '../config/env';
import { StorageService } from '../uploads/storage.service';
import { PinService } from '../users/pin.service';
import { buildPgConfig } from './migrate';

export interface DemoCredentials {
  role: string;
  fullName: string;
  username: string;
  pin: string;
}

/** Local demo data only. Never use these PINs for a real family journal. */
export const DEMO_CREDENTIALS: DemoCredentials[] = [
  { role: 'Admin', fullName: 'Sunday Admin', username: 'admin', pin: '246810' },
  { role: 'Traveler', fullName: 'Maya Sunday', username: 'maya', pin: '135790' },
  { role: 'Traveler', fullName: 'Liam Sunday', username: 'liam', pin: '778899' },
  { role: 'Family viewer', fullName: 'Grandma Ruth', username: 'grandma', pin: '482913' },
  { role: 'Family viewer', fullName: 'Grandpa Joe', username: 'grandpa', pin: '564738' },
];

interface DemoPost {
  author: string;
  title: string;
  content: string;
  category: string;
  hoursAgo: number;
  images: string[];
  reactions: { username: string; emoji: string }[];
}

const DEMO_POSTS: DemoPost[] = [
  {
    author: 'maya',
    title: 'Morning at the harbour',
    content:
      'We woke before the shutters opened and walked down to the water with warm bread in our hands.\n\nThe fishing boats were already coming in. Nobody said much. We just sat on the wall and watched the nets come up, silver and shining in the early light.',
    category: 'travel',
    hoursAgo: 3,
    images: ['harbour.webp'],
    reactions: [
      { username: 'grandma', emoji: '❤️' },
      { username: 'grandpa', emoji: '❤️' },
      { username: 'liam', emoji: '👍' },
      { username: 'admin', emoji: '❤️' },
    ],
  },
  {
    author: 'maya',
    title: 'Breakfast that lasted two hours',
    content:
      'Fresh figs, apricots, and far too much bread. The terrace looked straight out to the sea, so nobody was in a hurry to leave the table.\n\nDad said this was the best orange juice of his life. Twice.',
    category: 'food',
    hoursAgo: 27,
    images: ['breakfast.webp'],
    reactions: [
      { username: 'grandma', emoji: '😍' },
      { username: 'grandpa', emoji: '👍' },
      { username: 'admin', emoji: '❤️' },
    ],
  },
  {
    author: 'liam',
    title: 'First jump off the boat',
    content:
      'I counted to three out loud and then jumped. The water was so clear that I could see the anchor resting on the sand below.\n\nI went in four more times. The last one was a cannonball.',
    category: 'activities',
    hoursAgo: 49,
    images: ['swim.webp'],
    reactions: [
      { username: 'maya', emoji: '🎉' },
      { username: 'grandpa', emoji: '👍' },
      { username: 'admin', emoji: '❤️' },
      { username: 'grandma', emoji: '🥰' },
    ],
  },
  {
    author: 'admin',
    title: 'The path to the old village',
    content:
      'Late in the afternoon we followed the stone path uphill through olive trees. Every bend opened onto a wider view of the valley, and just as the sun touched the hills we saw the first roofs of the village.\n\nIt took us an hour longer than planned because everyone kept stopping to take photographs. Worth every extra minute.',
    category: 'places',
    hoursAgo: 73,
    images: ['viewpoint.webp', 'harbour.webp'],
    reactions: [
      { username: 'grandma', emoji: '😍' },
      { username: 'grandpa', emoji: '❤️' },
      { username: 'maya', emoji: '❤️' },
    ],
  },
  {
    author: 'liam',
    title: 'The great gelato escape',
    content:
      'The gelato was winning. A whole scoop of pistachio slid off the cone and landed on my shoe before we had even left the square.\n\nMaya laughed so hard she had to sit down on the church steps. The gelato shop owner gave me a replacement for free and told me to hold it with two hands. I did.',
    category: 'funny',
    hoursAgo: 96,
    images: [],
    reactions: [
      { username: 'grandma', emoji: '😂' },
      { username: 'grandpa', emoji: '😂' },
      { username: 'maya', emoji: '😂' },
      { username: 'admin', emoji: '😂' },
    ],
  },
  {
    author: 'maya',
    title: 'Pasta flour on everything',
    content:
      'Grandma Ruth’s pasta recipe, attempted in a very small kitchen with a view of the sea.\n\nThe first batch was too thick. The second was better. By the third, the table, the floor, and Liam’s eyebrows were all covered in flour. We ate it with simple tomato sauce and far too much cheese.',
    category: 'memories',
    hoursAgo: 121,
    images: ['pasta.webp', 'breakfast.webp', 'swim.webp'],
    reactions: [
      { username: 'grandma', emoji: '🥰' },
      { username: 'grandpa', emoji: '❤️' },
      { username: 'liam', emoji: '🎉' },
      { username: 'admin', emoji: '❤️' },
      { username: 'maya', emoji: '😍' },
    ],
  },
];

async function resolveAssetsDir(): Promise<string> {
  const candidates = [
    path.resolve(process.cwd(), 'demo-assets'),
    path.resolve(process.cwd(), 'apps/api/demo-assets'),
    path.resolve(__dirname, '../../demo-assets'),
    path.resolve(__dirname, '../../../demo-assets'),
  ];
  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // Try the next candidate.
    }
  }
  throw new Error(`Demo assets folder not found. Looked in: ${candidates.join(', ')}`);
}

function configFromEnv(): ConfigService {
  const env = parseEnv(process.env as Record<string, unknown>);
  return {
    get: (key: string) => (env as Record<string, unknown>)[key],
    getOrThrow: (key: string) => {
      const value = (env as Record<string, unknown>)[key];
      if (value === undefined || value === '') throw new Error(`Missing configuration: ${key}`);
      return value;
    },
  } as unknown as ConfigService;
}

export async function seedDemo(
  connectionString: string,
  options: { ssl?: boolean; reset?: boolean } = {},
): Promise<{ credentials: DemoCredentials[]; posts: number }> {
  const ssl = options.ssl ?? false;
  const assetsDir = await resolveAssetsDir();
  const storage = new StorageService(configFromEnv());
  const pins = new PinService();
  const client = new Client(buildPgConfig(connectionString, ssl));
  await client.connect();
  const uploadedPaths: string[] = [];

  try {
    await client.query('BEGIN');

    if (options.reset) {
      await client.query('TRUNCATE TABLE audit_logs, reactions, post_images, posts, refresh_tokens, users CASCADE');
    }

    const existing = await client.query<{ count: number }>('SELECT count(*)::int AS count FROM users');
    if ((existing.rows[0]?.count ?? 0) > 0) {
      throw new Error('Demo seed needs an empty journal. Set DEMO_RESET=true to replace local demo data.');
    }

    const userIds = new Map<string, string>();
    for (const credential of DEMO_CREDENTIALS) {
      const role = credential.role === 'Admin' ? 'ADMIN' : credential.role === 'Traveler' ? 'TRAVELER' : 'FAMILY_VIEWER';
      const relationship =
        credential.username === 'admin'
          ? 'Trip organizer'
          : credential.username === 'maya'
            ? 'Daughter'
            : credential.username === 'liam'
              ? 'Son'
              : credential.username === 'grandma'
                ? 'Grandmother'
                : 'Grandfather';
      const pinHash = await pins.hash(credential.pin);
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO users (full_name, username, relationship, role, pin_hash)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [credential.fullName, credential.username, relationship, role, pinHash],
      );
      userIds.set(credential.username, inserted.rows[0]!.id);
    }

    const now = Date.now();
    for (const demoPost of DEMO_POSTS) {
      const authorId = userIds.get(demoPost.author)!;
      const createdAt = new Date(now - demoPost.hoursAgo * 60 * 60 * 1000);
      const post = await client.query<{ id: string }>(
        `INSERT INTO posts (author_id, title, content, category, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $5)
         RETURNING id`,
        [authorId, demoPost.title, demoPost.content, demoPost.category, createdAt],
      );
      const postId = post.rows[0]!.id;

      for (let index = 0; index < demoPost.images.length; index += 1) {
        const fileName = demoPost.images[index]!;
        const bytes = await fs.readFile(path.join(assetsDir, fileName));
        const storagePath = `journal/${authorId}/${randomUUID()}.webp`;
        await storage.upload(storagePath, bytes, 'image/webp');
        uploadedPaths.push(storagePath);
        await client.query(
          `INSERT INTO post_images (post_id, uploaded_by, storage_path, mime_type, size_bytes, display_order)
           VALUES ($1, $2, $3, 'image/webp', $4, $5)`,
          [postId, authorId, storagePath, bytes.length, index],
        );
      }

      for (const reaction of demoPost.reactions) {
        const userId = userIds.get(reaction.username)!;
        await client.query(
          `INSERT INTO reactions (user_id, post_id, emoji, created_at)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (user_id, post_id) DO NOTHING`,
          [userId, postId, reaction.emoji, new Date(createdAt.getTime() + 30 * 60 * 1000)],
        );
      }
    }

    await client.query('COMMIT');
    return { credentials: DEMO_CREDENTIALS, posts: DEMO_POSTS.length };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    await storage.remove(uploadedPaths).catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

