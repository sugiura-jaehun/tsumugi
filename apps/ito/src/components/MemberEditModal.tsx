import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { FamilyMember } from '../services/api';
import { colors } from '../theme/colors';

type Props = {
  member: FamilyMember | null;
  onClose: () => void;
  onSave: (memberId: string, values: { email?: string; password?: string }) => Promise<void>;
};

/** 家族管理者がメンバーのメールアドレス・パスワードを更新するモーダル。 */
export function MemberEditModal({ member, onClose, onSave }: Props) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!member) return;
    setEmail(member.email);
    setPassword('');
    setErrorMessage(null);
  }, [member]);

  const handleSave = async () => {
    if (!member) return;

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      setErrorMessage('メールアドレスを入力してください。');
      return;
    }
    if (password && password.length < 8) {
      setErrorMessage('新しいパスワードは8文字以上で入力してください。');
      return;
    }

    const values = {
      ...(normalizedEmail !== member.email ? { email: normalizedEmail } : {}),
      ...(password ? { password } : {}),
    };
    if (Object.keys(values).length === 0) {
      onClose();
      return;
    }

    try {
      setSaving(true);
      setErrorMessage(null);
      await onSave(member.id, values);
      onClose();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '変更を保存できませんでした。');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal animationType="fade" transparent visible={member !== null} onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.dialog}>
          <Text style={styles.title}>{member?.name}の設定</Text>

          <Text style={styles.label}>メールアドレス</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            style={styles.input}
          />

          <Text style={styles.label}>新しいパスワード（変更する場合のみ）</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="8文字以上"
            secureTextEntry
            style={styles.input}
          />

          {errorMessage && (
            <Text accessibilityRole="alert" style={styles.error}>
              {errorMessage}
            </Text>
          )}

          <View style={styles.actions}>
            <Pressable accessibilityRole="button" onPress={onClose} style={styles.cancelButton}>
              <Text style={styles.cancelLabel}>キャンセル</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={() => void handleSave()}
              style={[styles.saveButton, saving && styles.disabled]}
            >
              {saving ? (
                <ActivityIndicator color={colors.textInverse} />
              ) : (
                <Text style={styles.saveLabel}>保存</Text>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    alignItems: 'center',
    backgroundColor: colors.overlayModal,
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  dialog: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    maxWidth: 460,
    padding: 20,
    width: '100%',
  },
  title: {
    color: colors.textPrimary,
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 18,
  },
  label: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 6,
  },
  input: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 10,
    borderWidth: 1,
    fontSize: 16,
    marginBottom: 14,
    padding: 12,
  },
  error: {
    color: colors.danger,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 8,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'flex-end',
    marginTop: 4,
  },
  cancelButton: {
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  cancelLabel: {
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: '700',
  },
  saveButton: {
    alignItems: 'center',
    backgroundColor: colors.brand,
    borderRadius: 10,
    minWidth: 74,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  saveLabel: {
    color: colors.textInverse,
    fontSize: 14,
    fontWeight: '700',
  },
  disabled: {
    opacity: 0.65,
  },
});
