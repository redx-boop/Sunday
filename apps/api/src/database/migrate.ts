import { Client, type ClientConfig } from 'pg';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATION_LOCK_ID = 918_273_645;

export function buildPgConfig(connectionString: string, ssl: boolean): ClientConfig {
  return {
    connectionString,
    ssl: ssl ? { rejectUnauthorized: false } : false,
  };
}

export interface MigrationLogger {
  info(message: string): void;
  error(message: string): void;
}

export async function runMigrations(
  connectionString: string,
  options: { ssl?: boolean; logger?: MigrationLogger } = {},
): Promise<string[]> {
  const logger = options.logger ?? { info: console.log, error: console.error };
  const ssl = options.ssl ?? process.env.DATABASE_SSL === 'true';
  const migrationsDir = path.join(__dirname, 'migrations');

  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }

  const client = new Client(buildPgConfig(connectionString, ssl));
  await client.connect();
  const appliedNow: string[] = [];

  try {
    // Serialise migrations across API instances.
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename text PRIMARY KEY,
        checksum char(64) NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const files = fs
      .readdirSync(migrationsDir)
      .filter((file) => file.endsWith('.sql'))
      .sort();

    const existing = await client.query<{ filename: string; checksum: string }>(
      'SELECT filename, checksum FROM schema_migrations',
    );
    const applied = new Map(existing.rows.map((row) => [row.filename, row.checksum]));

    for (const file of files) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const previousChecksum = applied.get(file);

      if (previousChecksum) {
        if (previousChecksum !== checksum) {
          throw new Error(
            `Migration ${file} has changed since it was applied. Add a new migration instead of editing an old one.`,
          );
        }
        continue;
      }

      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)', [file, checksum]);
        await client.query('COMMIT');
        appliedNow.push(file);
        logger.info(`Applied migration ${file}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_ID]);
    } catch {
      // The connection may already be unusable; closing it still releases the lock.
    }
    await client.end();
  }

  return appliedNow;
}
