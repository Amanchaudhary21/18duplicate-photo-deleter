import { mediaKind, sameSizeBuckets, dHash, buildGroups, reclaimable, formatBytes } from './dupes.js';

const TRASH_DIR = '_duplicates_trash';
const CHUNK = 8 * 1024 * 1024;
const $ = (sel) => document.querySelector(sel);

const state = {
  root: null,        // FileSystemDirectoryHandle (null in read-only mode)
  readOnly: false,
  items: [],
  groups: [],        // {type, items, include, keep:Set<id>}
  busy: false,
};

// ---------- scanning ----------

async function walk(dir, prefix, out) {
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind === 'directory') {
      if (name === TRASH_DIR || name.startsWith('.') || name === '$RECYCLE.BIN') continue;
      await walk(handle, `${prefix}${name}/`, out);
    } else {
      const kind = mediaKind(name);
      if (!kind) continue;
      const file = await handle.getFile();
      out.push({
        id: out.length, path: prefix + name, name, kind, handle, parent: dir,
        file, size: file.size, modified: file.lastModified,
      });
      if (out.length % 50 === 0) setStatus(`फाइल खोज्दै… ${out.length} वटा भेटियो`);
    }
  }
}

// SHA-256 of each 8 MB chunk, then SHA-256 of those: big videos never sit in memory whole.
async function hashFile(file) {
  const parts = [];
  for (let start = 0; start < file.size || start === 0; start += CHUNK) {
    const buf = await file.slice(start, start + CHUNK).arrayBuffer();
    parts.push(new Uint8Array(await crypto.subtle.digest('SHA-256', buf)));
    if (file.size === 0) break;
  }
  const all = new Uint8Array(parts.length * 32);
  parts.forEach((p, i) => all.set(p, i * 32));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', all));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const canvas = document.createElement('canvas');
canvas.width = 9;
canvas.height = 8;
const ctx = canvas.getContext('2d', { willReadFrequently: true });

async function photoPrint(item) {
  const bmp = await createImageBitmap(item.file);
  item.width = bmp.width;
  item.height = bmp.height;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, 9, 8);
  bmp.close();
  const px = ctx.getImageData(0, 0, 9, 8).data;
  const gray = [];
  for (let i = 0; i < px.length; i += 4) gray.push(px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114);
  return dHash(gray);
}

async function analyse(items, findSimilar) {
  const toHash = sameSizeBuckets(items).flat();
  const photos = findSimilar ? items.filter((i) => i.kind === 'image') : [];
  const total = toHash.length + photos.length;
  let done = 0;
  let skipped = 0;
  const tick = () => {
    done++;
    if (done % 5 === 0 || done === total) setProgress(done, total);
  };
  for (const item of toHash) {
    try { item.hash = await hashFile(item.file); } catch { skipped++; }
    tick();
  }
  for (const item of photos) {
    try { item.phash = await photoPrint(item); } catch { /* HEIC etc. can't be decoded: exact check still works */ }
    tick();
  }
  return skipped;
}

async function startScan(getItems) {
  if (state.busy) return;
  state.busy = true;
  $('#results').innerHTML = '';
  $('#actionbar').hidden = true;
  $('#summary').hidden = true;
  try {
    const items = await getItems();
    state.items = items;
    setStatus(`${items.length} वटा फोटो/भिडियो भेटियो। दाँज्दै…`);
    const skipped = await analyse(items, $('#similar').checked);
    const groups = buildGroups(items, Number($('#threshold').value));
    state.groups = groups.map((g) => ({
      ...g,
      include: g.type === 'exact',            // look-alike photos wait for you to tick them
      keep: new Set([g.items[0].id]),
    }));
    setProgress(0, 0);
    setStatus(skipped ? `${skipped} वटा फाइल पढ्न सकिएन।` : '');
    render();
  } catch (err) {
    if (err.name !== 'AbortError') setStatus(`त्रुटि: ${err.message}`);
  } finally {
    state.busy = false;
  }
}

$('#pick').addEventListener('click', async () => {
  if (!window.showDirectoryPicker) {
    $('#fallback').click();
    return;
  }
  let root;
  try {
    root = await window.showDirectoryPicker({ mode: 'readwrite', id: 'dupes' });
  } catch (err) {
    if (err.name !== 'AbortError') setStatus(`फोल्डर खोल्न सकिएन: ${err.message}`);
    return;
  }
  state.root = root;
  state.readOnly = false;
  $('#folder').textContent = root.name;
  startScan(async () => {
    const out = [];
    await walk(root, '', out);
    return out;
  });
});

// Firefox/Safari: can read a folder but never change it.
$('#fallback').addEventListener('change', (e) => {
  const files = [...e.target.files].filter((f) => mediaKind(f.name) && !f.webkitRelativePath.includes(`/${TRASH_DIR}/`));
  if (!files.length) return;
  state.root = null;
  state.readOnly = true;
  $('#folder').textContent = files[0].webkitRelativePath.split('/')[0];
  startScan(async () => files.map((file, id) => ({
    id, path: file.webkitRelativePath.split('/').slice(1).join('/'), name: file.name,
    kind: mediaKind(file.name), file, size: file.size, modified: file.lastModified,
  })));
});

// ---------- results ----------

function render() {
  const box = $('#results');
  box.innerHTML = '';
  if (!state.groups.length) {
    box.innerHTML = '<p class="empty">कुनै डुप्लिकेट फोटो वा भिडियो भेटिएन। 🎉</p>';
    updateSummary();
    return;
  }
  const tpl = $('#group-tpl');
  state.groups.forEach((group, gi) => {
    const node = tpl.content.firstElementChild.cloneNode(true);
    node.querySelector('.badge').textContent = group.type === 'exact' ? 'हुबहु उस्तै' : 'उस्तै देखिने';
    node.querySelector('.badge').classList.add(group.type);
    node.querySelector('.info').textContent =
      `${group.items.length} कपी · ${formatBytes(reclaimable(group))} बचत`;
    const include = node.querySelector('.include');
    include.checked = group.include;
    include.addEventListener('change', () => {
      group.include = include.checked;
      node.classList.toggle('off', !group.include);
      updateSummary();
    });
    node.classList.toggle('off', !group.include);
    const grid = node.querySelector('.items');
    group.items.forEach((item) => grid.append(card(group, item)));
    node.dataset.index = gi;
    box.append(node);
  });
  updateSummary();
}

function card(group, item) {
  const el = document.createElement('figure');
  el.className = 'card';
  const url = URL.createObjectURL(item.file);
  if (item.kind === 'image') {
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.src = url;
    img.alt = item.name;
    img.onerror = () => { img.replaceWith(Object.assign(document.createElement('div'), { className: 'noprev', textContent: item.name.split('.').pop().toUpperCase() })); };
    el.append(img);
  } else {
    const vid = document.createElement('video');
    vid.src = `${url}#t=0.5`;
    vid.preload = 'metadata';
    vid.muted = true;
    vid.controls = true;
    el.append(vid);
  }
  const cap = document.createElement('figcaption');
  const dims = item.width ? `${item.width}×${item.height} · ` : '';
  cap.innerHTML = '<span class="path"></span><span class="meta"></span>';
  cap.querySelector('.path').textContent = item.path;
  cap.querySelector('.path').title = item.path;
  const twin = group.type === 'similar' && item.hash &&
    group.items.some((o) => o !== item && o.hash === item.hash);
  cap.querySelector('.meta').textContent =
    `${dims}${formatBytes(item.size)} · ${new Date(item.modified).toLocaleDateString()}${twin ? ' · हुबहु कपी' : ''}`;
  const btn = document.createElement('button');
  btn.className = 'toggle';
  const paint = () => {
    const keep = group.keep.has(item.id);
    el.classList.toggle('keep', keep);
    el.classList.toggle('remove', !keep);
    btn.textContent = keep ? '✓ राख्ने' : '✕ हटाउने';
  };
  btn.addEventListener('click', () => {
    if (group.keep.has(item.id)) {
      if (group.keep.size === 1) return flash(el, 'कम्तीमा एउटा कपी राख्नैपर्छ');
      group.keep.delete(item.id);
    } else {
      group.keep.add(item.id);
    }
    paint();
    updateSummary();
  });
  paint();
  cap.append(btn);
  el.append(cap);
  return el;
}

function flash(el, msg) {
  el.dataset.msg = msg;
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1500);
}

function toRemove() {
  return state.groups
    .filter((g) => g.include && g.keep.size > 0)
    .flatMap((g) => g.items.filter((i) => !g.keep.has(i.id)));
}

function updateSummary() {
  const list = toRemove();
  const bytes = list.reduce((s, i) => s + i.size, 0);
  const groups = state.groups.filter((g) => g.include).length;
  $('#summary').hidden = false;
  $('#summary').textContent =
    `${state.items.length} फाइल जाँचियो · ${state.groups.length} डुप्लिकेट समूह भेटियो`;
  $('#actionbar').hidden = !state.groups.length;
  $('#selection').textContent =
    `${groups} समूह छानिएको · ${list.length} फाइल हटाइनेछ · ${formatBytes(bytes)} खाली हुन्छ`;
  $('#merge').disabled = !list.length || state.readOnly;
  $('#readonly-note').hidden = !state.readOnly;
}

$('#all-exact').addEventListener('click', () => setIncluded((g) => g.type === 'exact'));
$('#all').addEventListener('click', () => setIncluded(() => true));
$('#none').addEventListener('click', () => setIncluded(() => false));
function setIncluded(pred) {
  state.groups.forEach((g) => { g.include = pred(g); });
  render();
}

// ---------- merge (only after you approve) ----------

$('#merge').addEventListener('click', () => {
  const list = toRemove();
  const bytes = list.reduce((s, i) => s + i.size, 0);
  $('#confirm-text').textContent =
    `${list.length} वटा डुप्लिकेट फाइल हटाइनेछ (${formatBytes(bytes)})। हरेक समूहमा "राख्ने" भनिएको फाइल जस्ताको तस्तै रहन्छ।`;
  $('#confirm-list').textContent = list.slice(0, 200).map((i) => `• ${i.path}`).join('\n') +
    (list.length > 200 ? `\n… र ${list.length - 200} अरू` : '');
  $('#confirm').showModal();
});

$('#cancel').addEventListener('click', () => $('#confirm').close());

$('#go').addEventListener('click', async () => {
  const mode = document.querySelector('input[name="mode"]:checked').value;
  $('#confirm').close();
  await merge(mode);
});

async function trashDirFor(path) {
  let dir = await state.root.getDirectoryHandle(TRASH_DIR, { create: true });
  for (const part of path.split('/').slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true });
  return dir;
}

async function freeName(dir, name) {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let n = 0; ; n++) {
    const candidate = n ? `${base} (${n})${ext}` : name;
    try { await dir.getFileHandle(candidate); } catch { return candidate; }
  }
}

async function moveToTrash(item) {
  const dest = await trashDirFor(item.path);
  const name = await freeName(dest, item.name);
  const out = await dest.getFileHandle(name, { create: true });
  const writable = await out.createWritable();
  await item.file.stream().pipeTo(writable);
  const copy = await out.getFile();
  if (copy.size !== item.size) throw new Error('कपी पूरा भएन, मूल फाइल छोइएन');
  await item.parent.removeEntry(item.name);
}

async function merge(mode) {
  if ((await state.root.requestPermission({ mode: 'readwrite' })) !== 'granted') {
    setStatus('फोल्डरमा लेख्ने अनुमति दिइएन। केही हटाइएन।');
    return;
  }
  const list = toRemove();
  const removed = new Set();
  const failed = [];
  const log = [];
  for (const [n, item] of list.entries()) {
    setProgress(n, list.length);
    try {
      const now = await item.handle.getFile();
      if (now.size !== item.size || now.lastModified !== item.modified) throw new Error('जाँचपछि फाइल परिवर्तन भयो');
      if (mode === 'trash') await moveToTrash(item);
      else await item.parent.removeEntry(item.name);
      removed.add(item.id);
      log.push(`${new Date().toISOString()}\t${mode}\t${item.path}`);
    } catch (err) {
      failed.push(`${item.path}: ${err.message}`);
    }
  }
  setProgress(0, 0);
  if (mode === 'trash' && log.length) await appendLog(log);
  state.groups = state.groups
    .map((g) => ({ ...g, items: g.items.filter((i) => !removed.has(i.id)) }))
    .filter((g) => g.items.length > 1);
  state.items = state.items.filter((i) => !removed.has(i.id));
  render();
  const where = mode === 'trash' ? ` "${TRASH_DIR}" फोल्डरमा सारियो` : ' स्थायी रूपमा मेटियो';
  setStatus(`✅ ${removed.size} फाइल${where}।` + (failed.length ? ` ${failed.length} असफल: ${failed.slice(0, 3).join('; ')}` : ''));
}

async function appendLog(lines) {
  try {
    const dir = await state.root.getDirectoryHandle(TRASH_DIR, { create: true });
    const fh = await dir.getFileHandle('_log.txt', { create: true });
    const old = await fh.getFile();
    const w = await fh.createWritable({ keepExistingData: true });
    await w.seek(old.size);
    await w.write(`${lines.join('\n')}\n`);
    await w.close();
  } catch { /* the log is a convenience only */ }
}

// ---------- status ----------

function setStatus(text) { $('#status').textContent = text; }
function setProgress(done, total) {
  const bar = $('#progress');
  bar.hidden = !total;
  bar.max = total || 1;
  bar.value = done;
  if (total) setStatus(`दाँज्दै… ${done} / ${total}`);
}

$('#threshold').addEventListener('input', () => { $('#threshold-val').textContent = $('#threshold').value; });
// Re-group with the new strictness without scanning again.
$('#threshold').addEventListener('change', () => {
  if (state.busy || !state.items.length) return;
  state.groups = buildGroups(state.items, Number($('#threshold').value)).map((g) => ({
    ...g, include: g.type === 'exact', keep: new Set([g.items[0].id]),
  }));
  render();
});
if (!window.showDirectoryPicker) $('#browser-note').hidden = false;
