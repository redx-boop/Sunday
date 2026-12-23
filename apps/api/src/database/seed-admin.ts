import { Client } from 'pg';
import { z } from 'zod';
import { PIN_PATTERN } from '../users/dto/create-user.dto';
import { PinService } from '../users/pin.service';
import { buildPgConfig } from './migrate';

const seedAdminSchema = z.object({
  fullName: z.string().trim().min(2).max(80),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9._-]{2,23}$/, 'Username must be 3–24 characters: lowercase letters, numbers, dots, dashes or underscores.'),
  relationship: z.string().trim().min(2).max(60),
  pin: z.string().regex(PIN_PATTERN, 'PIN must be 4 to 12 digits.'),
});

export type SeedAdminInput = z.infer<typeof seedAdminSchema>;

export async function seedAdmin(
  input: SeedAdminInput,
  connectionString: string,
  ssl = false,
): Promise<{ username: string }> {
  const parsed = seedAdminSchema.parse(input);
  const pinHash = await new PinService().hash(parsed.pin);
  const client = new Client(buildPgConfig(connectionString, ssl));
  await client.connect();
  try {
    const existing = await client.query('SELECT 1 FROM users WHERE username = $1', [parsed.username]);
    if (existing.rowCount) {
      throw new Error(`An account with username "${parsed.username}" already exists.`);
    }
    await client.query(
      `INSERT INTO users (full_name, username, relationship, role, pin_hash)
       VALUES ($1, $2, $3, 'ADMIN', $4)`,
      [parsed.fullName, parsed.username, parsed.relationship, pinHash],
    );
    return { username: parsed.username };
  } finally {
    await client.end();
  }
}
