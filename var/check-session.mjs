// Temp check: what happens to the unread-count poll when the session ends.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';

const BASE = process.env.WEB_URL ?? 'http://localhost:5173';
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext();
const page = await context.newPage();

const events = [];
page.on('console', (m) => {
  if (m.type() === 'error' && m.text().includes('/api/')) events.push(`console: ${m.text().slice(0, 180)}`);
});
page.on('response', (r) => {
  if (r.url().includes('/api/')) events.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`);
});

await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.getByLabel('Username').fill('maya');
await page.locator('#pin').fill('135790');
await page.getByRole('button', { name: 'Sign in' }).click();
await page.getByRole('heading', { name: 'Stories from the road.' }).waitFor({ timeout: 15000 });
await page.waitForTimeout(1500);
console.log('after login:', events);

// End the session on the server (like an admin revoking sessions).
execFileSync('docker', [
  'exec', 'stj-db', 'psql', '-U', 'stj', '-d', 'stj', '-c',
  "UPDATE users SET session_version = session_version + 1 WHERE username = 'maya';",
], { stdio: 'inherit' });

events.length = 0;
console.log('waiting 70s for the next poll...');
await page.waitForTimeout(70000);
console.log('after poll:', events);
console.log('url:', page.url());
console.log('heading:', await page.locator('h1, h2').first().textContent().catch(() => 'none'));
await context.close();
await browser.close();
