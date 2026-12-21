/** Hash router helpers shared by the shell and the views. */

export function currentPath() {
  const hash = location.hash || '#/feed';
  return hash.startsWith('#/') ? hash.slice(1) : hash;
}

export function navigate(path) {
  const next = path.startsWith('#') ? path : `#${path}`;
  if (location.hash === next) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  location.hash = next;
}

export function back(fallback = '/feed') {
  if (history.length > 1) history.back();
  else navigate(fallback);
}
