/** Trust & safety primitives for PARAHUB profiles: reports and mutual blocks. */
import { db, uid, now } from './db.js';

db.exec(`
CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks(blocked_id);
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_video_id TEXT,
  reason TEXT NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL,
  resolved_at INTEGER,
  resolved_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_reports_status_created ON reports(status, created_at DESC);
`);

export const REPORT_REASONS = [
  { id: 'spam', label: 'Спам или навязчивая реклама' },
  { id: 'scam', label: 'Мошенничество или обман' },
  { id: 'insult', label: 'Оскорбления или агрессия' },
  { id: 'adult', label: 'Неприемлемый контент 18+' },
  { id: 'fake', label: 'Фейковая анкета или чужое дело' },
  { id: 'other', label: 'Другое' },
];
export const REPORT_REASON_IDS = REPORT_REASONS.map((item) => item.id);

export function isBlockedBetween(a, b) {
  if (!a || !b) return false;
  return Boolean(
    db.prepare(
      `SELECT 1 AS x FROM user_blocks
        WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?) LIMIT 1`,
    ).get(a, b, b, a),
  );
}

export function hasBlocked(viewerId, targetId) {
  if (!viewerId || !targetId) return false;
  return Boolean(db.prepare('SELECT 1 AS x FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').get(viewerId, targetId));
}

export function toggleBlock(viewerId, targetId, at = now()) {
  if (viewerId === targetId) throw new Error('self');
  if (hasBlocked(viewerId, targetId)) {
    db.prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').run(viewerId, targetId);
    return { blocked: false };
  }
  db.prepare('INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id, created_at) VALUES (?,?,?)').run(viewerId, targetId, at);
  db.prepare('DELETE FROM profile_skips WHERE user_id = ? AND target_id = ?').run(viewerId, targetId);
  return { blocked: true };
}

export function createReport(reporterId, targetId, { reason, comment = '', videoId = null } = {}, at = now()) {
  if (reporterId === targetId) throw new Error('self');
  if (!REPORT_REASON_IDS.includes(reason)) throw new Error('reason');
  const id = uid();
  db.prepare(
    'INSERT INTO reports (id, reporter_id, target_user_id, target_video_id, reason, comment, created_at) VALUES (?,?,?,?,?,?,?)',
  ).run(id, reporterId, targetId, videoId || null, reason, String(comment || '').trim().slice(0, 500), at);
  return { id, status: 'open' };
}

export function adminReports(status = 'open') {
  const where = ['resolved', 'dismissed', 'open'].includes(status) ? 'r.status = ?' : '1 = 1';
  const params = where === '1 = 1' ? [] : [status];
  const items = db.prepare(
    `SELECT r.*, reporter.name AS reporter_name, reporter.email AS reporter_email,
            target.name AS target_name, target.is_demo AS target_demo, target.moderation_status AS target_status
       FROM reports r JOIN users reporter ON reporter.id = r.reporter_id JOIN users target ON target.id = r.target_user_id
      WHERE ${where} ORDER BY r.created_at DESC LIMIT 120`,
  ).all(...params).map((row) => ({
    id: row.id,
    reason: row.reason,
    comment: row.comment,
    status: row.status,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
    reporter: { name: row.reporter_name, email: row.reporter_email },
    target: { id: row.target_user_id, name: row.target_name, isDemo: Boolean(row.target_demo), moderationStatus: row.target_status },
  }));
  const counts = db.prepare("SELECT status, COUNT(*) AS c FROM reports GROUP BY status").all();
  return { items, counts: Object.fromEntries(counts.map((row) => [row.status, row.c])), reasons: REPORT_REASONS };
}
