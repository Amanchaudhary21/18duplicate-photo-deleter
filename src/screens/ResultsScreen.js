import { Image } from 'expo-image';
import { useState } from 'react';
import {
  Alert,
  Button,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  defaultSelection,
  formatBytes,
  groupsFullySelected,
  removeDeleted,
  selectedBytes,
} from '../core/duplicates';
import { deleteItems } from '../services/library';
import PreviewModal from './PreviewModal';

export default function ResultsScreen({ result, onBack }) {
  const [groups, setGroups] = useState(result.groups);
  const [selected, setSelected] = useState(() => defaultSelection(result.groups));
  const [videos, setVideos] = useState(false);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);

  const shown = groups.filter((g) => g.items[0].isVideo === videos);
  const bytes = formatBytes(selectedBytes(groups, selected));

  function toggle(id) {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setSelected(next);
  }

  async function remove() {
    setBusy(true);
    try {
      const items = groups.flatMap((g) => g.items).filter((i) => selected.has(i.id));
      const removed = await deleteItems(items);
      setGroups((current) => removeDeleted(current, removed));
      setSelected((current) => new Set([...current].filter((id) => !removed.has(id))));
      Alert.alert(
        removed.size ? `${removed.size} items moved to Trash` : 'Nothing was deleted',
        removed.size ? 'Empty the Trash to free the space now.' : undefined,
      );
    } catch (error) {
      Alert.alert('Delete failed', error.message);
    } finally {
      setBusy(false);
    }
  }

  function confirm() {
    const lost = groupsFullySelected(groups, selected);
    const warning = lost
      ? `\n\nWARNING: in ${lost} group(s) you selected EVERY copy. No copy will be left.`
      : '';
    Alert.alert(
      `Delete ${selected.size} items?`,
      `${bytes} will be moved to Trash / Recently Deleted. If cloud sync is on, ` +
        `they may also be removed from other devices.${warning}`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: remove },
      ],
    );
  }

  return (
    <View style={styles.page}>
      <View style={styles.row}>
        <Button title="Back" onPress={onBack} />
        <Button title="Photos" disabled={!videos} onPress={() => setVideos(false)} />
        <Button title="Videos" disabled={videos} onPress={() => setVideos(true)} />
      </View>
      {result.cancelled && <Text style={styles.note}>Scan stopped early: results are partial.</Text>}
      {result.limited && <Text style={styles.note}>Only the photos you allowed were checked.</Text>}
      {result.skipped > 0 && (
        <Text style={styles.note}>{result.skipped} items not checked (cloud-only or unreadable).</Text>
      )}
      <FlatList
        data={shown}
        keyExtractor={(g) => g.key}
        extraData={selected}
        ListEmptyComponent={<Text style={styles.note}>No duplicates here.</Text>}
        renderItem={({ item: group }) => (
          <View style={styles.card}>
            <Text>
              {group.items.length} copies • {formatBytes(group.size)} each
            </Text>
            <ScrollView horizontal>
              {group.items.map((item, index) => (
                <View key={item.id} style={styles.copy}>
                  <Pressable onPress={() => setPreview({ items: group.items, start: index })}>
                    <Image source={item.uri} style={styles.thumb} />
                  </Pressable>
                  <Pressable disabled={busy} onPress={() => toggle(item.id)}>
                    <Text style={selected.has(item.id) ? styles.delete : styles.keep}>
                      {selected.has(item.id) ? '✕ Delete' : '✓ Keep'}
                    </Text>
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          </View>
        )}
      />
      <Button
        title={`Delete ${selected.size} (${bytes})`}
        color="#c62828"
        disabled={busy || selected.size === 0}
        onPress={confirm}
      />
      {preview && <PreviewModal {...preview} onClose={() => setPreview(null)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, paddingTop: 48, paddingBottom: 32, paddingHorizontal: 12, gap: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  note: { textAlign: 'center', padding: 4 },
  card: { paddingVertical: 10, gap: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  copy: { marginRight: 8, alignItems: 'center' },
  thumb: { width: 110, height: 110, borderRadius: 6, backgroundColor: '#ddd' },
  delete: { color: '#c62828', paddingVertical: 8, fontWeight: '600' },
  keep: { color: '#2e7d32', paddingVertical: 8, fontWeight: '600' },
});
