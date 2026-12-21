import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU' });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:4310/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1000);
const out = await page.evaluate(() => {
  const w = document.documentElement.clientWidth;
  const rows = [];
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (r.width === 0) continue;
    if (r.right > w + 1 || r.left < -1) {
      let clipped = false, p = el.parentElement;
      while (p) { const s = getComputedStyle(p); if (/(hidden|clip|auto|scroll)/.test(s.overflowX)) { clipped = true; break; } p = p.parentElement; }
      if (!clipped) rows.push({ tag: el.tagName, cls: typeof el.className === 'string' ? el.className : '', left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width) });
    }
  }
  return { scrollWidth: document.documentElement.scrollWidth, clientWidth: w, rows: rows.slice(0, 25), video: [...document.querySelectorAll('video')].map(v => ({paused:v.paused,t:v.currentTime})) };
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
