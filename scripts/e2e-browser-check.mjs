// Development-only browser flow against the real API and local database.
// Usage: node scripts/e2e-browser-check.mjs  (API + web dev server must be running)
import { chromium } from 'playwright-core';

const BASE = process.env.WEB_URL ?? 'http://127.0.0.1:5173';
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const title = `Browser walkthrough ${Date.now()}`;
const editedTitle = `${title} (edited)`;
const problems = [];

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
page.on('console', (message) => {
  if (message.type() !== 'error') return;
  if (message.location().url.includes('/api/auth/refresh')) return;
  problems.push(`console: ${message.text()} @ ${message.location().url}`);
});
page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
page.on('response', (response) => {
  if (response.url().includes('/api/') && response.status() >= 400 && !response.url().includes('/api/auth/refresh')) {
    problems.push(`HTTP ${response.status()} ${response.request().method()} ${response.url()}`);
  }
});

try {
  // Sign in as a traveler.
  await page.goto(`${BASE}/login`);
  await page.locator('#username').fill('maya');
  await page.locator('#pin').fill('135790');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Stories from the road.' }).waitFor();
  console.log('ok: signed in as traveler');

  // Compose and publish with two photos.
  await page.goto(`${BASE}/journal/new`);
  await page.locator('#post-title').fill(title);
  await page.getByRole('button', { name: 'Family memory' }).click();
  await page.locator('#post-content').fill('A real browser wrote this entry, uploaded photos, and then tidied up after itself.');
  await page.locator('input[type=file]').setInputFiles(['apps/api/demo-assets/swim.webp', 'apps/api/demo-assets/breakfast.webp']);
  await page.getByRole('button', { name: 'Remove photo 2' }).waitFor();
  await page.waitForFunction(() => document.querySelectorAll('[aria-label^="Remove photo"]').length === 2);
  await page.getByRole('button', { name: 'Publish entry' }).waitFor();
  await page.waitForFunction(() => {
    const button = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Publish entry'));
    return button && !button.disabled;
  });
  await page.getByRole('button', { name: 'Publish entry' }).click();
  await page.waitForURL('**/journal', { timeout: 15000 });
  const article = page.locator('article').filter({ has: page.getByRole('heading', { name: title }) });
  await article.waitFor({ timeout: 10000 });
  const firstImage = article.locator('img').first();
  await firstImage.waitFor();
  await page.waitForFunction(
    (headingText) => {
      const node = Array.from(document.querySelectorAll('article')).find((a) => a.querySelector('h2')?.textContent === headingText);
      const img = node?.querySelector('img');
      return Boolean(img && img.complete && img.naturalWidth > 0);
    },
    title,
    { timeout: 10000 },
  );
  const src = await firstImage.getAttribute('src');
  if (!src || !src.includes('/api/uploads/local/')) throw new Error(`Unexpected image source: ${src}`);
  console.log('ok: published a two-photo entry and photos load from private storage route');

  // React to the new entry.
  const heart = article.getByRole('group', { name: 'Reactions' }).getByRole('button').first();
  await heart.click();
  await page.waitForFunction(
    (headingText) => {
      const node = Array.from(document.querySelectorAll('article')).find((a) => a.querySelector('h2')?.textContent === headingText);
      return node?.querySelector('button[aria-pressed="true"]') !== null;
    },
    title,
  );
  console.log('ok: reaction added on the new entry');

  // Edit the title.
  await article.getByRole('link', { name: `Edit ${title}` }).click();
  await page.getByRole('heading', { name: 'Refine your entry.' }).waitFor();
  await page.locator('#post-title').fill(editedTitle);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.waitForURL('**/journal', { timeout: 10000 });
  await page.getByRole('heading', { name: editedTitle }).waitFor({ timeout: 10000 });
  console.log('ok: author edited the entry');

  // Open the photo lightbox and close it.
  const editedArticle = page.locator('article').filter({ has: page.getByRole('heading', { name: editedTitle }) });
  await editedArticle.getByRole('button', { name: /^Open photo 1 of 2/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 5000 });
  console.log('ok: photo lightbox opens and closes');

  // Delete the entry.
  await editedArticle.getByRole('button', { name: `Delete ${editedTitle}` }).click();
  const confirm = page.getByRole('alertdialog');
  await confirm.waitFor();
  await confirm.getByRole('button', { name: 'Remove entry' }).click();
  await editedArticle.waitFor({ state: 'detached', timeout: 10000 });
  console.log('ok: entry deleted after confirmation');

  // Admin page against the real backend.
  await context.clearCookies();
  await page.goto(`${BASE}/login`);
  await page.locator('#username').fill('admin');
  await page.locator('#pin').fill('246810');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Stories from the road.' }).waitFor();
  await page.goto(`${BASE}/family`);
  await page.getByRole('region', { name: 'Family accounts' }).waitFor();
  await page.getByText('Grandma Ruth').waitFor();
  console.log('ok: admin family page lists real accounts');
} catch (error) {
  problems.push(`flow failed: ${error instanceof Error ? error.message : String(error)}`);
  await page.screenshot({ path: 'var/screenshots/e2e-failure.png', fullPage: true }).catch(() => undefined);
} finally {
  await browser.close();
}

if (problems.length > 0) {
  console.error('\nProblems:');
  for (const problem of problems) console.error(`- ${problem}`);
  process.exitCode = 1;
} else {
  console.log('\nBrowser flow passed with no console errors or failed API calls.');
}
