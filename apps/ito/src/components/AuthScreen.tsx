import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  SafeAreaView,
  StatusBar as NativeStatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { request, type AuthResponse } from '../services/api';
import { colors } from '../theme/colors';

type AuthMode = 'login' | 'register';

type Props = {
  onAuthenticated: (result: AuthResponse) => Promise<void>;
};

/**
 * ログインおよび新規家族登録を行う認証画面。
 * 最初の登録者は招待コード不要で家族の管理者になり、2 人目以降は招待コードで参加する。
 */
export function AuthScreen({ onAuthenticated }: Props) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async () => {
    const normalizedEmail = email.trim();
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      setErrorMessage('メールアドレスを入力してください。');
      return;
    }
    if (password.length < 8) {
      setErrorMessage('パスワードは8文字以上で入力してください。');
      return;
    }

    try {
      setSubmitting(true);
      setErrorMessage(null);

      const payload =
        mode === 'register'
          ? {
              email: normalizedEmail,
              password,
              displayName: displayName.trim() || undefined,
              inviteCode: inviteCode.trim() || undefined,
            }
          : { email: normalizedEmail, password };

      const result = await request<AuthResponse>(`/v1/auth/${mode}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await onAuthenticated(result);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '入力を確認してください。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <StatusBar style="dark" />
        <Text style={styles.title}>つむぎ</Text>
        <Text style={styles.lead}>家族だけの思い出アルバム</Text>

        <View style={styles.tabs}>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: mode === 'login' }}
            onPress={() => {
              setMode('login');
              setErrorMessage(null);
            }}
            style={[styles.tab, mode === 'login' && styles.activeTab]}
          >
            <Text style={styles.tabLabel}>ログイン</Text>
          </Pressable>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: mode === 'register' }}
            onPress={() => {
              setMode('register');
              setErrorMessage(null);
            }}
            style={[styles.tab, mode === 'register' && styles.activeTab]}
          >
            <Text style={styles.tabLabel}>新規登録</Text>
          </Pressable>
        </View>

        {mode === 'register' && (
          <TextInput
            placeholder="表示名"
            value={displayName}
            onChangeText={setDisplayName}
            style={styles.input}
            autoCapitalize="words"
          />
        )}

        <TextInput
          placeholder="メールアドレス"
          value={email}
          onChangeText={setEmail}
          style={styles.input}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
        />

        <TextInput
          placeholder="パスワード（8文字以上）"
          value={password}
          onChangeText={setPassword}
          style={styles.input}
          secureTextEntry
        />

        {mode === 'register' && (
          <TextInput
            placeholder="招待コード（最初の登録時は不要）"
            value={inviteCode}
            onChangeText={setInviteCode}
            style={styles.input}
            autoCapitalize="none"
          />
        )}

        {errorMessage && (
          <Text accessibilityRole="alert" style={styles.error}>
            {errorMessage}
          </Text>
        )}

        <Pressable
          accessibilityRole="button"
          onPress={() => void handleSubmit()}
          disabled={submitting}
          style={[styles.submitButton, submitting && styles.disabled]}
        >
          {submitting ? (
            <ActivityIndicator color={colors.textInverse} />
          ) : (
            <Text style={styles.submitText}>
              {mode === 'login' ? 'ログイン' : '家族をはじめる'}
            </Text>
          )}
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    backgroundColor: colors.background,
    flex: 1,
    paddingTop: Platform.OS === 'android' ? (NativeStatusBar.currentHeight ?? 24) : 0,
  },
  container: {
    backgroundColor: colors.background,
    flex: 1,
    justifyContent: 'center',
    padding: 16,
  },
  title: {
    color: colors.textPrimary,
    fontSize: 42,
    fontWeight: '800',
    letterSpacing: 4,
    textAlign: 'center',
  },
  lead: {
    color: colors.textMuted,
    marginBottom: 32,
    marginTop: 8,
    textAlign: 'center',
  },
  tabs: {
    flexDirection: 'row',
    marginBottom: 16,
  },
  tab: {
    alignItems: 'center',
    borderBottomColor: colors.borderStrong,
    borderBottomWidth: 2,
    flex: 1,
    padding: 12,
  },
  activeTab: {
    borderBottomColor: colors.brand,
  },
  tabLabel: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  input: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 10,
    borderWidth: 1,
    fontSize: 16,
    marginBottom: 12,
    padding: 14,
  },
  error: {
    color: colors.danger,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 4,
  },
  submitButton: {
    alignItems: 'center',
    backgroundColor: colors.brand,
    borderRadius: 12,
    justifyContent: 'center',
    marginTop: 8,
    minHeight: 50,
  },
  submitText: {
    color: colors.textInverse,
    fontSize: 16,
    fontWeight: '700',
  },
  disabled: {
    opacity: 0.65,
  },
});
