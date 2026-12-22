/** Human-friendly last-seen status from the public user payload. */
export function presenceInfo(user) {
  const last = Number(user?.lastSeenAt) || 0;
  if (!last) return { online: false, label: '' };
  const diff = Math.max(0, Date.now() - last);
  const online = Boolean(user?.online) || diff < 2 * 60_000;
  if (online) return { online: true, label: 'онлайн' };
  if (diff < 60 * 60_000) {
    const mins = Math.max(1, Math.floor(diff / 60_000));
    return { online: false, label: `был(а) ${mins} мин назад` };
  }
  if (diff < 24 * 60 * 60_000) {
    const hours = Math.floor(diff / (60 * 60_000));
    return { online: false, label: `был(а) ${hours} ч назад` };
  }
  if (diff < 48 * 60 * 60_000) return { online: false, label: 'был(а) вчера' };
  const date = new Date(last).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  return { online: false, label: `был(а) ${date}` };
}

export function presenceHtml(user, extraClass = '') {
  const { online, label } = presenceInfo(user);
  if (!label) return '';
  return `<span class="presence${online ? ' is-online' : ''}${extraClass ? ` ${extraClass}` : ''}"><i></i>${label}</span>`;
}
