import 'dotenv/config';
import { runMigrations } from './migrate';

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required. Copy apps/api/.env.example to apps/api/.env first.');
  }
  const applied = await runMigrations(databaseUrl);
  if (applied.length === 0) {
    console.log('Database is already up to date.');
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
