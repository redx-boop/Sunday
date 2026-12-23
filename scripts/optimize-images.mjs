// One-off asset optimisation helper. Run with: node scripts/optimize-images.mjs
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const jobs = [
  { input: 'apps/web/public/images/login-hero.jpg', output: 'apps/web/public/images/login-hero.webp', width: 900, quality: 78 },
  { input: 'apps/api/demo-assets/hero.jpg', output: 'apps/api/demo-assets/hero.webp', width: 900, quality: 78 },
  { input: 'apps/api/demo-assets/harbour.jpg', output: 'apps/api/demo-assets/harbour.webp', width: 1184, quality: 76 },
  { input: 'apps/api/demo-assets/breakfast.jpg', output: 'apps/api/demo-assets/breakfast.webp', width: 1184, quality: 76 },
  { input: 'apps/api/demo-assets/swim.jpg', output: 'apps/api/demo-assets/swim.webp', width: 1184, quality: 76 },
  { input: 'apps/api/demo-assets/viewpoint.jpg', output: 'apps/api/demo-assets/viewpoint.webp', width: 1184, quality: 76 },
  { input: 'apps/api/demo-assets/pasta.jpg', output: 'apps/api/demo-assets/pasta.webp', width: 1184, quality: 76 },
];

for (const job of jobs) {
  if (!fs.existsSync(job.input)) continue;
  await sharp(job.input).resize({ width: job.width, withoutEnlargement: true }).webp({ quality: job.quality }).toFile(job.output);
  const before = fs.statSync(job.input).size;
  const after = fs.statSync(job.output).size;
  console.log(`${path.basename(job.output)}: ${(before / 1024).toFixed(0)} KB -> ${(after / 1024).toFixed(0)} KB`);
}
