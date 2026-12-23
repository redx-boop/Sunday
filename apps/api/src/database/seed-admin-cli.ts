import 'dotenv/config';
import { runMigrations } from './migrate';
import { seedAdmin } from './seed-admin';

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required.');

  const ssl = process.env.DATABASE_SSL === 'true';
  await runMigrations(databaseUrl, { ssl, logger: { info: () => undefined, error: console.error } });

  const fullName = process.env.ADMIN_FULL_NAME ?? 'Sunday Admin';
  const username = process.env.ADMIN_USERNAME ?? 'admin';
  const relationship = process.env.ADMIN_RELATIONSHIP ?? 'Trip organizer';
  const pin = process.env.ADMIN_PIN;
  if (!pin) {
    throw new Error('ADMIN_PIN is required. Set ADMIN_PIN (4–12 digits) in apps/api/.env or the command environment.');
  }

  const result = await seedAdmin({ fullName, username, relationship, pin }, databaseUrl, ssl);
  console.log(`Administrator created: ${result.username}. Share the PIN privately and ask them to keep it safe.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
