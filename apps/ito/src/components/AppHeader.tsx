import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { UserRole } from '@tsumugi/contracts';
import { colors } from '../theme/colors';

type Props = {
  role: UserRole | null;
  selectionActive: boolean;
  onCreateInvite: () => void;
  onToggleFamily: () => void;
  onToggleSelectionMode: () => void;
  onLogout: () => void;
  onAddMedia: () => void;
};

/**
 * ホーム画面上部のブランドタイトルと操作アクション群（招待・家族・選択・退出・追加）。
 */
export function AppHeader({
  role,
  selectionActive,
  onCreateInvite,
  onToggleFamily,
  onToggleSelectionMode,
  onLogout,
  onAddMedia,
}: Props) {
  return (
    <View style={styles.header}>
      <View>
        <Text style={styles.title}>つむぎ</Text>
        <Text style={styles.subtitle}>家族の思い出を、ひとつに。</Text>
      </View>

      <View style={styles.headerActions}>
        {role === 'owner' && (
          <Pressable
            accessibilityRole="button"
            onPress={onCreateInvite}
            style={styles.textButton}
          >
            <Text style={styles.textButtonLabel}>招待</Text>
          </Pressable>
        )}
        {role === 'owner' && (
          <Pressable
            accessibilityRole="button"
            onPress={onToggleFamily}
            style={styles.textButton}
          >
            <Text style={styles.textButtonLabel}>家族</Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          onPress={onToggleSelectionMode}
          style={styles.textButton}
        >
          <Text style={styles.textButtonLabel}>{selectionActive ? '選択終了' : '選択'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onLogout} style={styles.textButton}>
          <Text style={styles.textButtonLabel}>退出</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onAddMedia} style={styles.addButton}>
          <Text style={styles.addButtonText}>追加</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 16,
  },
  headerActions: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'flex-end',
  },
  title: {
    color: colors.textPrimary,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 2,
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: 13,
    marginTop: 2,
  },
  addButton: {
    backgroundColor: colors.brand,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  addButtonText: {
    color: colors.textInverse,
    fontSize: 14,
    fontWeight: '700',
  },
  textButton: {
    padding: 8,
  },
  textButtonLabel: {
    color: colors.textMuted,
    fontSize: 13,
  },
});
