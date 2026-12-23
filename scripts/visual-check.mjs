// Development-only visual check. Requires the API and web dev server to be running.
// Usage: node scripts/visual-check.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE = process.env.WEB_URL ?? 'http://127.0.0.1:5173';
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = path.resolve('var/screenshots');
await fs.mkdir(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const problems = [];

async function settle(page) {
  await page.waitForLoadState('domcontentloaded');
  await page.waitForFunction(() => document.fonts.status === 'loaded').catch(() => undefined);
  await page
    .waitForFunction(() => Array.from(document.images).every((img) => img.complete), null, { timeout: 8000 })
    .catch(() => undefined);
  await page.waitForTimeout(500);
}

async function loadLazyImages(page) {
  await page.evaluate(async () => {
    const step = Math.max(300, Math.floor(window.innerHeight * 0.8));
    for (let y = 0; y < document.body.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    window.scrollTo(0, 0);
  });
  await page
    .waitForFunction(() => Array.from(document.images).every((img) => img.complete && img.naturalWidth > 0), null, { timeout: 10000 })
    .catch(() => problems.push(`${page.url()}: one or more images failed to load`));
  await page.waitForTimeout(250);
}

async function capture(page, name, fullPage = true) {
  await settle(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (overflow > 1) problems.push(`${name}: horizontal overflow of ${overflow}px`);
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, fullPage });
  console.log(`saved ${path.relative(process.cwd(), file)} (overflow ${overflow}px)`);
}

async function login(page, username, pin) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Username').fill(username);
  await page.locator('#pin').fill(pin);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Stories from the road.' }).waitFor({ timeout: 10000 });
}

function watch(page, label) {
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    // A first visit has no refresh cookie yet; the expected 401 is how the app learns nobody is signed in.
    if (message.location().url.includes('/api/auth/refresh')) return;
    problems.push(`${label} console error: ${message.text()} @ ${message.location().url}`);
  });
  page.on('pageerror', (error) => problems.push(`${label} page error: ${error.message}`));
}

// Desktop: traveler
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  watch(page, 'desktop-traveler');
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'The journal is open.' }).waitFor();
  await capture(page, '01-login-desktop', false);

  await page.getByLabel('Username').fill('maya');
  await page.locator('#pin').fill('135790');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Stories from the road.' }).waitFor({ timeout: 10000 });
  await page.getByRole('heading', { name: 'Morning at the harbour' }).waitFor();
  await loadLazyImages(page);
  await capture(page, '02-journal-desktop');

  await page.goto(`${BASE}/explore`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Find a thread to follow.' }).waitFor();
  await capture(page, '03-explore-desktop');

  await page.goto(`${BASE}/journal/new`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'What do you want to remember?' }).waitFor();
  await capture(page, '04-editor-desktop', false);

  await page.goto(`${BASE}/account`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Your corner of the journal.' }).waitFor();
  await capture(page, '05-account-desktop', false);

  await context.close();
}

// Desktop: admin family page + dialog
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  watch(page, 'desktop-admin');
  await login(page, 'admin', '246810');
  await page.goto(`${BASE}/family`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'The people in this journal.' }).waitFor();
  await capture(page, '06-family-desktop');

  await page.getByRole('button', { name: 'Add family member' }).click();
  await page.getByRole('dialog', { name: 'Add a family member' }).waitFor();
  await capture(page, '07-add-member-desktop', false);
  await page.keyboard.press('Escape');
  await context.close();
}

// Mobile: family viewer
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  watch(page, 'mobile-viewer');
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'The journal is open.' }).waitFor();
  await capture(page, '08-login-mobile', false);

  await page.getByLabel('Username').fill('grandma');
  await page.locator('#pin').fill('482913');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Stories from the road.' }).waitFor({ timeout: 10000 });
  await page.getByRole('heading', { name: 'Morning at the harbour' }).waitFor();
  await capture(page, '09-journal-mobile-top', false);
  await loadLazyImages(page);
  await capture(page, '09-journal-mobile', false);

  await page.getByRole('button', { name: /^Filters/ }).click();
  await page.getByRole('dialog', { name: 'Refine the journal' }).waitFor();
  await capture(page, '10-filters-mobile', false);
  await context.close();
}

await browser.close();
if (problems.length > 0) {
  console.error('\nProblems found:');
  for (const problem of problems) console.error(`- ${problem}`);
  process.exitCode = 1;
} else {
  console.log('\nNo page errors or horizontal overflow detected.');
}
