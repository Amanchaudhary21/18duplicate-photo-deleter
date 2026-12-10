import { useRef, useState } from 'react';
import { Button, Linking, Platform, StyleSheet, Text, View } from 'react-native';

import { findDuplicates } from '../core/duplicates';
import {
  createFingerprinter,
  loadAll,
  requestPermission,
  setSampleMode,
} from '../services/library';
import { homeNote } from '../services/messages';

export default function HomeScreen({ onResult }) {
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [message, setMessage] = useState('');
  const [denied, setDenied] = useState(false);
  const cancel = useRef(false);

  async function scan(samples = false) {
    setSampleMode(samples);
    cancel.current = false;
    setScanning(true);
    setMessage('');
    setDenied(false);
    setProgress({ done: 0, total: 0 });
    try {
      const permission = await requestPermission();
      if (!permission.granted) {
        setDenied(true);
        return;
      }
      const items = await loadAll();
      if (Platform.OS === 'web' && items.length === 0) return;
      const reader = await createFingerprinter();
      const result = await findDuplicates(items, reader.fingerprint, {
        onProgress: (done, total) => setProgress({ done, total }),
        isCancelled: () => cancel.current,
      });
      await reader.save();
      onResult({ ...result, limited: permission.accessPrivileges === 'limited' });
    } catch (error) {
      setMessage(`Scan failed: ${error.message}`);
    } finally {
      setScanning(false);
    }
  }

  return (
    <View style={styles.page}>
      <Text style={styles.title}>Duplicate Cleaner</Text>
      {scanning ? (
        <>
          <Text style={styles.text}>
            {progress.total ? `Checking ${progress.done} of ${progress.total}` : 'Reading library…'}
          </Text>
          <Button title="Stop" onPress={() => (cancel.current = true)} />
        </>
      ) : (
        <>
          <Text style={styles.text}>
            Find duplicate photos and videos.{'\n'}
            {homeNote}
          </Text>
          {Platform.OS === 'web' ? (
            <>
              <Button title="Try with sample photos" onPress={() => scan(true)} />
              <Button title="Choose photos from this computer" onPress={() => scan(false)} />
            </>
          ) : (
            <Button title="Scan" onPress={() => scan()} />
          )}
        </>
      )}
      {denied && (
        <>
          <Text style={styles.text}>Photo access is off, so nothing can be checked.</Text>
          <Button title="Open Settings" onPress={() => Linking.openSettings()} />
        </>
      )}
      {!!message && <Text style={styles.text}>{message}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  title: { fontSize: 24, fontWeight: '700' },
  text: { textAlign: 'center', fontSize: 16 },
});
