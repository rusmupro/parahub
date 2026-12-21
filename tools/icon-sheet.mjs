import fs from 'node:fs';
import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const src = fs.readFileSync('public/js/icons.js', 'utf8');
const names = [...src.matchAll(/^  ([a-z]+):/gm)].map(m => m[1]);
console.log('names', names.length, names.join(','));
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1100, height: 1250 }, deviceScaleFactor: 1.5 });
await page.goto('http://127.0.0.1:4310/api/health');
await page.evaluate(async (names) => {
  const ui = await import('/js/ui.js');
  const cells = names.map(n => `<div class="cell"><div class="big">${ui.icon(n)}</div><span>${n}</span></div>`).join('');
  const mids = names.map(n => `<div class="mcell">${ui.icon(n)}</div>`).join('');
  const smalls = names.map(n => `<div class="scell">${ui.icon(n)}</div>`).join('');
  document.documentElement.innerHTML = `<head><style>
    html,body{margin:0;background:#0b0e0f;color:#dceeed;font-family:Segoe UI,sans-serif}
    .grid{display:grid;grid-template-columns:repeat(8,1fr);gap:8px;padding:24px}
    .cell{display:flex;flex-direction:column;align-items:center;gap:8px;padding:14px 4px 8px;border:1px solid #1c2a2c;border-radius:18px;background:#101617}
    .big svg{width:44px;height:44px;color:#e9fbfa}
    .cell span{font-size:11px;color:#8aa1a3}
    .row{display:flex;flex-wrap:wrap;gap:20px;padding:8px 24px 20px;color:#dceeed}
    .mcell svg{width:23px;height:23px}
    .scell svg{width:15px;height:15px}
    h3{padding:0 24px;color:#9fb3b4;margin:14px 0 4px;font-weight:500}
    .inline{display:flex;gap:14px;align-items:center;padding:10px 24px;color:#dceeed}
    .btn{background:#0abab5;color:#042222;border-radius:999px;padding:10px 20px;font-weight:800;display:flex;gap:8px;align-items:center;font-size:12px}
    .btn svg{width:18px;height:18px}
  </style></head><body>
    <div class="grid">${cells}</div>
    <h3>23px — tab bar / icon buttons</h3><div class="row">${mids}</div>
    <h3>15px — rows / badges</h3><div class="row">${smalls}</div>
    <div class="inline"><div class="btn">${ui.icon('plus')} Продлить · 899 ₽</div><div class="btn" style="background:#eefbfa">${ui.icon('lock')} Оплатить</div></div>
  </body>`;
}, names);
await page.waitForTimeout(300);
await page.screenshot({ path: 'shots/icons-sheet-new.png', fullPage: true });
await browser.close();
console.log('sheet done');
