import { BadRequestException } from '@nestjs/common';

export interface PageCursor {
  timestamp: string;
  id: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeCursor(timestamp: Date, id: string): string {
  return Buffer.from(JSON.stringify({ t: timestamp.toISOString(), i: id }), 'utf8').toString('base64url');
}

export function decodeCursor(raw: string, message = 'The pagination cursor is not valid. Reload and try again.'): PageCursor {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { t?: unknown; i?: unknown };
    if (typeof parsed.t !== 'string' || typeof parsed.i !== 'string' || !UUID_PATTERN.test(parsed.i)) {
      throw new Error('bad cursor');
    }
    const date = new Date(parsed.t);
    if (Number.isNaN(date.getTime())) throw new Error('bad cursor date');
    return { timestamp: date.toISOString(), id: parsed.i };
  } catch {
    throw new BadRequestException(message);
  }
}

/** Normalises an optional ISO 8601 input to a UTC ISO string, or throws a 400. */
export function parseInstant(value: string | null | undefined, field: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException(`${field} must be a valid ISO 8601 date or timestamp.`);
  }
  return date.toISOString();
}
