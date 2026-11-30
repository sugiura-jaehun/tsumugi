import { Image } from 'expo-image';
import { useState } from 'react';
import { ImageStyle, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme/colors';
import { VideoPlayer } from './VideoPlayer';

type Props = {
  photoUri: string;
  pairedVideoUri: string;
};

/**
 * 変換済み JPEG とペア MP4 を切り替えて表示する Live Photo プレビュー。
 * 変換後ファイルは Apple 固有の Live Photo メタデータを持たないため、
 * プラットフォームを問わず確実に再生できる明示的な切替 UI を採用している。
 */
export function LivePhotoPreview({ photoUri, pairedVideoUri }: Props) {
  const [showMotion, setShowMotion] = useState(false);

  return (
    <View>
      {showMotion ? (
        <VideoPlayer uri={pairedVideoUri} style={styles.preview} />
      ) : (
        <Image source={photoUri} contentFit="contain" style={styles.preview as ImageStyle} />
      )}

      <Pressable
        accessibilityRole="button"
        onPress={() => setShowMotion((value) => !value)}
        style={styles.toggleButton}
      >
        <Text style={styles.toggleLabel}>
          {showMotion ? '写真を見る' : 'LIVE の動画を見る'}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  preview: {
    alignItems: 'center',
    aspectRatio: 1,
    backgroundColor: colors.mediaCanvas,
    justifyContent: 'center',
    width: '100%',
  },
  toggleButton: {
    alignItems: 'center',
    backgroundColor: colors.textSecondary,
    padding: 12,
  },
  toggleLabel: {
    color: colors.textInverse,
    fontSize: 14,
  },
});
