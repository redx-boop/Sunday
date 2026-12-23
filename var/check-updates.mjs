// Temp check for the Updates (notifications) page at several widths.
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE = process.env.WEB_URL ?? 'http://127.0.0.1:5173';
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = path.resolve('var/screenshots');
await fs.mkdir(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const sizes = [
  { name: 'mobile-360', width: 360, height: 780, mobile: true },
  { name: 'mobile-390', width: 390, height: 844, mobile: true },
  { name: 'tablet-768', width: 768, height: 1024, mobile: false },
  { name: 'desktop-1440', width: 1440, height: 1000, mobile: false },
];

for (const size of sizes) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: size.mobile ? 2 : 1,
    isMobile: size.mobile,
    hasTouch: size.mobile,
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`));
  await page.route('**/api/notifications?**', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        items: [
          {
            id: 'n1',
            type: 'COMMENT_ON_POST',
            readAt: null,
            createdAt: new Date(Date.now() - 3600e3).toISOString(),
            actor: { id: 'u1', fullName: 'Grandma Rosa', role: 'VIEWER' },
            post: { id: 'p1', title: 'Morning at the harbour with a very long title that should wrap on small screens' },
            commentPreview: 'This photo made my whole morning. Thank you for sharing it with us all, it is beautiful.',
          },
          {
            id: 'n2',
            type: 'REACTION_ON_POST',
            readAt: new Date().toISOString(),
            createdAt: new Date(Date.now() - 7200e3).toISOString(),
            actor: { id: 'u2', fullName: 'Leo', role: 'TRAVELER' },
            post: { id: 'p2', title: 'Ferry to the island' },
          },
        ],
        nextCursor: null,
        unreadCount: 1,
      }),
    }),
  );
  await page.route('**/api/announcements?**', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        items: [
          {
            id: 'a1',
            title: 'Early start tomorrow',
            body: 'We leave at 6:30 for the ferry. Bring a warm layer and a bottle of water for the crossing.',
            createdAt: new Date(Date.now() - 1800e3).toISOString(),
            author: { id: 'u0', fullName: 'Sunday Admin', role: 'ADMIN' },
          },
        ],
        nextCursor: null,
      }),
    }),
  );
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Username').fill('admin');
  await page.locator('#pin').fill('246810');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Stories from the road.' }).waitFor({ timeout: 15000 });
  await page.goto(`${BASE}/notifications`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Your notifications' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1200);

  const report = await page.evaluate(() => {
    const doc = document.documentElement;
    const vw = window.innerWidth;
    const offenders = [];
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > vw + 1 || r.left < -1) {
        const style = getComputedStyle(el);
        offenders.push({
          tag: el.tagName.toLowerCase(),
          cls: (el.getAttribute('class') ?? '').slice(0, 120),
          text: (el.textContent ?? '').trim().slice(0, 60),
          left: Math.round(r.left),
          right: Math.round(r.right),
          w: Math.round(r.width),
          overflowX: style.overflowX,
        });
      }
    }
    return {
      scrollWidth: doc.scrollWidth,
      innerWidth: vw,
      overflow: doc.scrollWidth - vw,
      offenders: offenders.slice(0, 25),
    };
  });
  console.log(`\n=== ${size.name} (${size.width}px) overflow=${report.overflow}`);
  for (const o of report.offenders) console.log(JSON.stringify(o));
  const file = path.join(OUT, `updates-${size.name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  if (size.mobile) {
    await page.screenshot({ path: path.join(OUT, `updates-${size.name}-viewport.png`), fullPage: false });
    await page.getByRole('button', { name: 'New announcement' }).click();
    await page.getByRole('dialog', { name: 'New announcement' }).waitFor();
    const dlg = await page.evaluate(() => {
      const d = document.querySelector('[role=dialog]');
      const r = d.getBoundingClientRect();
      return { left: Math.round(r.left), right: Math.round(r.right), vw: window.innerWidth, overflow: document.documentElement.scrollWidth - window.innerWidth };
    });
    console.log('dialog', JSON.stringify(dlg));
    await page.screenshot({ path: path.join(OUT, `updates-${size.name}-dialog.png`), fullPage: false });
  }
  console.log(`saved ${path.relative(process.cwd(), file)}`);
  await context.close();
}

await browser.close();
