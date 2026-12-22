/** Case-insensitive shared interests between the viewer and a public profile. */
export function sharedInterests(viewer, other) {
  const mine = new Set(
    (Array.isArray(viewer?.interests) ? viewer.interests : [])
      .map((item) => String(item).trim().toLocaleLowerCase('ru-RU'))
      .filter(Boolean),
  );
  if (!mine.size) return [];
  const seen = new Set();
  const shared = [];
  for (const raw of Array.isArray(other?.interests) ? other.interests : []) {
    const value = String(raw).trim();
    const key = value.toLocaleLowerCase('ru-RU');
    if (!key || !mine.has(key) || seen.has(key)) continue;
    seen.add(key);
    shared.push(value);
  }
  return shared;
}
