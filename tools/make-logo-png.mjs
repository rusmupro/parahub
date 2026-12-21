import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox'] });

const img = (name) => fs.readFileSync(path.join('public/img', name), 'utf8');
const vb = (svg) => svg.match(/viewBox="([^"]+)"/)[1].trim().split(/\s+/).map(Number);

async function shotSvg(svg, out, width, height, pad = 0) {
  const url = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><style>html,body{margin:0;width:100%;height:100%;background:transparent;overflow:hidden}img{display:block;width:${width - pad * 2}px;height:${height - pad * 2}px;margin:${pad}px;object-fit:contain}</style><img src="${url}">`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: out, omitBackground: true });
  await page.close();
}

const logoSvg = img('logo.svg');
let [, , lw, lh] = vb(logoSvg);
const LW = Math.round(lw * 2), LH = Math.round(lh * 2);
await shotSvg(logoSvg, 'public/img/logo.png', LW, LH);
console.log('logo.png', LW, LH);

const markSvg = img('logo-mark.svg');
await shotSvg(markSvg, 'public/img/logo-mark.png', 512, 512, 40);
await shotSvg(markSvg, 'public/img/logo-mark-128.png', 128, 128, 10);
console.log('mark pngs done');
await browser.close();
