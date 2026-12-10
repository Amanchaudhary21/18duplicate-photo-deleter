import { Button, Modal, StyleSheet, Text, View } from 'react-native';

// Works the same on phones and in the browser (react-native-web has no Alert).
export default function ConfirmDialog({ dialog, onClose }) {
  if (!dialog) return null;
  const { title, message, confirmLabel, onConfirm } = dialog;
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose}>
      <View style={styles.shade}>
        <View style={styles.box}>
          <Text style={styles.title}>{title}</Text>
          {!!message && <Text>{message}</Text>}
          <View style={styles.row}>
            <Button title={onConfirm ? 'Cancel' : 'OK'} onPress={onClose} />
            {onConfirm && (
              <Button
                title={confirmLabel}
                color="#c62828"
                onPress={() => {
                  onClose();
                  onConfirm();
                }}
              />
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  shade: { flex: 1, backgroundColor: '#0008', alignItems: 'center', justifyContent: 'center' },
  box: { backgroundColor: 'white', borderRadius: 12, padding: 20, gap: 12, width: '85%', maxWidth: 420 },
  title: { fontSize: 18, fontWeight: '700' },
  row: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12 },
});
