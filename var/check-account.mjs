// Temp check: My account page for the admin at desktop and mobile widths.
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE = process.env.WEB_URL ?? 'http://localhost:5173';
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = path.resolve('var/screenshots');
await fs.mkdir(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
for (const size of [
  { name: 'desktop', width: 1280, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: 2,
    isMobile: size.name === 'mobile',
    hasTouch: size.name === 'mobile',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.includes('/api/auth/refresh')) errors.push(`console: ${m.text().slice(0, 200)}`);
  });
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Username').fill('admin');
  await page.locator('#pin').fill('246810');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Stories from the road.' }).waitFor({ timeout: 15000 });
  await page.goto(`${BASE}/account`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'How the family sees you.' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1200);

  const info = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - innerWidth,
    headings: Array.from(document.querySelectorAll('h2')).map((h) => h.textContent?.trim()),
    accountInfo: Array.from(document.querySelectorAll('dt')).map((dt) => `${dt.textContent}: ${dt.nextElementSibling?.textContent?.trim().slice(0, 60)}`),
    buttons: Array.from(document.querySelectorAll('button')).map((b) => b.textContent?.trim()).filter(Boolean),
  }));
  console.log(`\n=== ${size.name}`, JSON.stringify(info, null, 2));
  console.log('errors:', errors);
  await page.screenshot({ path: path.join(OUT, `account-${size.name}.png`), fullPage: true });
  await context.close();
}
await browser.close();
