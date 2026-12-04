import { FlashList } from '@shopify/flash-list';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  SafeAreaView,
  StatusBar as NativeStatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { UserRole } from '@tsumugi/contracts';
import { AuthScreen } from './src/components/AuthScreen';
import { FamilyMembersPanel } from './src/components/FamilyMembersPanel';
import { InvitePanel } from './src/components/InvitePanel';
import { MediaCard } from './src/components/MediaCard';
import { MemberEditModal } from './src/components/MemberEditModal';
import { SelectionBar } from './src/components/SelectionBar';
import { useMediaFeed } from './src/hooks/useMediaFeed';
import {
  clearToken,
  createInvite,
  deleteMedia,
  fetchFamilyMembers,
  fetchMe,
  getToken,
  saveToken,
  updateFamilyMember,
  uploadMedia,
  type AuthResponse,
  type FamilyMember,
  type InviteResponse,
} from './src/services/api';
import { downloadMedia } from './src/services/download';
import { colors } from './src/theme/colors';

/**
 * Tsumugi モバイル / Web アプリケーションのルートコンポーネント。
 * セッション復元、メディア一覧（FlashList）、アップロード、家族管理の各機能をつなぐ。
 */
export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [booting, setBooting] = useState(true);
  const [role, setRole] = useState<UserRole | null>(null);

  const [inviteResult, setInviteResult] = useState<InviteResponse | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteCopied, setInviteCopied] = useState(false);

  const [familyMembers, setFamilyMembers] = useState<FamilyMember[]>([]);
  const [familyVisible, setFamilyVisible] = useState(false);
  const [familyError, setFamilyError] = useState<string | null>(null);
  const [editingMember, setEditingMember] = useState<FamilyMember | null>(null);

  const [selectedMediaIds, setSelectedMediaIds] = useState<string[]>([]);
  const [selectionMode, setSelectionMode] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [selectionError, setSelectionError] = useState<string | null>(null);

  const { media, nextCursor, loading, setLoading, loadMedia, resetMedia, removeMediaItems } =
    useMediaFeed(token);

  const loadFamilyMembers = useCallback(async (accessToken: string) => {
    try {
      setFamilyError(null);
      const { members } = await fetchFamilyMembers(accessToken);
      setFamilyMembers(members);
    } catch (error) {
      setFamilyError(
        error instanceof Error ? error.message : '家族一覧を読み込めませんでした。',
      );
    }
  }, []);

  // 起動時に保存済みトークンを復元し、有効性を /v1/me で確認する。
  useEffect(() => {
    getToken()
      .then((stored) => {
        setToken(stored);
        if (!stored) return;

        void loadMedia(stored, undefined, true);
        void fetchMe(stored)
          .then((user) => {
            setRole(user.role);
            if (user.role === 'owner') {
              void loadFamilyMembers(stored);
            }
          })
          .catch(() => {
            void clearToken().then(() => setToken(null));
          });
      })
      .finally(() => setBooting(false));
  }, [loadFamilyMembers, loadMedia]);

  const handleAuthenticated = async (result: AuthResponse) => {
    await saveToken(result.accessToken);
    setRole(result.user.role);
    setToken(result.accessToken);
    void loadMedia(result.accessToken, undefined, true);
    if (result.user.role === 'owner') {
      void loadFamilyMembers(result.accessToken);
    }
  };

  const handleLogout = async () => {
    await clearToken();
    setToken(null);
    setRole(null);
    resetMedia();
    setInviteResult(null);
    setInviteError(null);
    setInviteCopied(false);
    setFamilyMembers([]);
    setFamilyVisible(false);
    setFamilyError(null);
    setEditingMember(null);
    setSelectedMediaIds([]);
    setSelectionMode(false);
    setSelectionError(null);
  };

  const handleSelectMedia = useCallback(async () => {
    if (!token) return;

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        '写真へのアクセスが必要です',
        '端末の設定から写真ライブラリへのアクセスを許可してください。',
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      allowsMultipleSelection: true,
      mediaTypes: ['images', 'videos', 'livePhotos'],
      quality: 1,
    });
    if (result.canceled) return;

    try {
      setLoading(true);
      for (const asset of result.assets) {
        await uploadMedia(asset, token);
      }
      await loadMedia(token, undefined, true);
    } catch (error) {
      Alert.alert(
        'アップロードに失敗しました',
        error instanceof Error ? error.message : 'もう一度お試しください。',
      );
    } finally {
      setLoading(false);
    }
  }, [loadMedia, setLoading, token]);

  const handleCreateInvite = async () => {
    if (!token) return;
    try {
      setInviteError(null);
      setInviteResult(await createInvite(token));
      setInviteCopied(false);
    } catch (error) {
      setInviteError(error instanceof Error ? error.message : 'もう一度お試しください。');
    }
  };

  const handleCopyInviteCode = async () => {
    if (!inviteResult) return;
    try {
      await Clipboard.setStringAsync(inviteResult.code);
      setInviteCopied(true);
    } catch {
      setInviteError('コピーできませんでした。もう一度お試しください。');
    }
  };

  const handleSaveMember = async (
    memberId: string,
    values: { email?: string; password?: string },
  ) => {
    if (!token) return;
    await updateFamilyMember(token, memberId, values);
    await loadFamilyMembers(token);
  };

  const handleToggleMediaSelection = (id: string) => {
    const nextIds = selectedMediaIds.includes(id)
      ? selectedMediaIds.filter((selectedId) => selectedId !== id)
      : [...selectedMediaIds, id];

    setSelectionError(null);
    setSelectedMediaIds(nextIds);
    // 手動で全件のチェックを外して 0 件になったら選択モードも自動で終了する。
    setSelectionMode(nextIds.length > 0);
  };

  const clearSelection = () => {
    setSelectedMediaIds([]);
    setSelectionMode(false);
    setSelectionError(null);
  };

  const selectedMedia = media.filter((item) => selectedMediaIds.includes(item.id));
  const downloadableMedia = selectedMedia.filter((item) => Boolean(item.playbackUrl));
  const selectionActive = selectionMode || selectedMediaIds.length > 0;

  const handleDownloadSelected = async () => {
    try {
      setDownloading(true);
      setSelectionError(null);
      const count = await downloadMedia(downloadableMedia);
      clearSelection();
      Alert.alert('ダウンロード完了', `${count}件をダウンロードしました。`);
    } catch (error) {
      setSelectionError(
        error instanceof Error ? error.message : 'ダウンロードに失敗しました。',
      );
    } finally {
      setDownloading(false);
    }
  };

  const executeDeleteSelected = async () => {
    if (!token || selectedMediaIds.length === 0) return;

    try {
      setDeleting(true);
      setSelectionError(null);

      const deletedIds: string[] = [];
      let lastError: string | null = null;

      for (const id of selectedMediaIds) {
        try {
          await deleteMedia(token, id);
          deletedIds.push(id);
        } catch (error) {
          lastError = error instanceof Error ? error.message : '削除に失敗しました。';
        }
      }

      if (deletedIds.length > 0) {
        removeMediaItems(deletedIds);
      }

      if (lastError) {
        const deletedSet = new Set(deletedIds);
        setSelectedMediaIds((current) => current.filter((id) => !deletedSet.has(id)));
        setSelectionError(lastError);
      } else {
        clearSelection();
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteSelected = () => {
    if (selectedMediaIds.length === 0 || deleting) return;
    const confirmMessage = `選択中の${selectedMediaIds.length}件を削除しますか？この操作は元に戻せません。`;

    // React Native Web では Alert.alert の複数ボタンが発火しないため window.confirm を使う。
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(confirmMessage)) {
        void executeDeleteSelected();
      }
      return;
    }

    Alert.alert('削除の確認', confirmMessage, [
      { text: 'キャンセル', style: 'cancel' },
      { text: '削除する', style: 'destructive', onPress: () => void executeDeleteSelected() },
    ]);
  };

  if (booting) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.center}>
          <ActivityIndicator color={colors.brand} />
        </View>
      </SafeAreaView>
    );
  }

  if (!token) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <View style={styles.container}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>つむぎ</Text>
            <Text style={styles.subtitle}>家族の思い出を、ひとつに。</Text>
          </View>

          <View style={styles.headerActions}>
            {role === 'owner' && (
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleCreateInvite()}
                style={styles.textButton}
              >
                <Text style={styles.textButtonLabel}>招待</Text>
              </Pressable>
            )}
            {role === 'owner' && (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const nextVisible = !familyVisible;
                  setFamilyVisible(nextVisible);
                  if (nextVisible) {
                    void loadFamilyMembers(token);
                  }
                }}
                style={styles.textButton}
              >
                <Text style={styles.textButtonLabel}>家族</Text>
              </Pressable>
            )}
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setSelectionMode((current) => !current);
                setSelectedMediaIds([]);
                setSelectionError(null);
              }}
              style={styles.textButton}
            >
              <Text style={styles.textButtonLabel}>
                {selectionActive ? '選択終了' : '選択'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleLogout()}
              style={styles.textButton}
            >
              <Text style={styles.textButtonLabel}>退出</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleSelectMedia()}
              style={styles.addButton}
            >
              <Text style={styles.addButtonText}>追加</Text>
            </Pressable>
          </View>
        </View>

        {inviteResult && (
          <InvitePanel
            invite={inviteResult}
            copied={inviteCopied}
            onCopy={() => void handleCopyInviteCode()}
            onClose={() => {
              setInviteResult(null);
              setInviteCopied(false);
            }}
          />
        )}

        {inviteError && (
          <Text accessibilityRole="alert" style={styles.inviteError}>
            {inviteError}
          </Text>
        )}

        {role === 'owner' && familyVisible && (
          <FamilyMembersPanel
            members={familyMembers}
            error={familyError}
            onEditMember={setEditingMember}
          />
        )}

        <FlashList
          data={media}
          numColumns={3}
          contentContainerStyle={styles.list}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <MediaCard
              item={item}
              isSelected={selectedMediaIds.includes(item.id)}
              selectionActive={selectionActive}
              onToggleSelection={handleToggleMediaSelection}
            />
          )}
          onEndReached={() => {
            if (nextCursor && !loading) {
              void loadMedia(token, nextCursor);
            }
          }}
          onEndReachedThreshold={0.5}
          refreshing={loading}
          onRefresh={() => void loadMedia(token, undefined, true)}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>まだ思い出がありません</Text>
              <Text style={styles.emptyText}>
                「追加」から写真や動画を選んで共有できます。
              </Text>
            </View>
          }
          ListFooterComponent={loading ? <ActivityIndicator color={colors.brand} /> : null}
        />
      </View>

      {selectedMediaIds.length > 0 && (
        <SelectionBar
          selectedCount={selectedMediaIds.length}
          downloadableCount={downloadableMedia.length}
          downloading={downloading}
          deleting={deleting}
          error={selectionError}
          onDownload={() => void handleDownloadSelected()}
          onDelete={handleDeleteSelected}
          onCancel={clearSelection}
        />
      )}

      <MemberEditModal
        member={editingMember}
        onClose={() => setEditingMember(null)}
        onSave={handleSaveMember}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    backgroundColor: colors.background,
    flex: 1,
    // React Native 標準の SafeAreaView は Android でステータスバー余白を付与しないため明示補完する。
    paddingTop: Platform.OS === 'android' ? (NativeStatusBar.currentHeight ?? 24) : 0,
  },
  container: {
    flex: 1,
    padding: 12,
  },
  center: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    padding: 12,
  },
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
  list: {
    paddingBottom: 32,
  },
  inviteError: {
    color: colors.danger,
    fontSize: 14,
    marginBottom: 8,
  },
  empty: {
    alignItems: 'center',
    paddingHorizontal: 32,
    paddingTop: 80,
  },
  emptyTitle: {
    color: colors.textPrimary,
    fontSize: 18,
    fontWeight: '700',
  },
  emptyText: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 8,
    textAlign: 'center',
  },
});
