import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme/colors';

type Props = {
  selectedCount: number;
  downloadableCount: number;
  downloading: boolean;
  error: string | null;
  onDownload: () => void;
  onCancel: () => void;
};

/** 複数メディア選択中に画面下部へ表示する一括ダウンロードアクションバー。 */
export function SelectionBar({
  selectedCount,
  downloadableCount,
  downloading,
  error,
  onDownload,
  onCancel,
}: Props) {
  const downloadDisabled = downloading || downloadableCount === 0;

  return (
    <View style={styles.bar}>
      <View style={styles.textGroup}>
        <Text style={styles.count}>{selectedCount}件を選択中</Text>
        {error && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        )}
      </View>

      <Pressable
        accessibilityRole="button"
        disabled={downloadDisabled}
        onPress={onDownload}
        style={[styles.downloadButton, downloadDisabled && styles.disabled]}
      >
        {downloading ? (
          <ActivityIndicator color={colors.textInverse} />
        ) : (
          <Text style={styles.downloadLabel}>
            ダウンロード{downloadableCount > 0 ? `（${downloadableCount}）` : ''}
          </Text>
        )}
      </Pressable>

      <Pressable
        accessibilityRole="button"
        disabled={downloading}
        onPress={onCancel}
        style={styles.cancelButton}
      >
        <Text style={styles.cancelLabel}>解除</Text>
      </Pressable>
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
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 10,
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
  downloadButton: {
    alignItems: 'center',
    backgroundColor: colors.accentWarm,
    borderRadius: 10,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: 12,
  },
  downloadLabel: {
    color: colors.textInverse,
    fontSize: 13,
    fontWeight: '800',
  },
  cancelButton: {
    paddingHorizontal: 4,
    paddingVertical: 10,
  },
  cancelLabel: {
    color: colors.textInverseMuted,
    fontSize: 13,
    fontWeight: '700',
  },
  disabled: {
    opacity: 0.65,
  },
});
