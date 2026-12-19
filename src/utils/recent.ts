/** Remember recently used ids (categories, accounts) to speed up repeated entry. */
const KEY = 'pp-recent';

function readAll(): Record<string, string[]> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
}

export function getRecent(kind: string): string[] {
  return readAll()[kind] ?? [];
}

export function pushRecent(kind: string, id: string, max = 10) {
  const all = readAll();
  all[kind] = [id, ...(all[kind] ?? []).filter((x) => x !== id)].slice(0, max);
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* ignore */
  }
}
