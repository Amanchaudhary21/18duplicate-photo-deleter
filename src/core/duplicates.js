// Pure logic: no phone APIs here, so it can be tested with Jest.

// Files can only be identical if this free metadata matches.
export const candidateKey = (item) =>
  [item.isVideo, item.width, item.height, item.duration, item.isLivePhoto].join('|');

// Which copy to keep: favourite, then highest resolution, then oldest.
export function compareForKeeping(a, b) {
  if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
  const pixels = b.width * b.height - a.width * a.height;
  if (pixels !== 0) return pixels;
  if (a.created !== b.created) return a.created - b.created;
  return String(a.id).localeCompare(String(b.id));
}

const sortGroups = (groups) =>
  groups.sort((a, b) => reclaimable(b) - reclaimable(a));

export const reclaimable = (group) => group.size * (group.items.length - 1);

// fingerprint(item) resolves to {size, hash, favorite}, or null if unreadable.
export async function findDuplicates(items, fingerprint, { onProgress, isCancelled } = {}) {
  const buckets = new Map();
  const seen = new Set();
  for (const item of items) {
    if (seen.has(item.id)) continue; // one asset is never two copies
    seen.add(item.id);
    const key = candidateKey(item);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(item);
  }
  const toRead = [...buckets.values()].filter((list) => list.length > 1);
  const total = toRead.reduce((sum, list) => sum + list.length, 0);

  const groups = [];
  let done = 0;
  let skipped = 0;
  for (const bucket of toRead) {
    const identical = new Map();
    for (const item of bucket) {
      if (isCancelled?.()) return { groups: sortGroups(groups), skipped, cancelled: true };
      let print = null;
      try {
        print = await fingerprint(item);
      } catch {
        print = null;
      }
      if (!print) {
        skipped += 1;
      } else {
        const key = `${print.size}:${print.hash}`;
        if (!identical.has(key)) identical.set(key, { size: print.size, items: [] });
        identical.get(key).items.push({ ...item, favorite: !!print.favorite });
      }
      done += 1;
      onProgress?.(done, total);
    }
    for (const [key, group] of identical) {
      if (group.items.length < 2) continue;
      group.items.sort(compareForKeeping);
      groups.push({ key: `${candidateKey(group.items[0])}:${key}`, ...group });
    }
  }
  return { groups: sortGroups(groups), skipped, cancelled: false };
}

// Every copy except the first (the one to keep) of each group.
export const defaultSelection = (groups) =>
  new Set(groups.flatMap((g) => g.items.slice(1).map((i) => i.id)));

export const groupsFullySelected = (groups, selected) =>
  groups.filter((g) => g.items.every((i) => selected.has(i.id))).length;

export const removeDeleted = (groups, deleted) =>
  groups
    .map((g) => ({ ...g, items: g.items.filter((i) => !deleted.has(i.id)) }))
    .filter((g) => g.items.length > 1);

export const selectedBytes = (groups, selected) =>
  groups.reduce((sum, g) => sum + g.size * g.items.filter((i) => selected.has(i.id)).length, 0);

export function formatBytes(bytes) {
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}
