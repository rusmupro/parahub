import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox'] });

async function check(name, viewport, dpr, shots) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, locale: 'ru-RU' });
  const page = await ctx.newPage();
  const errs = []; const failed = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  page.on('requestfailed', r => failed.push(r.url() + ' :: ' + r.failure()?.errorText));
  await page.goto('http://127.0.0.1:4310/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  console.log(name, 'title:', await page.title());
  console.log(name, 'h1:', (await page.locator('h1').innerText()).replace(/\n/g,' | '));
  // scroll to bottom in steps so every reveal fires
  const total = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < total; y += Math.round(viewport.height * 0.7)) {
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    await page.waitForTimeout(160);
  }
  await page.waitForTimeout(500);
  const stats = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    reveal: document.querySelectorAll('.reveal').length,
    visible: document.querySelectorAll('.reveal.is-visible').length,
    videos: [...document.querySelectorAll('video')].map(v => ({ src: v.getAttribute('src'), t: Number(v.currentTime.toFixed(1)), dur: v.duration, paused: v.paused, muted: v.muted })),
    icons: document.querySelectorAll('[data-icon] svg').length,
    overflowing: document.documentElement.scrollWidth > window.innerWidth + 1,
  }));
  console.log(name, JSON.stringify(stats));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.screenshot({ path: shots.full, fullPage: true });
  await page.screenshot({ path: shots.hero });
  // PWA bits
  const pwa = await page.evaluate(async () => {
    const m = await (await fetch('/manifest.webmanifest')).json();
    let scope = null;
    try { const reg = await navigator.serviceWorker.ready; scope = reg.scope; } catch (e) { scope = 'ERR ' + e.message; }
    return { manifest: m.short_name, icons: m.icons?.map(i => i.sizes + ':' + i.purpose), start: m.start_url, display: m.display, scope, canPrompt: !!window.__phInstallPrompt };
  });
  console.log(name, 'pwa:', JSON.stringify(pwa));
  console.log(name, 'errors:', errs.length, errs.slice(0, 4), 'failed:', failed.length, failed.slice(0, 3));
  await ctx.close();
}

await check('desktop', { width: 1440, height: 900 }, 1, { full: 'shots/landing-desktop.png', hero: 'shots/landing-desktop-hero.png' });
await check('mobile', { width: 390, height: 844 }, 2, { full: 'shots/landing-mobile.png', hero: 'shots/landing-mobile-hero.png' });
await browser.close();
