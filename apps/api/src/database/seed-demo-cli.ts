import 'dotenv/config';
import { runMigrations } from './migrate';
import { seedDemo } from './seed-demo';

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('The demo seed is for local development only and refuses to run in production.');
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required.');
  const ssl = process.env.DATABASE_SSL === 'true';

  await runMigrations(databaseUrl, { ssl, logger: { info: () => undefined, error: console.error } });
  const result = await seedDemo(databaseUrl, { ssl, reset: process.env.DEMO_RESET === 'true' });

  console.log(`Seeded ${result.posts} demo entries with ${result.credentials.length} accounts. These are local demo PINs only:\n`);
  console.log('Role           Username   PIN      Name');
  console.log('-------------  ---------  -------  ----------------');
  for (const credential of result.credentials) {
    console.log(
      `${credential.role.padEnd(13)}  ${credential.username.padEnd(9)}  ${credential.pin.padEnd(7)}  ${credential.fullName}`,
    );
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
