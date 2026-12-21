import fs from 'node:fs';
import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox'] });
const svg = fs.readFileSync('public/img/logo-mark.svg', 'utf8');
const url = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
async function shot(out, size, pad) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><style>html,body{margin:0;width:100%;height:100%;background:transparent;overflow:hidden}img{display:block;width:${size - pad * 2}px;height:${size - pad * 2}px;margin:${pad}px;object-fit:contain}</style><img src="${url}">`);
  await page.waitForTimeout(250);
  await page.screenshot({ path: out, omitBackground: true });
  await page.close();
  console.log(out);
}
await shot('public/img/icon-192.png', 192, 16);
await shot('public/img/icon-512.png', 512, 40);
await shot('public/img/icon-maskable-512.png', 512, 100);
await shot('public/img/apple-touch-icon.png', 180, 18);
await browser.close();
