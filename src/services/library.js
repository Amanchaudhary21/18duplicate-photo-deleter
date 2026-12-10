// The only file that talks to the phone's photo library.
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/legacy';
import { Platform } from 'react-native';

import MediaTrash from 'media-trash';

const CACHE_FILE = `${FileSystem.documentDirectory}hashes_v1.json`;
const PAGE = 500;
const TRASH_BATCH = 2000;

export async function requestPermission() {
  return MediaLibrary.requestPermissionsAsync(false, ['photo', 'video']);
}

export async function loadAll() {
  const items = [];
  let after;
  let more = true;
  while (more) {
    const page = await MediaLibrary.getAssetsAsync({
      first: PAGE,
      after,
      mediaType: ['photo', 'video'],
    });
    for (const a of page.assets) {
      items.push({
        id: a.id,
        uri: a.uri,
        name: a.filename,
        isVideo: a.mediaType === 'video',
        width: a.width,
        height: a.height,
        duration: a.duration,
        isLivePhoto: !!a.mediaSubtypes?.includes('livePhoto'),
        created: a.creationTime,
        modified: a.modificationTime,
        favorite: false,
      });
    }
    after = page.endCursor;
    more = page.hasNextPage;
  }
  return items;
}

// A readable file path. null for cloud-only items: they are never downloaded.
export async function localUri(item) {
  const info = await MediaLibrary.getAssetInfoAsync(item.id, {
    shouldDownloadFromNetwork: false,
  });
  if (info.isNetworkAsset || !info.localUri) return null;
  return { uri: info.localUri, favorite: !!info.isFavorite };
}

async function readFingerprint(item) {
  // Android: SHA-256 and favourite flag come from our Java module.
  if (Platform.OS === 'android') return MediaTrash.fingerprint(item.id, item.isVideo);

  const local = await localUri(item);
  if (!local) return null;
  const file = await FileSystem.getInfoAsync(local.uri.split('#')[0], { md5: true });
  if (!file.exists || !file.md5) return null;
  return { size: file.size, hash: file.md5, favorite: local.favorite };
}

// Remembers fingerprints on the phone so the second scan is fast.
export async function createFingerprinter() {
  let cache = {};
  try {
    cache = JSON.parse(await FileSystem.readAsStringAsync(CACHE_FILE));
  } catch {
    // no cache yet
  }
  return {
    async fingerprint(item) {
      const key = `${item.id}|${item.modified}`;
      if (cache[key]) return cache[key];
      const fresh = await readFingerprint(item);
      if (fresh) cache[key] = fresh;
      return fresh;
    },
    save: () => FileSystem.writeAsStringAsync(CACHE_FILE, JSON.stringify(cache)),
  };
}

// Returns the ids that were really removed.
// Android: system Trash. iPhone: "Recently Deleted".
export async function deleteItems(items) {
  const removed = new Set();
  if (Platform.OS === 'android') {
    for (let i = 0; i < items.length; i += TRASH_BATCH) {
      const batch = items.slice(i, i + TRASH_BATCH);
      const allowed = await MediaTrash.moveToTrash(
        batch.filter((x) => !x.isVideo).map((x) => x.id),
        batch.filter((x) => x.isVideo).map((x) => x.id),
      );
      if (!allowed) break;
      batch.forEach((x) => removed.add(x.id));
    }
    return removed;
  }
  const ok = await MediaLibrary.deleteAssetsAsync(items.map((x) => x.id));
  if (ok) items.forEach((x) => removed.add(x.id));
  return removed;
}
export const setSampleMode = () => {};
