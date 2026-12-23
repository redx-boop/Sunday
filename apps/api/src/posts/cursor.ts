import { BadRequestException } from '@nestjs/common';

export interface FeedCursor {
  createdAt: string;
  id: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeFeedCursor(createdAt: Date, id: string): string {
  return Buffer.from(JSON.stringify({ c: createdAt.toISOString(), i: id }), 'utf8').toString('base64url');
}

export function decodeFeedCursor(raw: string): FeedCursor {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { c?: unknown; i?: unknown };
    if (typeof parsed.c !== 'string' || typeof parsed.i !== 'string' || !UUID_PATTERN.test(parsed.i)) {
      throw new Error('bad cursor');
    }
    const date = new Date(parsed.c);
    if (Number.isNaN(date.getTime())) throw new Error('bad cursor date');
    return { createdAt: date.toISOString(), id: parsed.i };
  } catch {
    throw new BadRequestException('The pagination cursor is not valid. Reload the journal and try again.');
  }
}
