import { api } from './api.js';

export const store = {
  me: null,
  subscription: null,
  capabilities: { canLike: false, canMessage: false },
  stats: null,
  referral: null,
  profile: null,
  invitedBy: null,
  identities: [],
  hasPassword: false,
  fallbackUrl: '',
  plans: [],
  rules: {},
  legal: { version: '', required: [], documents: [], accepted: {}, needsAcceptance: false },
  cities: [],
  referralCode: '',
  conversations: [],
  unreadTotal: 0,
  feed: {
    items: [],
    nextCursor: null,
    total: 0,
    filters: { city: '', gender: '', ageMin: 18, ageMax: 99, sort: 'for-you', activeToday: false, mode: 'all', category: '' },
  },
};

try {
  store.fallbackUrl = localStorage.getItem('parahub.fallbackUrl') || '';
} catch {
  /* private mode / storage unavailable */
}

const bus = new EventTarget();
export const on = (name, handler) => bus.addEventListener(name, (event) => handler(event.detail));
export const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));

export function isPremium() {
  return Boolean(store.subscription && store.subscription.active);
}

/** Direct ruble checkout/renewal is hidden unless the server explicitly enables it. */
export function directSalesEnabled() {
  return store.rules?.directSalesEnabled !== false;
}

export function applyMe(payload) {
  store.me = payload.user || null;
  store.subscription = payload.subscription || null;
  store.capabilities = payload.capabilities || { canLike: false, canMessage: false };
  store.stats = payload.stats || null;
  store.referral = payload.referral || null;
  store.profile = payload.profile || null;
  store.invitedBy = payload.invitedBy || null;
  store.identities = Array.isArray(payload.identities) ? payload.identities : [];
  store.hasPassword = Boolean(payload.hasPassword);
  if (payload.legal) store.legal = payload.legal;
  emit('me', payload);
}

export async function refreshMe() {
  const payload = await api.get('/api/auth/me');
  if (payload.plans) store.plans = payload.plans;
  if (payload.rules) store.rules = payload.rules;
  applyMe(payload);
  return payload;
}

export async function bootstrap() {
  const [me, meta] = await Promise.all([api.get('/api/auth/me'), api.get('/api/meta')]);
  store.plans = me.plans || meta.plans || [];
  store.rules = me.rules || meta.rules || {};
  store.legal = me.legal || meta.legal || store.legal;
  store.cities = meta.cities || [];
  store.showcaseCategories = meta.showcaseCategories || [];
  store.fallbackUrl = typeof meta.fallbackUrl === 'string' ? meta.fallbackUrl : '';
  try {
    if (store.fallbackUrl) localStorage.setItem('parahub.fallbackUrl', store.fallbackUrl);
    else localStorage.removeItem('parahub.fallbackUrl');
  } catch {
    /* private mode / storage unavailable */
  }
  applyMe(me);
  return { me, meta };
}

export function resetStore() {  store.me = null;
  store.subscription = null;
  store.capabilities = { canLike: false, canMessage: false };
  store.stats = null;
  store.profile = null;
  store.invitedBy = null;
  store.identities = [];
  store.hasPassword = false;
  store.conversations = [];
  store.unreadTotal = 0;
  store.feed.items = [];
  store.feed.nextCursor = null;
  emit('me', null);
}

/* The shell registers its renderer here so views can refresh the screen
   after login / payment without importing app.js (no circular imports). */
let rerenderFn = () => {};

export function setRerender(fn) {
  rerenderFn = fn;
}

export function rerender() {
  rerenderFn();
}
