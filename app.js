// Duplicate photo & video finder. Everything runs in the browser.

const TRASH = '_duplicates_trash';
const PHOTO = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'heic', 'heif', 'avif', 'tif', 'tiff'];
const VIDEO = ['mp4', 'mov', 'm4v', 'avi', 'mkv', 'webm', '3gp', 'wmv', 'mts'];
const $ = (s) => document.querySelector(s);

let root = null;   // the folder you picked
let files = [];    // every photo/video found
let groups = [];   // [{ similar, items, merge, keep: Set }]

function kindOf(name) {
  const ext = name.toLowerCase().split('.').pop();
  if (PHOTO.includes(ext)) return 'photo';
  if (VIDEO.includes(ext)) return 'video';
  return null;
}

function size(bytes) {
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}

function status(text) {
  $('#status').textContent = text;
}

// 1. Find every photo and video in the folder and its subfolders.
async function collect(dir, path) {
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind === 'directory') {
      if (name !== TRASH && !name.startsWith('.') && name !== '$RECYCLE.BIN') {
        await collect(handle, path + name + '/');
      }
    } else if (kindOf(name)) {
      const file = await handle.getFile();
      files.push({ id: files.length, name, path: path + name, kind: kindOf(name), handle, dir, file });
      status(`खोज्दै… ${files.length} फाइल`);
    }
  }
}

// 2. Fingerprint of the whole file (8 MB at a time, so big videos are fine).
async function fileHash(file) {
  const parts = [];
  for (let at = 0; at === 0 || at < file.size; at += 8e6) {
    const piece = await file.slice(at, at + 8e6).arrayBuffer();
    parts.push(...new Uint8Array(await crypto.subtle.digest('SHA-256', piece)));
  }
  const all = await crypto.subtle.digest('SHA-256', new Uint8Array(parts));
  return [...new Uint8Array(all)].join(',');
}

// 3. "Looks the same" fingerprint: shrink the photo to 9x8 grey pixels
//    and note whether each pixel is darker than the one to its right.
const canvas = Object.assign(document.createElement('canvas'), { width: 9, height: 8 });
const ctx = canvas.getContext('2d', { willReadFrequently: true });

async function lookHash(item) {
  const img = await createImageBitmap(item.file);
  item.width = img.width;
  item.height = img.height;
  ctx.drawImage(img, 0, 0, 9, 8);
  img.close();
  const px = ctx.getImageData(0, 0, 9, 8).data;
  const grey = (x, y) => { const i = (y * 9 + x) * 4; return px[i] + px[i + 1] + px[i + 2]; };
  let bits = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += grey(x, y) < grey(x + 1, y) ? 1 : 0;
  return bits;
}

const differentBits = (a, b) => [...a].filter((bit, i) => bit !== b[i]).length;

// Biggest picture first, then biggest file: that copy is kept by default.
const best = (a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0) || b.file.size - a.file.size;

async function scan() {
  files = [];
  groups = [];
  $('#results').innerHTML = '';
  $('#bar').hidden = true;
  await collect(root, '');

  // Exact copies: same size first (cheap), then same fingerprint.
  const bySize = {};
  files.forEach((f) => (bySize[f.file.size] ||= []).push(f));
  const maybe = Object.values(bySize).filter((list) => list.length > 1).flat();
  const photos = files.filter((f) => f.kind === 'photo');
  let done = 0;
  const total = maybe.length + photos.length;
  for (const f of maybe) {
    f.hash = await fileHash(f.file).catch(() => null);
    status(`जाँच्दै… ${++done} / ${total}`);
  }
  for (const f of photos) {
    f.look = await lookHash(f).catch(() => null);
    status(`जाँच्दै… ${++done} / ${total}`);
  }

  // Put files that match into the same group.
  const groupOf = new Map();
  const join = (a, b, similar) => {
    const ga = groupOf.get(a);
    const gb = groupOf.get(b);
    if (ga && ga === gb) return;
    const g = ga || gb || { similar: false, items: [] };
    for (const item of [a, b, ...(ga && gb ? gb.items : [])]) {
      if (groupOf.get(item) !== g) { g.items.push(item); groupOf.set(item, g); }
    }
    if (similar) g.similar = true;
  };
  const byHash = {};
  maybe.filter((f) => f.hash).forEach((f) => (byHash[f.hash] ||= []).push(f));
  Object.values(byHash).forEach((list) => list.slice(1).forEach((f) => join(list[0], f, false)));
  const looks = photos.filter((f) => f.look);
  for (let i = 0; i < looks.length; i++) {
    for (let j = i + 1; j < looks.length; j++) {
      const sameFile = looks[i].hash && looks[i].hash === looks[j].hash;
      if (!sameFile && differentBits(looks[i].look, looks[j].look) <= 6) join(looks[i], looks[j], true);
    }
  }

  groups = [...new Set(groupOf.values())].map((g) => {
    g.items.sort(best);
    g.merge = !g.similar;                 // look-alike photos wait for you to tick them
    g.keep = new Set([g.items[0]]);
    return g;
  });
  status(`${files.length} फाइल जाँचियो। ${groups.length} समूह डुप्लिकेट भेटियो।`);
  show();
}

// 4. Show the groups.
function show() {
  const box = $('#results');
  box.innerHTML = groups.length ? '' : '<p class="empty">कुनै डुप्लिकेट भेटिएन 🎉</p>';
  for (const g of groups) {
    const section = document.createElement('section');
    section.className = 'group' + (g.merge ? '' : ' off');
    section.innerHTML = `<div class="group-head">
        <label><input type="checkbox" ${g.merge ? 'checked' : ''}> मर्ज गर्ने</label>
        <span class="badge ${g.similar ? 'similar' : ''}">${g.similar ? 'उस्तै देखिने' : 'हुबहु उस्तै'}</span>
        <span class="info">${g.items.length} वटा</span>
      </div><div class="items"></div>`;
    section.querySelector('input').onchange = (e) => {
      g.merge = e.target.checked;
      section.classList.toggle('off', !g.merge);
      count();
    };
    for (const item of g.items) section.querySelector('.items').append(card(g, item));
    box.append(section);
  }
  $('#bar').hidden = !groups.length;
  count();
}

function card(g, item) {
  const el = document.createElement('figure');
  el.className = 'card';
  const url = URL.createObjectURL(item.file);
  el.innerHTML = item.kind === 'photo'
    ? `<img loading="lazy" src="${url}">`
    : `<video src="${url}#t=0.5" preload="metadata" muted controls></video>`;
  const dims = item.width ? `${item.width}×${item.height} · ` : '';
  el.insertAdjacentHTML('beforeend', `<figcaption><span class="path"></span>
    <span class="meta">${dims}${size(item.file.size)}</span><button class="toggle"></button></figcaption>`);
  el.querySelector('.path').textContent = item.path;
  const btn = el.querySelector('button');
  const paint = () => {
    const keep = g.keep.has(item);
    el.className = 'card ' + (keep ? 'keep' : 'remove');
    btn.textContent = keep ? '✓ राख्ने' : '✕ हटाउने';
  };
  btn.onclick = () => {
    if (g.keep.has(item) && g.keep.size === 1) return alert('कम्तीमा एउटा फाइल राख्नैपर्छ।');
    g.keep.has(item) ? g.keep.delete(item) : g.keep.add(item);
    paint();
    count();
  };
  paint();
  return el;
}

const toRemove = () => groups.filter((g) => g.merge).flatMap((g) => g.items.filter((i) => !g.keep.has(i)));

function count() {
  const list = toRemove();
  const bytes = list.reduce((sum, i) => sum + i.file.size, 0);
  $('#selection').textContent = `${list.length} फाइल हटाइनेछ · ${size(bytes)} खाली हुन्छ`;
  $('#merge').disabled = !list.length;
}

// 5. Merge only after you press OK.
async function merge(mode) {
  if ((await root.requestPermission({ mode: 'readwrite' })) !== 'granted') return status('अनुमति दिइएन। केही हटाइएन।');
  const list = toRemove();
  let ok = 0;
  const failed = [];
  for (const item of list) {
    try {
      if (mode === 'trash') {
        let dest = await root.getDirectoryHandle(TRASH, { create: true });
        for (const part of item.path.split('/').slice(0, -1)) dest = await dest.getDirectoryHandle(part, { create: true });
        const copy = await (await dest.getFileHandle(item.name, { create: true })).createWritable();
        await item.file.stream().pipeTo(copy);
      }
      await item.dir.removeEntry(item.name);
      ok++;
      status(`मर्ज गर्दै… ${ok} / ${list.length}`);
    } catch (err) {
      failed.push(item.path);
    }
  }
  groups = groups
    .map((g) => ({ ...g, items: g.items.filter((i) => !list.includes(i) || failed.includes(i.path)) }))
    .filter((g) => g.items.length > 1);
  show();
  status(`✅ ${ok} फाइल ${mode === 'trash' ? `"${TRASH}" फोल्डरमा सारियो` : 'मेटियो'}।` +
    (failed.length ? ` ${failed.length} फाइल हटाउन सकिएन।` : ''));
}

// Buttons
$('#pick').onclick = async () => {
  if (!window.showDirectoryPicker) return alert('कृपया Chrome वा Edge मा खोल्नुहोस्।');
  try {
    root = await window.showDirectoryPicker({ mode: 'readwrite' });
  } catch {
    return;
  }
  $('#folder').textContent = root.name;
  scan();
};

$('#merge').onclick = () => {
  const list = toRemove();
  $('#confirm-text').textContent = `${list.length} फाइल हटाइनेछ। "राख्ने" भनिएको फाइल जस्ताको तस्तै रहन्छ।`;
  $('#confirm-list').textContent = list.map((i) => '• ' + i.path).join('\n');
  $('#confirm').showModal();
};
$('#cancel').onclick = () => $('#confirm').close();
$('#go').onclick = () => {
  $('#confirm').close();
  merge(document.querySelector('input[name=mode]:checked').value);
};
