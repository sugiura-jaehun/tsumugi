import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { ImageStyle, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme/colors';
import type { MediaItem } from '../types/media';
import { LivePhotoPreview } from './LivePhotoPreview';
import { VideoPlayer } from './VideoPlayer';

const HOVER_OUT_DELAY_MS = 160;

type Props = {
  item: MediaItem;
  isSelected: boolean;
  selectionActive: boolean;
  onToggleSelection: (id: string) => void;
};

/**
 * 3 列グリッドの 1 セルと、タップ時に開く詳細プレビューモーダルを描画する。
 */
export function MediaCard({ item, isSelected, selectionActive, onToggleSelection }: Props) {
  const [previewVisible, setPreviewVisible] = useState(false);
  const [hovered, setHovered] = useState(false);

  // 長押し直後に発生する onPress を無視し、選択直後にプレビューが開く誤動作を防ぐ。
  const longPressTriggered = useRef(false);
  const hoverOutTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (hoverOutTimer.current) {
        clearTimeout(hoverOutTimer.current);
      }
    };
  }, []);

  // × ボタンや選択終了などで選択モードが閉じた際、スマホの擬似ホバー残留による丸表示も消す。
  useEffect(() => {
    if (!selectionActive) {
      setHovered(false);
    }
  }, [selectionActive]);

  const thumbnailSource = item.thumbnailUri ?? item.playbackUrl ?? item.uri;
  const author = item.author?.name ?? item.authorName ?? 'あなた';
  const date = item.createdAt.slice(0, 10);
  const mediaLabel = item.kind === 'video' ? '動画' : '写真';

  const supportsHover = () =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(hover: hover)').matches;

  const showSelectionControl = () => {
    // タッチ専用端末（スマホ）の擬似ホバーで選択丸が残るのを防ぐため、マウス等のホバー対応環境のみ反応させる。
    if (!supportsHover()) return;
    if (hoverOutTimer.current) {
      clearTimeout(hoverOutTimer.current);
    }
    setHovered(true);
  };

  const hideSelectionControl = () => {
    hoverOutTimer.current = setTimeout(() => setHovered(false), HOVER_OUT_DELAY_MS);
  };

  const handleCardPress = () => {
    if (longPressTriggered.current) {
      longPressTriggered.current = false;
      return;
    }
    if (selectionActive) {
      if (isSelected) {
        setHovered(false);
      }
      onToggleSelection(item.id);
    } else {
      setPreviewVisible(true);
    }
  };

  const renderPreviewContent = () => {
    if (item.kind === 'video' && item.status === 'ready' && item.playbackUrl) {
      return <VideoPlayer uri={item.playbackUrl} style={styles.previewVideo} />;
    }

    if (
      item.kind === 'livePhoto' &&
      item.status === 'ready' &&
      item.playbackUrl &&
      item.pairedVideoUrl
    ) {
      return (
        <LivePhotoPreview
          photoUri={item.playbackUrl}
          pairedVideoUri={item.pairedVideoUrl}
        />
      );
    }

    if (thumbnailSource) {
      return (
        <Image
          source={item.playbackUrl ?? thumbnailSource}
          contentFit="contain"
          transition={200}
          style={styles.previewImage as ImageStyle}
        />
      );
    }

    return (
      <Text style={styles.previewMessage}>
        {item.status === 'failed' ? '変換に失敗しました。' : '閲覧用ファイルを準備中です。'}
      </Text>
    );
  };

  const isProcessing = item.status === 'processing' || item.uploadState === 'processing';
  const showCheckbox = hovered || selectionActive || isSelected;

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          selectionActive
            ? `${author}の${mediaLabel}を${isSelected ? '選択解除' : '選択'}`
            : `${author}の${mediaLabel}を開く`
        }
        onLongPress={() => {
          longPressTriggered.current = true;
          onToggleSelection(item.id);
        }}
        onPress={handleCardPress}
        onHoverIn={showSelectionControl}
        onHoverOut={hideSelectionControl}
        style={[styles.card, isSelected && styles.selectedCard]}
      >
        {thumbnailSource ? (
          <Image
            source={thumbnailSource}
            contentFit="cover"
            transition={200}
            recyclingKey={item.id}
            style={styles.image as ImageStyle}
          />
        ) : (
          <View style={[styles.image, styles.placeholder]}>
            <Text style={styles.placeholderText}>{mediaLabel}</Text>
          </View>
        )}

        {(item.kind === 'video' || item.kind === 'livePhoto') && (
          <View style={styles.kindBadge}>
            <Text style={styles.kindBadgeText}>
              {item.kind === 'livePhoto' ? 'LIVE' : '動画'}
            </Text>
          </View>
        )}

        {showCheckbox && (
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: isSelected }}
            accessibilityLabel={`${author}の${mediaLabel}を選択`}
            onHoverIn={showSelectionControl}
            onPress={(event) => {
              event.stopPropagation();
              // スマホブラウザではタップ後に擬似ホバーが残るため、解除時はホバー状態も落とす。
              if (isSelected) {
                setHovered(false);
              }
              onToggleSelection(item.id);
            }}
            style={[styles.selectionControl, isSelected && styles.selectionControlChecked]}
          >
            {isSelected && <Text style={styles.selectionCheck}>✓</Text>}
          </Pressable>
        )}

        <View style={styles.meta}>
          <Text numberOfLines={1} style={styles.author}>
            {author}
          </Text>
          <Text style={styles.date}>{date}</Text>
        </View>

        {item.caption ? <Text style={styles.caption}>{item.caption}</Text> : null}
        {isProcessing ? <Text style={styles.statusNote}>閲覧用ファイルを準備中</Text> : null}
        {item.status === 'failed' ? (
          <Text style={styles.statusNote}>変換に失敗しました</Text>
        ) : null}
      </Pressable>

      <Modal
        animationType="fade"
        transparent
        visible={previewVisible}
        onRequestClose={() => setPreviewVisible(false)}
      >
        <View style={styles.previewBackdrop}>
          <View style={styles.preview}>
            <View style={styles.previewHeader}>
              <Text numberOfLines={1} style={styles.previewTitle}>
                {author}　{date}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="プレビューを閉じる"
                onPress={() => setPreviewVisible(false)}
                style={styles.closeButton}
              >
                <Text style={styles.closeLabel}>閉じる</Text>
              </Pressable>
            </View>

            {renderPreviewContent()}

            {item.caption ? <Text style={styles.previewCaption}>{item.caption}</Text> : null}
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.borderStrong,
    borderRadius: 12,
    borderWidth: 1,
    flex: 1,
    margin: 4,
    overflow: 'hidden',
  },
  selectedCard: {
    borderColor: colors.brand,
    borderWidth: 2,
  },
  image: {
    aspectRatio: 1,
    backgroundColor: colors.surfaceMuted,
    width: '100%',
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderText: {
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: '600',
  },
  kindBadge: {
    backgroundColor: colors.overlayBadge,
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 3,
    position: 'absolute',
    right: 6,
    top: 6,
  },
  kindBadgeText: {
    color: colors.textInverse,
    fontSize: 10,
    fontWeight: '700',
  },
  selectionControl: {
    alignItems: 'center',
    backgroundColor: colors.selectionSurface,
    borderColor: colors.textMuted,
    borderRadius: 14,
    borderWidth: 1,
    height: 28,
    justifyContent: 'center',
    left: 7,
    position: 'absolute',
    top: 7,
    width: 28,
  },
  selectionControlChecked: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  selectionCheck: {
    color: colors.textInverse,
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 20,
  },
  meta: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 5,
    paddingHorizontal: 8,
    paddingTop: 7,
  },
  author: {
    color: colors.textPrimary,
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
  },
  date: {
    color: colors.textMuted,
    fontSize: 10,
  },
  caption: {
    color: colors.textSecondary,
    fontSize: 11,
    paddingBottom: 8,
    paddingHorizontal: 8,
    paddingTop: 4,
  },
  statusNote: {
    color: colors.warning,
    fontSize: 11,
    fontWeight: '600',
    paddingBottom: 8,
    paddingHorizontal: 8,
  },
  previewBackdrop: {
    alignItems: 'center',
    backgroundColor: colors.overlayPreview,
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  preview: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    maxHeight: '100%',
    maxWidth: 720,
    overflow: 'hidden',
    width: '100%',
  },
  previewHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  previewTitle: {
    color: colors.textPrimary,
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    marginRight: 12,
  },
  closeButton: {
    padding: 5,
  },
  closeLabel: {
    color: colors.brand,
    fontSize: 14,
    fontWeight: '700',
  },
  previewImage: {
    aspectRatio: 1,
    backgroundColor: colors.mediaCanvas,
    width: '100%',
  },
  previewVideo: {
    aspectRatio: 16 / 9,
    backgroundColor: colors.mediaCanvas,
    width: '100%',
  },
  previewMessage: {
    color: colors.textMuted,
    padding: 32,
    textAlign: 'center',
  },
  previewCaption: {
    color: colors.textSecondary,
    fontSize: 14,
    padding: 16,
  },
});
