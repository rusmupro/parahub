import { db, now } from './db.js';

/**
 * Legal documents and consent evidence.
 *
 * The wording templates live in public/legal/*.html. Bump LEGAL_VERSION when
 * those documents change materially: every user will be asked to give fresh
 * consent. The three required documents are independent actions: accepting
 * the offer is not consent to personal-data processing, and neither is consent
 * to public distribution of the profile (152-ФЗ, ст. 9 and 10.1).
 */
export const LEGAL_VERSION = '2026-12-22-v2';
export const REQUIRED_LEGAL_DOCUMENTS = ['offer', 'pd', 'distribution'];

export const LEGAL_DOCUMENTS = [
  {
    id: 'offer',
    title: 'Пользовательское соглашение (публичная оферта)',
    short: 'Пользовательское соглашение',
    url: '/legal/offer',
  },
  {
    id: 'privacy',
    title: 'Политика в отношении обработки персональных данных',
    short: 'Политика обработки данных',
    url: '/legal/privacy',
  },
  {
    id: 'pd',
    title: 'Согласие на обработку персональных данных',
    short: 'Согласие на обработку ПД',
    url: '/legal/consent',
  },
  {
    id: 'distribution',
    title: 'Согласие на распространение персональных данных',
    short: 'Согласие на распространение ПД',
    url: '/legal/distribution',
  },
  {
    id: 'rules',
    title: 'Правила сообщества и модерации',
    short: 'Правила сообщества',
    url: '/legal/rules',
  },
  {
    id: 'recommendations',
    title: 'Правила применения рекомендательных технологий',
    short: 'Рекомендательные технологии',
    url: '/legal/recommendations',
  },
];

/** Public metadata, safe to expose to guests. */
export function legalMeta() {
  return {
    version: LEGAL_VERSION,
    required: [...REQUIRED_LEGAL_DOCUMENTS],
    documents: LEGAL_DOCUMENTS,
  };
}

/** Per-user state: which required documents were accepted for the current version. */
export function legalStatus(userId) {
  if (!userId) return { ...legalMeta(), accepted: {}, needsAcceptance: false, acceptedAt: null };
  const rows = db
    .prepare('SELECT document, accepted_at FROM legal_acceptances WHERE user_id = ? AND version = ?')
    .all(userId, LEGAL_VERSION);
  const accepted = {};
  let acceptedAt = null;
  for (const document of REQUIRED_LEGAL_DOCUMENTS) accepted[document] = false;
  for (const row of rows) {
    if (row.document in accepted) accepted[row.document] = true;
    if (row.document === 'offer' && row.accepted_at) acceptedAt = row.accepted_at;
  }
  return {
    ...legalMeta(),
    accepted,
    needsAcceptance: REQUIRED_LEGAL_DOCUMENTS.some((document) => !accepted[document]),
    acceptedAt,
  };
}

/** True only when all three separate checkboxes were confirmed. */
export function legalConsentGiven(value) {
  return Boolean(
    value &&
      value.offer === true &&
      value.pd === true &&
      value.distribution === true,
  );
}

/**
 * Persist consent evidence. IP/user-agent are kept as audit metadata for the
 * purpose of proving when and how consent was obtained (152-ФЗ, ст. 9).
 */
export function recordLegalAcceptance(userId, { ip = '', userAgent = '', source = '' } = {}) {
  const statement = db.prepare(
    `INSERT OR IGNORE INTO legal_acceptances
       (user_id, document, version, accepted_at, ip, user_agent, source)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const acceptedAt = now();
  for (const document of REQUIRED_LEGAL_DOCUMENTS) {
    statement.run(
      userId,
      document,
      LEGAL_VERSION,
      acceptedAt,
      String(ip || '').slice(0, 90),
      String(userAgent || '').slice(0, 300),
      String(source || '').slice(0, 40),
    );
  }
  return legalStatus(userId);
}
