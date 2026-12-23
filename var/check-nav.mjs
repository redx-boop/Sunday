// Temp check for the mobile bottom navigation and the More sheet.
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE = process.env.WEB_URL ?? 'http://localhost:5173';
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = path.resolve('var/screenshots');
await fs.mkdir(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });

for (const size of [
  { name: '360', width: 360, height: 780 },
  { name: '390', width: 390, height: 844 },
]) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.includes('/api/auth/refresh')) console.log(`${size.name} console: ${m.text()}`);
  });

  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Username').fill('admin');
  await page.locator('#pin').fill('246810');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Stories from the road.' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);

  const nav = page.getByRole('navigation', { name: 'Primary mobile navigation' });
  const info = await nav.evaluate((el) => {
    const inner = el.firstElementChild;
    return {
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      innerScrollWidth: inner.scrollWidth,
      innerClientWidth: inner.clientWidth,
      tabs: Array.from(inner.children).map((c) => {
        const r = c.getBoundingClientRect();
        return `${(c.textContent ?? '').trim()}:${Math.round(r.left)}-${Math.round(r.right)}`;
      }),
    };
  });
  console.log(`\n=== ${size.name}`, JSON.stringify(info));
  await page.screenshot({ path: path.join(OUT, `nav-${size.name}-bar.png`), fullPage: false });

  await page.getByRole('button', { name: /^More/ }).click();
  await page.getByRole('dialog').waitFor();
  await page.waitForTimeout(400);
  const sheet = await page.evaluate(() => {
    const d = document.querySelector('[role=dialog]');
    const r = d.getBoundingClientRect();
    return {
      left: Math.round(r.left),
      right: Math.round(r.right),
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      vw: innerWidth,
      vh: innerHeight,
      overflow: document.documentElement.scrollWidth - innerWidth,
      items: Array.from(d.querySelectorAll('a')).map((a) => a.textContent.trim()),
    };
  });
  console.log('sheet', JSON.stringify(sheet));
  await page.screenshot({ path: path.join(OUT, `nav-${size.name}-more.png`), fullPage: false });

  await page.getByRole('dialog').getByRole('link', { name: 'Family polls' }).click();
  await page.waitForURL('**/polls');
  await page.waitForTimeout(500);
  const afterNav = await page.evaluate(() => ({
    dialogOpen: Boolean(document.querySelector('[role=dialog]')),
    moreLabel: document.querySelector('nav[aria-label="Primary mobile navigation"] button')?.textContent?.trim(),
    moreCurrent: document.querySelector('nav[aria-label="Primary mobile navigation"] button')?.getAttribute('aria-label'),
  }));
  console.log('after nav to polls', JSON.stringify(afterNav));
  await page.screenshot({ path: path.join(OUT, `nav-${size.name}-polls.png`), fullPage: false });

  await context.close();
}

await browser.close();
