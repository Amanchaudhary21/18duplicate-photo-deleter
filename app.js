// Duplicate Photo & Video Finder
// 1. You pick a folder.  2. Every photo/video inside it (and its subfolders) is checked.
// 3. Duplicates are shown in groups.  4. Only after you press OK, the extra copies are removed.
// Nothing is uploaded: all the work happens inside your browser.

const TRASH = '_duplicates_trash';
const PHOTO = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'heic', 'heif', 'avif', 'tif', 'tiff', 'jfif'];
const VIDEO = ['mp4', 'mov', 'm4v', 'avi', 'mkv', 'webm', '3gp', 'wmv', 'mts', 'mpg', 'mpeg'];
const LOOK_ALIKE_LIMIT = 5;   // how many of 64 "look" bits may differ for photos to count as the same
const PAGE = 50;              // groups shown at a time

const $ = (id) => document.getElementById(id);
const canChange = 'showDirectoryPicker' in window;  // Chrome & Edge can change files; others can only read

let root = null;       // folder handle (Chrome/Edge)
let files = [];        // every photo/video found
let groups = [];       // [{ similar, items, merge, keep:Set }]
let shown = 0;

// ---------- small helpers ----------

function kindOf(name) {
  const ext = name.toLowerCase().split('.').pop();
  if (PHOTO.includes(ext)) return 'photo';
  if (VIDEO.includes(ext)) return 'video';
  return null;
}

function niceSize(bytes) {
  if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(2) + ' GB';
  if (bytes >= 1024 ** 2) return (bytes / 1024 ** 2).toFixed(1) + ' MB';
  return Math.max(1, Math.round(bytes / 1024)) + ' KB';
}

function setStatus(text, done = 0, total = 0) {
  $('status').textContent = text;
  $('progress').hidden = !total;
  $('progress').max = total || 1;
  $('progress').value = done;
}

function showError(err) {
  console.error(err);
  setStatus('Something went wrong: ' + (err && err.message ? err.message : err));
}

// Run `work` on every item, `limit` at a time, so big folders finish faster.
async function eachInParallel(items, limit, work) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await work(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

// ---------- step 1: find the files ----------

async function readFolder(dir, path) {
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind === 'directory') {
      if (name === TRASH || name.startsWith('.') || name.startsWith('$')) continue;
      await readFolder(handle, path + name + '/');
    } else if (kindOf(name)) {
      try {
        const file = await handle.getFile();
        files.push({ name, path: path + name, kind: kindOf(name), file, folder: dir });
      } catch { /* locked or unreadable file: skip it */ }
      if (files.length % 25 === 0) setStatus(`Finding files… ${files.length} found (${path || 'top folder'})`);
    }
  }
}

// ---------- step 2: compare ----------

// Fingerprint of the whole file, read 8 MB at a time so big videos don't fill memory.
async function fileFingerprint(file) {
  const parts = [];
  for (let at = 0; at === 0 || at < file.size; at += 8 * 1024 * 1024) {
    const piece = await file.slice(at, at + 8 * 1024 * 1024).arrayBuffer();
    parts.push(new Uint8Array(await crypto.subtle.digest('SHA-256', piece)));
  }
  const joined = new Uint8Array(parts.length * 32);
  parts.forEach((p, i) => joined.set(p, i * 32));
  const final = new Uint8Array(await crypto.subtle.digest('SHA-256', joined));
  return Array.from(final, (b) => b.toString(16).padStart(2, '0')).join('');
}

// "Look" fingerprint: shrink the photo to 9x8 grey pixels and record, for each pixel,
// whether it is darker than its right neighbour. Resized or re-saved copies give
// (almost) the same 64 bits.
async function lookFingerprint(item) {
  const img = await createImageBitmap(item.file);
  item.width = img.width;
  item.height = img.height;
  const canvas = document.createElement('canvas');
  canvas.width = 9;
  canvas.height = 8;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, 9, 8);
  img.close();
  const px = ctx.getImageData(0, 0, 9, 8).data;
  const grey = (x, y) => {
    const i = (y * 9 + x) * 4;
    return px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11;
  };
  const bits = [0, 0];
  for (let n = 0; n < 64; n++) {
    const x = n % 8;
    const y = Math.floor(n / 8);
    if (grey(x, y) < grey(x + 1, y)) bits[n >> 5] |= 1 << (n & 31);
  }
  return bits;
}

function bitsDifferent(a, b) {
  let count = 0;
  for (let v of [a[0] ^ b[0], a[1] ^ b[1]]) {
    while (v) { v &= v - 1; count++; }
  }
  return count;
}

// Same width/height ratio (within 3%), and not turned sideways.
function sameShape(a, b) {
  return Math.abs(a.width / a.height - b.width / b.height) < 0.03 * (a.width / a.height);
}

// Almost blank photos (all dark, all sky…) carry too little detail to compare safely.
function isDetailed(bits) {
  const ones = bitsDifferent(bits, [0, 0]);
  return ones >= 8 && ones <= 56;
}

// The copy kept by default: biggest picture, then biggest file, then shortest path.
function betterCopy(a, b) {
  return ((b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0))
    || (b.file.size - a.file.size)
    || (a.path.length - b.path.length);
}

async function scan(findFiles) {
  files = [];
  groups = [];
  $('results').innerHTML = '';
  $('bar').hidden = true;
  $('more').hidden = true;
  $('pick').disabled = true;
  try {
    setStatus('Finding files…');
    await findFiles();
    if (!files.length) return setStatus('No photos or videos were found in this folder.');

    // Only files with exactly the same size can be exact copies, so only those are fingerprinted.
    const bySize = new Map();
    for (const f of files) bySize.set(f.file.size, [...(bySize.get(f.file.size) || []), f]);
    const sameSize = [...bySize.values()].filter((list) => list.length > 1).flat();
    const photos = files.filter((f) => f.kind === 'photo');
    const total = sameSize.length + photos.length;
    let done = 0;
    const tick = () => {
      done++;
      if (done % 5 === 0 || done === total) setStatus(`Comparing ${files.length} files… ${done} / ${total}`, done, total);
    };
    await eachInParallel(sameSize, 4, async (f) => {
      f.hash = await fileFingerprint(f.file).catch(() => null);
      tick();
    });
    await eachInParallel(photos, 4, async (f) => {
      f.look = await lookFingerprint(f).catch(() => null);  // e.g. HEIC can't be opened by most browsers
      tick();
    });

    // Exact copies: same fingerprint.
    const byHash = new Map();
    for (const f of sameSize) if (f.hash) byHash.set(f.hash, [...(byHash.get(f.hash) || []), f]);
    const exactGroups = [...byHash.values()].filter((list) => list.length > 1);
    const copiesOf = new Map();          // first file of an exact group -> all its copies
    const isExtraCopy = new Set();
    for (const list of exactGroups) {
      copiesOf.set(list[0], list);
      list.slice(1).forEach((f) => isExtraCopy.add(f));
    }

    // Look-alike photos: each photo is compared with the first photo of every
    // look-alike group (no chains, so unrelated photos never pile into one big group).
    const clusters = [];
    const lookable = photos.filter((f) => f.look && !isExtraCopy.has(f) && isDetailed(f.look));
    for (const f of lookable) {
      const home = clusters.find((c) => sameShape(c[0], f) && bitsDifferent(c[0].look, f.look) <= LOOK_ALIKE_LIMIT);
      if (home) home.push(f);
      else clusters.push([f]);
    }

    groups = [];
    const used = new Set();
    for (const c of clusters.filter((c) => c.length > 1)) {
      const items = c.flatMap((f) => copiesOf.get(f) || [f]);
      items.forEach((f) => used.add(f));
      groups.push({ similar: true, items });
    }
    for (const list of exactGroups) {
      if (!used.has(list[0])) groups.push({ similar: false, items: list });
    }
    for (const g of groups) {
      g.items.sort(betterCopy);
      g.keep = new Set([g.items[0]]);
      g.merge = !g.similar;   // exact copies are ticked; look-alike photos wait for you to check them
    }
    groups.sort((a, b) => a.similar - b.similar || b.items.length - a.items.length);

    const exact = groups.filter((g) => !g.similar).length;
    setStatus(groups.length
      ? `Checked ${files.length} files. Found ${exact} groups of exact copies and ${groups.length - exact} groups of photos that look the same.`
      : `Checked ${files.length} files. No duplicates found 🎉`);
    shown = 0;
    showMore();
  } catch (err) {
    showError(err);
  } finally {
    $('pick').disabled = false;
  }
}

// ---------- step 3: show the results ----------

function showMore() {
  const box = $('results');
  for (const g of groups.slice(shown, shown + PAGE)) box.append(groupView(g));
  shown = Math.min(groups.length, shown + PAGE);
  $('more').hidden = shown >= groups.length;
  $('more').textContent = `Show more (${groups.length - shown} more groups)`;
  $('bar').hidden = !groups.length;
  updateCount();
}

function groupView(g) {
  const section = document.createElement('section');
  section.className = 'group' + (g.merge ? '' : ' off');
  const head = document.createElement('div');
  head.className = 'group-head';
  const label = document.createElement('label');
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = g.merge;
  box.onchange = () => {
    g.merge = box.checked;
    section.classList.toggle('off', !g.merge);
    updateCount();
  };
  label.append(box, ' Merge this group');
  const badge = document.createElement('span');
  badge.className = 'badge' + (g.similar ? ' similar' : '');
  badge.textContent = g.similar ? 'Looks the same – please check' : 'Exact copy';
  const info = document.createElement('span');
  info.className = 'info';
  info.textContent = `${g.items.length} files`;
  head.append(label, badge, info);

  const grid = document.createElement('div');
  grid.className = 'items';
  for (const item of g.items) grid.append(fileCard(g, item));
  section.append(head, grid);
  return section;
}

function fileCard(g, item) {
  const card = document.createElement('figure');
  let preview;
  if (item.kind === 'photo') {
    preview = document.createElement('img');
    preview.loading = 'lazy';
    preview.onerror = () => {
      const box = document.createElement('div');
      box.className = 'nopreview';
      box.textContent = 'No preview (' + item.name.split('.').pop().toUpperCase() + ')';
      preview.replaceWith(box);
    };
  } else {
    preview = document.createElement('video');
    preview.preload = 'metadata';
    preview.controls = true;
    preview.muted = true;
  }
  item.url ||= URL.createObjectURL(item.file);
  preview.src = item.kind === 'video' ? item.url + '#t=0.5' : item.url;

  const caption = document.createElement('figcaption');
  const path = document.createElement('span');
  path.className = 'path';
  path.textContent = item.path;
  path.title = item.path;
  const meta = document.createElement('span');
  meta.className = 'meta';
  meta.textContent = (item.width ? `${item.width}×${item.height} · ` : '') + niceSize(item.file.size)
    + ' · ' + new Date(item.file.lastModified).toLocaleDateString();
  const button = document.createElement('button');
  const paint = () => {
    const keep = g.keep.has(item);
    card.className = 'card ' + (keep ? 'keep' : 'remove');
    button.textContent = keep ? '✓ Keep' : '✕ Remove';
  };
  button.onclick = () => {
    if (g.keep.has(item)) {
      if (g.keep.size === 1) return alert('Each group must keep at least one file.');
      g.keep.delete(item);
    } else {
      g.keep.add(item);
    }
    paint();
    updateCount();
  };
  paint();
  caption.append(path, meta, button);
  card.append(preview, caption);
  return card;
}

function filesToRemove() {
  return groups.filter((g) => g.merge).flatMap((g) => g.items.filter((item) => !g.keep.has(item)));
}

function updateCount() {
  const list = filesToRemove();
  const bytes = list.reduce((sum, f) => sum + f.file.size, 0);
  const ticked = groups.filter((g) => g.merge).length;
  $('selection').textContent = `${ticked} of ${groups.length} groups ticked · ${list.length} extra copies · ${niceSize(bytes)} will be freed`;
  $('merge').disabled = !list.length;
}

// ---------- step 4: merge, only after OK ----------

async function merge(mode) {
  const list = filesToRemove();
  if ((await root.requestPermission({ mode: 'readwrite' })) !== 'granted') {
    return setStatus('The browser did not give permission to change the folder. Nothing was changed.');
  }
  let ok = 0;
  const failed = [];
  for (const item of list) {
    try {
      if (mode === 'trash') {
        let target = await root.getDirectoryHandle(TRASH, { create: true });
        for (const part of item.path.split('/').slice(0, -1)) target = await target.getDirectoryHandle(part, { create: true });
        const copy = await (await target.getFileHandle(item.name, { create: true })).createWritable();
        await item.file.stream().pipeTo(copy);   // copy first…
      }
      await item.folder.removeEntry(item.name);  // …then remove the original
      item.removed = true;
      ok++;
    } catch (err) {
      failed.push(item.path + ' (' + err.message + ')');
    }
    setStatus(`Merging… ${ok + failed.length} / ${list.length}`, ok + failed.length, list.length);
  }

  for (const g of groups) g.items = g.items.filter((f) => !f.removed);
  groups = groups.filter((g) => g.items.length > 1);
  $('results').innerHTML = '';
  shown = 0;
  showMore();
  setStatus(`✅ Done. ${ok} extra copies ${mode === 'trash' ? `moved to the "${TRASH}" folder` : 'deleted'}.`
    + (failed.length ? ` ${failed.length} could not be removed: ${failed.slice(0, 3).join('; ')}` : ''));
}

// Firefox, Safari etc. can't change files, so they get a script that does the same job.
function downloadScript(mode) {
  const quote = (p) => '"' + p.replaceAll('/', '\\').replaceAll('%', '%%') + '"';
  const lines = ['@echo off', 'chcp 65001 >nul', 'cd /d "%~dp0"'];
  for (const item of filesToRemove()) {
    if (mode === 'trash') {
      const folder = (TRASH + '/' + item.path).split('/').slice(0, -1).join('/');
      lines.push(`mkdir ${quote(folder)} 2>nul`, `move ${quote(item.path)} ${quote(folder + '/')}`);
    } else {
      lines.push(`del ${quote(item.path)}`);
    }
  }
  lines.push('echo Done.', 'pause');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/plain' }));
  link.download = 'remove-duplicates.bat';
  link.click();
  setStatus('Downloaded remove-duplicates.bat. Copy it into the folder you chose and double-click it to finish.');
}

// ---------- buttons ----------

$('pick').onclick = async () => {
  if (!canChange) return $('fallback').click();
  try {
    root = await window.showDirectoryPicker({ mode: 'readwrite' });
  } catch (err) {
    if (err.name !== 'AbortError') showError(err);
    return;
  }
  $('folder').textContent = 'Folder: ' + root.name;
  scan(() => readFolder(root, ''));
};

$('fallback').onchange = () => {
  const picked = [...$('fallback').files];
  $('fallback').value = '';
  if (!picked.length) return;
  $('folder').textContent = 'Folder: ' + picked[0].webkitRelativePath.split('/')[0];
  scan(async () => {
    for (const file of picked) {
      const path = file.webkitRelativePath.split('/').slice(1).join('/');
      if (kindOf(file.name) && !path.startsWith(TRASH + '/')) files.push({ name: file.name, path, kind: kindOf(file.name), file });
    }
  });
};

$('more').onclick = showMore;
$('tick-exact').onclick = () => tickAll((g) => !g.similar);
$('tick-all').onclick = () => tickAll(() => true);
$('tick-none').onclick = () => tickAll(() => false);
function tickAll(rule) {
  for (const g of groups) g.merge = rule(g);
  $('results').innerHTML = '';
  for (const g of groups.slice(0, shown)) $('results').append(groupView(g));
  updateCount();
}

$('merge').onclick = () => {
  const list = filesToRemove();
  $('confirm-text').textContent = `${list.length} extra copies will be removed. Every file marked "Keep" stays exactly where it is.`;
  $('confirm-list').textContent = list.map((f) => '• ' + f.path).join('\n');
  $('script-note').hidden = canChange;
  $('confirm').showModal();
};
$('cancel').onclick = () => $('confirm').close();
$('go').onclick = () => {
  $('confirm').close();
  const mode = document.querySelector('input[name=mode]:checked').value;
  (canChange ? merge(mode) : Promise.resolve().then(() => downloadScript(mode))).catch(showError);
};

if (!canChange) $('browser-note').hidden = false;
