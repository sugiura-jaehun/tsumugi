import { useVideoPlayer, VideoView } from 'expo-video';
import { StyleProp, StyleSheet, ViewStyle } from 'react-native';
import { colors } from '../theme/colors';

type Props = {
  uri: string;
  style?: StyleProp<ViewStyle>;
};

/** 変換済み MP4 動画をネイティブコントロール付きで再生するコンポーネント。 */
export function VideoPlayer({ uri, style }: Props) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = false;
  });

  return <VideoView player={player} style={[styles.video, style]} nativeControls />;
}

const styles = StyleSheet.create({
  video: {
    aspectRatio: 1,
    backgroundColor: colors.mediaCanvas,
    width: '100%',
  },
});
