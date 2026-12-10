import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { Button, Modal, Platform, StyleSheet, Text, View } from 'react-native';

import { localUri } from '../services/library';

function Video({ item }) {
  const [source, setSource] = useState(Platform.OS === 'android' ? item.uri : null);
  const player = useVideoPlayer(source);

  useEffect(() => {
    if (Platform.OS !== 'android') {
      localUri(item).then((local) => setSource(local?.uri ?? null));
    }
  }, [item]);

  return <VideoView player={player} style={styles.media} nativeControls />;
}

// Shows one copy at a time; Previous/Next compares the copies.
export default function PreviewModal({ items, start, onClose }) {
  const [index, setIndex] = useState(start);
  const item = items[index];
  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View style={styles.page}>
        {item.isVideo ? (
          <Video key={item.id} item={item} />
        ) : (
          <Image source={item.uri} style={styles.media} contentFit="contain" />
        )}
        <Text style={styles.text}>
          Copy {index + 1} of {items.length}
          {'\n'}
          {item.name} • {item.width} × {item.height}
          {'\n'}
          {new Date(item.created).toLocaleString()}
        </Text>
        <View style={styles.row}>
          <Button title="Previous" disabled={index === 0} onPress={() => setIndex(index - 1)} />
          <Button title="Close" onPress={onClose} />
          <Button
            title="Next"
            disabled={index === items.length - 1}
            onPress={() => setIndex(index + 1)}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'black', paddingVertical: 48, paddingHorizontal: 12, gap: 12 },
  media: { flex: 1 },
  text: { color: 'white', textAlign: 'center' },
  row: { flexDirection: 'row', justifyContent: 'space-around' },
});
