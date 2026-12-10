import {
  defaultSelection,
  findDuplicates,
  groupsFullySelected,
  removeDeleted,
} from '../src/core/duplicates';

const item = (id, extra = {}) => ({
  id,
  isVideo: false,
  width: 100,
  height: 100,
  duration: 0,
  isLivePhoto: false,
  created: 1,
  ...extra,
});

const from = (hashes, favorites = []) => async (i) =>
  hashes[i.id] ? { size: 10, hash: hashes[i.id], favorite: favorites.includes(i.id) } : null;

const ids = (group) => group.items.map((i) => i.id);

test('groups only identical content', async () => {
  const { groups } = await findDuplicates(
    [item('a'), item('b'), item('c')],
    from({ a: 'x', b: 'x', c: 'y' }),
  );
  expect(groups).toHaveLength(1);
  expect(ids(groups[0])).toEqual(['a', 'b']);
});

test('never opens a file whose metadata is unique', async () => {
  const read = jest.fn();
  await findDuplicates([item('a'), item('b', { width: 200 }), item('c', { isVideo: true })], read);
  expect(read).not.toHaveBeenCalled();
});

test('the same asset listed twice is not a duplicate', async () => {
  const { groups } = await findDuplicates([item('a'), item('a')], from({ a: 'x' }));
  expect(groups).toEqual([]);
});

test('keeps the favourite, otherwise the oldest', async () => {
  const items = [item('a', { created: 2 }), item('b', { created: 1 })];
  const oldest = await findDuplicates(items, from({ a: 'x', b: 'x' }));
  expect(ids(oldest.groups[0])[0]).toBe('b');
  const favourite = await findDuplicates(items, from({ a: 'x', b: 'x' }, ['a']));
  expect(ids(favourite.groups[0])[0]).toBe('a');
});

test('unreadable files are skipped, never grouped', async () => {
  const result = await findDuplicates([item('a'), item('b'), item('c')], async (i) => {
    if (i.id === 'c') throw new Error('broken');
    return i.id === 'a' ? { size: 1, hash: 'x' } : null;
  });
  expect(result.groups).toEqual([]);
  expect(result.skipped).toBe(2);
});

test('default selection leaves one copy in every group', async () => {
  const { groups } = await findDuplicates(
    [item('a'), item('b'), item('c')],
    from({ a: 'x', b: 'x', c: 'x' }),
  );
  const selected = defaultSelection(groups);
  expect([...selected]).toEqual(['b', 'c']);
  expect(groupsFullySelected(groups, selected)).toBe(0);
  expect(groupsFullySelected(groups, new Set(['a', 'b', 'c']))).toBe(1);
  expect(removeDeleted(groups, selected)).toEqual([]);
});

test('cancel stops the scan', async () => {
  const result = await findDuplicates([item('a'), item('b')], from({ a: 'x', b: 'x' }), {
    isCancelled: () => true,
  });
  expect(result.cancelled).toBe(true);
  expect(result.groups).toEqual([]);
});
