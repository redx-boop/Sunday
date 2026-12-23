// Temp check: unread-count polling stops on errors and signs out on a real 401.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';

const BASE = process.env.WEB_URL ?? 'http://localhost:5173';
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });

async function login(page) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Username').fill('maya');
  await page.locator('#pin').fill('135790');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Stories from the road.' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(500);
}

// 1. API error (502) on the poll: it must not repeat.
{
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.clock.install();
  let hits = 0;
  await login(page);
  await page.route('**/api/notifications/unread-count', (route) => {
    hits += 1;
    return route.fulfill({ status: 502, contentType: 'application/json', body: '{"message":"Bad Gateway"}' });
  });
  await page.clock.fastForward('01:05');
  await page.waitForTimeout(500);
  const afterFirst = hits;
  await page.clock.fastForward('03:00');
  await page.waitForTimeout(500);
  console.log('502 case: hits after 1 poll =', afterFirst, '| hits 3 min later =', hits);
  await context.close();
}

// 2. Real 401 (session revoked on server): signs out once and stops.
{
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.clock.install();
  const calls = [];
  page.on('response', (r) => {
    if (r.url().includes('/api/') && (r.status() === 401 || r.url().includes('unread-count'))) {
      calls.push(`${r.status()} ${new URL(r.url()).pathname}`);
    }
  });
  await login(page);
  execFileSync('docker', [
    'exec', 'stj-db', 'psql', '-U', 'stj', '-d', 'stj', '-c',
    "UPDATE users SET session_version = session_version + 1 WHERE username = 'maya';",
  ]);
  calls.length = 0;
  await page.clock.fastForward('01:05');
  await page.waitForTimeout(1000);
  await page.clock.fastForward('03:00');
  await page.waitForTimeout(1000);
  console.log('401 case: calls =', calls);
  console.log('401 case: url =', page.url());
  await context.close();
}

await browser.close();
