/** First-touch traffic source for signup analytics (kept same-origin). */
export function captureSignupSource() {
  try {
    const params = new URLSearchParams(location.search);
    let source = (params.get('utm_source') || params.get('from') || '').trim().toLowerCase();
    if (!source && params.get('ref')) source = 'referral';
    if (!source && document.referrer) {
      try {
        const host = new URL(document.referrer).hostname.replace(/^www\./, '');
        if (host && host !== location.hostname) source = host;
      } catch {
        /* malformed referrer */
      }
    }
    if (source) localStorage.setItem('parahub.signupSource', source.slice(0, 60));
  } catch {
    /* private mode / storage unavailable */
  }
}

export function getSignupSource() {
  try {
    return localStorage.getItem('parahub.signupSource') || '';
  } catch {
    return '';
  }
}

export function clearSignupSource() {
  try {
    localStorage.removeItem('parahub.signupSource');
  } catch {
    /* ignore */
  }
}

export function trackVisit() {
  try {
    let visitorId = localStorage.getItem('parahub.visitorId');
    if (!/^[a-zA-Z0-9-]{16,80}$/.test(visitorId || '')) {
      visitorId =
        (typeof crypto !== 'undefined' && crypto.randomUUID?.()) ||
        `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
      localStorage.setItem('parahub.visitorId', visitorId);
    }
    void fetch('/api/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId, source: getSignupSource() }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* analytics is optional and never blocks the app */
  }
}
