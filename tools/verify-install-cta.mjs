// Verify the mobile install plate stays an install CTA (not a "how to install" text state).
const base = process.argv[2]?.replace(/\/+$/, '') || '';
let failed = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` — ${extra}` : ''}`);
  if (!ok) failed += 1;
};

// pwa.js is browser code, so exercise its pure prompt-ready contract with a tiny event-target mock.
globalThis.window = new EventTarget();
window.setTimeout = setTimeout;
window.clearTimeout = clearTimeout;
const pwa = await import('../public/js/pwa.js');
check('waitForInstallPrompt resolves false when no prompt arrives', (await pwa.waitForInstallPrompt(25)) === false);
window.__phInstallPrompt = { prompt() {}, userChoice: Promise.resolve({ outcome: 'accepted' }) };
const ready = pwa.waitForInstallPrompt(500);
window.dispatchEvent(new Event('ph-pwa-ready'));
check('waitForInstallPrompt resolves immediately after ph-pwa-ready', (await ready) === true);
check('native prompt returns accepted from deferred event', (await pwa.promptInstall())?.outcome === 'accepted');

const root = new URL('../public/', import.meta.url);
const fs = await import('node:fs/promises');
const read = async (file) => fs.readFile(file, 'utf8');
const banner = await read(new URL('js/installBanner.js', root));
const landing = await read(new URL('js/landing.js', root));
const css = await read(new URL('css/pwa-install.css', root));
check('banner always starts with an active «Установить» button', banner.includes('data-action="install-app"') && banner.includes('>Установить</button>') && banner.includes('promptInstall()'));
check('banner never switches its label to «Как установить»', !banner.includes('Как установить') && !banner.includes("textContent = 'Как установить'"));
check('browser prompt get a short readiness wait, iOS skips it', banner.includes('waitForInstallPrompt(1200)') && banner.includes('!isIOS()'));
check('fallback is a sheet opened only after native prompt is unavailable', banner.includes('openInstallGuide') && banner.includes("installHint()") && banner.includes('openSheet(sheet)'));
check('landing install buttons use same CTA flow', landing.includes('waitForInstallPrompt(1200)') && landing.includes('openInstallGuide()'));
check('install CTA styles and guide sheet are shipped', css.includes('.install-banner__action:disabled') && css.includes('.install-guide__logo') && css.includes('.install-guide__hint'));

if (base) {
  const remoteBanner = await (await fetch(`${base}/js/installBanner.js`)).text();
  const remoteLanding = await (await fetch(`${base}/js/landing.js`)).text();
  const remoteCss = await (await fetch(`${base}/css/pwa-install.css`)).text();
  check('production banner: Install CTA, native prompt + no advice-state label', remoteBanner.includes('waitForInstallPrompt(1200)') && remoteBanner.includes('promptInstall()') && remoteBanner.includes('>Установить</button>') && !remoteBanner.includes('Как установить'));
  check('production landing and styles updated', remoteLanding.includes('openInstallGuide()') && remoteCss.includes('.install-guide__hint'));
}
console.log(`\n${failed ? `${failed} failed` : 'Install CTA checks passed'}`);
process.exitCode = failed ? 1 : 0;
