// Pure duplicate-finding logic. No browser APIs here, so Node can test it.

export const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'heic', 'heif', 'avif', 'tif', 'tiff'];
export const VIDEO_EXT = ['mp4', 'mov', 'm4v', 'avi', 'mkv', 'webm', '3gp', 'wmv', 'mts', 'm2ts'];

export function mediaKind(name) {
  const ext = name.toLowerCase().split('.').pop();
  if (IMAGE_EXT.includes(ext)) return 'image';
  if (VIDEO_EXT.includes(ext)) return 'video';
  return null;
}

// Files that share a size are the only ones that can be identical.
export function sameSizeBuckets(items) {
  const bySize = new Map();
  for (const item of items) {
    if (!bySize.has(item.size)) bySize.set(item.size, []);
    bySize.get(item.size).push(item);
  }
  return [...bySize.values()].filter((list) => list.length > 1);
}

// items carry .hash; returns groups of 2+ identical files.
export function exactGroups(items) {
  const byHash = new Map();
  for (const item of items) {
    if (!item.hash) continue;
    const key = `${item.size}:${item.hash}`;
    if (!byHash.has(key)) byHash.set(key, []);
    byHash.get(key).push(item);
  }
  return [...byHash.values()]
    .filter((list) => list.length > 1)
    .map((list) => ({ type: 'exact', items: list.sort(compareForKeeping) }));
}

// 64-bit difference hash from a 9x8 grayscale grid (72 values, row by row).
export function dHash(gray) {
  let hi = 0;
  let lo = 0;
  let bit = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const on = gray[y * 9 + x] < gray[y * 9 + x + 1] ? 1 : 0;
      if (bit < 32) hi = ((hi << 1) | on) >>> 0;
      else lo = ((lo << 1) | on) >>> 0;
      bit++;
    }
  }
  return [hi, lo];
}

function popcount(n) {
  n -= (n >>> 1) & 0x55555555;
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export const hamming = (a, b) => popcount((a[0] ^ b[0]) >>> 0) + popcount((a[1] ^ b[1]) >>> 0);

// Photos whose dHash differs by <= threshold bits look the same
// (resized, re-saved, slightly edited). Files already in one exact group
// are passed as one representative, so they are not listed twice.
export function similarGroups(images, threshold = 6) {
  const parent = images.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < images.length; i++) {
    for (let j = i + 1; j < images.length; j++) {
      if (hamming(images[i].phash, images[j].phash) <= threshold) {
        parent[find(i)] = find(j);
      }
    }
  }
  const sets = new Map();
  images.forEach((img, i) => {
    const root = find(i);
    if (!sets.has(root)) sets.set(root, []);
    sets.get(root).push(img);
  });
  return [...sets.values()]
    .filter((list) => list.length > 1)
    .map((list) => ({ type: 'similar', items: list.sort(compareForKeeping) }));
}

// Which copy to keep: most pixels, then biggest file, then oldest, then shortest path.
export function compareForKeeping(a, b) {
  const pixels = (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0);
  if (pixels !== 0) return pixels;
  if (a.size !== b.size) return b.size - a.size;
  if (a.modified !== b.modified) return a.modified - b.modified;
  if (a.path.length !== b.path.length) return a.path.length - b.path.length;
  return a.path.localeCompare(b.path);
}

export const reclaimable = (group) =>
  group.items.slice(1).reduce((sum, item) => sum + item.size, 0);

export function formatBytes(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

// items: {id, kind, size, hash?, phash?}. Exact copies form one group;
// photos that look alike (and their exact copies) are folded into one
// "similar" group, so no file is listed in two groups.
export function buildGroups(items, threshold = 6) {
  const exact = exactGroups(items);
  const groupOf = new Map();
  exact.forEach((g) => g.items.forEach((item) => groupOf.set(item.id, g)));

  const reps = [];
  const seenGroups = new Set();
  for (const item of items) {
    if (item.kind !== 'image' || !item.phash) continue;
    const g = groupOf.get(item.id);
    if (g) {
      if (seenGroups.has(g)) continue;
      seenGroups.add(g);
    }
    reps.push(item);
  }

  const folded = new Set();
  const similar = similarGroups(reps, threshold).map((sg) => {
    const members = sg.items.flatMap((rep) => {
      const g = groupOf.get(rep.id);
      if (!g) return [rep];
      folded.add(g);
      return g.items;
    });
    return { type: 'similar', items: members.sort(compareForKeeping) };
  });

  const groups = [...exact.filter((g) => !folded.has(g)), ...similar];
  return groups.sort((a, b) => reclaimable(b) - reclaimable(a));
}
