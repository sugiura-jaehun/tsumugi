import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { InviteResponse } from '../services/api';
import { colors } from '../theme/colors';

type Props = {
  invite: InviteResponse;
  copied: boolean;
  onCopy: () => void;
  onClose: () => void;
};

/** 発行した使い捨て招待コードを表示し、クリップボードへコピーできるパネル。 */
export function InvitePanel({ invite, copied, onCopy, onClose }: Props) {
  return (
    <View style={styles.panel}>
      <Text style={styles.title}>家族への招待コード</Text>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="招待コードをコピー"
        onPress={onCopy}
        style={styles.codeButton}
      >
        <Text selectable style={styles.code}>
          {invite.code}
        </Text>
        <Text style={styles.copyHint}>
          {copied ? 'コピーしました' : 'タップしてコピー'}
        </Text>
      </Pressable>

      <Text style={styles.description}>
        {invite.expiresInHours}時間以内に、このコードを家族に共有してください。
      </Text>

      <Pressable accessibilityRole="button" onPress={onClose} style={styles.closeButton}>
        <Text style={styles.closeLabel}>閉じる</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
    padding: 16,
  },
  title: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  codeButton: {
    alignSelf: 'flex-start',
    marginTop: 8,
  },
  code: {
    color: colors.brand,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 3,
  },
  copyHint: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 3,
  },
  description: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 8,
  },
  closeButton: {
    alignSelf: 'flex-start',
    marginTop: 10,
    paddingVertical: 4,
  },
  closeLabel: {
    color: colors.brand,
    fontSize: 14,
    fontWeight: '700',
  },
});
