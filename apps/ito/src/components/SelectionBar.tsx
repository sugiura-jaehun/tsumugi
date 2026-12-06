import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme/colors';

type Props = {
  selectedCount: number;
  downloadableCount: number;
  downloading: boolean;
  deleting: boolean;
  error: string | null;
  onDownload: () => void;
  onDelete: () => void;
  onCancel: () => void;
};

/**
 * 複数メディア選択中に画面下部へ表示する操作バー。
 * 左端に選択解除（×）、右側にダウンロードと削除（赤ボタン）を配置する。
 */
export function SelectionBar({
  selectedCount,
  downloadableCount,
  downloading,
  deleting,
  error,
  onDownload,
  onDelete,
  onCancel,
}: Props) {
  const busy = downloading || deleting;
  const downloadDisabled = busy || downloadableCount === 0;
  const deleteDisabled = busy || selectedCount === 0;

  return (
    <View style={styles.bar}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="選択を解除"
        disabled={busy}
        onPress={onCancel}
        style={[styles.closeButton, busy && styles.disabled]}
      >
        <Text style={styles.closeLabel}>×</Text>
      </Pressable>

      <View style={styles.textGroup}>
        <Text style={styles.count}>{selectedCount}件を選択中</Text>
        {error && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        )}
      </View>

      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          disabled={downloadDisabled}
          onPress={onDownload}
          style={[styles.downloadButton, downloadDisabled && styles.disabled]}
        >
          {downloading ? (
            <ActivityIndicator color={colors.textInverse} />
          ) : (
            <Text style={styles.actionLabel}>
              ダウンロード{downloadableCount > 0 ? `（${downloadableCount}）` : ''}
            </Text>
          )}
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="選択した項目を削除"
          disabled={deleteDisabled}
          onPress={onDelete}
          style={[styles.deleteButton, deleteDisabled && styles.disabled]}
        >
          {deleting ? (
            <ActivityIndicator color={colors.textInverse} />
          ) : (
            <Text style={styles.actionLabel}>削除</Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    alignItems: 'center',
    backgroundColor: colors.textPrimary,
    borderRadius: 16,
    bottom: 16,
    flexDirection: 'row',
    gap: 10,
    left: 16,
    padding: 12,
    position: 'absolute',
    right: 16,
    shadowColor: colors.shadow,
    shadowOpacity: 0.2,
    shadowRadius: 10,
  },
  closeButton: {
    alignItems: 'center',
    backgroundColor: colors.surfaceOnDark,
    borderRadius: 18,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  closeLabel: {
    color: colors.textInverse,
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 22,
  },
  textGroup: {
    flex: 1,
  },
  count: {
    color: colors.textInverse,
    fontSize: 14,
    fontWeight: '700',
  },
  error: {
    color: colors.dangerOnDark,
    fontSize: 11,
    lineHeight: 15,
    marginTop: 3,
  },
  actions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  downloadButton: {
    alignItems: 'center',
    backgroundColor: colors.accentWarm,
    borderRadius: 10,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: 12,
  },
  deleteButton: {
    alignItems: 'center',
    backgroundColor: colors.danger,
    borderRadius: 10,
    justifyContent: 'center',
    minHeight: 40,
    minWidth: 60,
    paddingHorizontal: 12,
  },
  actionLabel: {
    color: colors.textInverse,
    fontSize: 13,
    fontWeight: '800',
  },
  disabled: {
    opacity: 0.55,
  },
});
