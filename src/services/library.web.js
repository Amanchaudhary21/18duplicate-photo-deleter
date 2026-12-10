// Browser preview. Metro uses this file instead of library.js on the web.
// It reads files the user picks (or built-in samples) and never deletes from disk.
const files = new Map();
let useSamples = false;

export const setSampleMode = (on) => {
  useSamples = on;
};

export async function requestPermission() {
  return { granted: true };
}

const pickFiles = () =>
  new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'image/*,video/*';
    input.onchange = () => resolve([...input.files]);
    input.oncancel = () => resolve([]);
    input.click();
  });

function drawSample(color, label) {
  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 600;
  const g = canvas.getContext('2d');
  g.fillStyle = color;
  g.fillRect(0, 0, 600, 600);
  g.fillStyle = 'white';
  g.font = 'bold 72px sans-serif';
  g.textAlign = 'center';
  g.fillText(label, 300, 320);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

async function sampleFiles() {
  const list = [];
  const make = async (color, label, names) => {
    const blob = await drawSample(color, label);
    names.forEach((name) => list.push(new File([blob], name, { type: 'image/png' })));
  };
  await make('#3949ab', 'Mountain', ['IMG_001.png', 'IMG_001 (1).png', 'IMG_001 copy.png']);
  await make('#00897b', 'Beach', ['IMG_014.png', 'IMG_014 (1).png']);
  await make('#f4511e', 'Only one', ['IMG_020.png']);
  return list;
}

async function sizeOf(file) {
  if (!file.type.startsWith('image/')) return { width: 0, height: 0 };
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return { width: 0, height: 0 };
  }
}

export async function loadAll() {
  const picked = useSamples ? await sampleFiles() : await pickFiles();
  files.forEach((value) => URL.revokeObjectURL(value.uri));
  files.clear();
  const items = [];
  for (const [index, file] of picked.entries()) {
    const id = String(index);
    const uri = URL.createObjectURL(file);
    files.set(id, { file, uri });
    items.push({
      id,
      uri,
      name: file.name,
      isVideo: file.type.startsWith('video/'),
      ...(await sizeOf(file)),
      duration: 0,
      isLivePhoto: false,
      created: file.lastModified,
      modified: file.lastModified,
      favorite: false,
    });
  }
  return items;
}

export async function localUri(item) {
  return { uri: item.uri, favorite: false };
}

export async function createFingerprinter() {
  return {
    async fingerprint(item) {
      const entry = files.get(item.id);
      if (!entry) return null;
      const digest = await crypto.subtle.digest('SHA-256', await entry.file.arrayBuffer());
      const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
      return { size: entry.file.size, hash, favorite: false };
    },
    save: async () => {},
  };
}

export async function deleteItems(items) {
  return new Set(items.map((x) => x.id));
}
