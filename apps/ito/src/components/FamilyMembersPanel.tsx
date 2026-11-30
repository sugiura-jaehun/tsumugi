import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { FamilyMember } from '../services/api';
import { colors } from '../theme/colors';

type Props = {
  members: FamilyMember[];
  error: string | null;
  onEditMember: (member: FamilyMember) => void;
};

/** 家族管理者向けにメンバー一覧と編集アクションを表示するパネル。 */
export function FamilyMembersPanel({ members, error, onEditMember }: Props) {
  return (
    <View style={styles.panel}>
      <Text style={styles.title}>家族メンバー（{members.length}人）</Text>

      {members.map((member) => (
        <View key={member.id} style={styles.row}>
          <View style={styles.details}>
            <Text style={styles.name}>{member.name}</Text>
            <Text style={styles.email}>{member.email}</Text>
          </View>
          <View style={styles.actions}>
            <Text style={styles.role}>{member.role === 'owner' ? '管理者' : 'メンバー'}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => onEditMember(member)}
              style={styles.editButton}
            >
              <Text style={styles.editLabel}>変更</Text>
            </Pressable>
          </View>
        </View>
      ))}

      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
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
    marginBottom: 8,
  },
  row: {
    alignItems: 'center',
    borderTopColor: colors.divider,
    borderTopWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  details: {
    flex: 1,
    marginRight: 8,
  },
  name: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '600',
  },
  email: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  actions: {
    alignItems: 'flex-end',
    gap: 3,
  },
  role: {
    color: colors.textMuted,
    fontSize: 12,
  },
  editButton: {
    paddingVertical: 3,
  },
  editLabel: {
    color: colors.brand,
    fontSize: 13,
    fontWeight: '700',
  },
  error: {
    color: colors.danger,
    fontSize: 14,
    marginTop: 8,
  },
});
