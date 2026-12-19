import test from 'node:test';
import assert from 'node:assert/strict';
import { mediaKind, sameSizeBuckets, dHash, hamming, buildGroups } from '../dupes.js';

const item = (id, o) => ({ id, path: `f/${id}.jpg`, name: `${id}.jpg`, kind: 'image', size: 100, modified: id, ...o });

test('mediaKind', () => {
  assert.equal(mediaKind('A.JPG'), 'image');
  assert.equal(mediaKind('clip.mp4'), 'video');
  assert.equal(mediaKind('notes.txt'), null);
});

test('only same-size files are hashed', () => {
  const b = sameSizeBuckets([item(1, { size: 5 }), item(2, { size: 5 }), item(3, { size: 6 })]);
  assert.deepEqual(b.map((l) => l.map((i) => i.id)), [[1, 2]]);
});

test('dHash and hamming', () => {
  const ramp = Array.from({ length: 72 }, (_, i) => i % 9);
  const h = dHash(ramp);
  assert.deepEqual(h, [0xffffffff, 0xffffffff]);
  assert.equal(hamming(h, dHash(ramp.map((v) => 9 - v))), 64);
});

test('exact copies group; videos never fuzzy-match', () => {
  const g = buildGroups([
    item(1, { hash: 'a' }), item(2, { hash: 'a' }), item(3, { hash: 'b' }),
    item(4, { kind: 'video', hash: 'v' }), item(5, { kind: 'video', hash: 'w' }),
  ]);
  assert.equal(g.length, 1);
  assert.equal(g[0].type, 'exact');
  assert.deepEqual(g[0].items.map((i) => i.id), [1, 2]);
});

test('look-alike photos fold their exact copies into one group', () => {
  const p = [0x0f0f0f0f, 0x12345678];
  const near = [0x0f0f0f0f, 0x12345679];
  const far = [0xf0f0f0f0, 0xedcba987];
  const g = buildGroups([
    item(1, { hash: 'a', phash: p }), item(2, { hash: 'a', phash: p }),
    item(3, { size: 50, phash: near, width: 10, height: 10 }), item(4, { phash: far }),
  ]);
  assert.equal(g.length, 1);
  assert.equal(g[0].type, 'similar');
  assert.deepEqual(g[0].items.map((i) => i.id).sort(), [1, 2, 3]);
  assert.equal(g[0].items[0].id, 3, 'highest resolution is kept');
});
