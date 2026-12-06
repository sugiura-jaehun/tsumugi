/**
 * Tsumugi（「紡ぎ」）の世界観に合わせた温かみのあるアースカラーパレット。
 * 各コンポーネントへのカラーコード直書きを避け、視覚的一貫性と保守性を保つ。
 */
export const colors = {
  background: '#f6f4f0',
  surface: '#ffffff',
  surfaceMuted: '#e9e6e1',
  mediaCanvas: '#201f1d',

  textPrimary: '#27211c',
  textSecondary: '#4a433d',
  textMuted: '#756e67',
  textInverse: '#ffffff',
  textInverseMuted: '#e7ded4',

  brand: '#735c47',
  accentWarm: '#b68756',
  warning: '#9a5a12',
  danger: '#a33b32',
  dangerOnDark: '#ffd4cc',

  border: '#ded9d2',
  borderStrong: '#d6d0c9',
  divider: '#eeeae5',

  overlayModal: 'rgba(0, 0, 0, 0.48)',
  overlayPreview: 'rgba(0, 0, 0, 0.72)',
  overlayBadge: 'rgba(0, 0, 0, 0.65)',
  selectionSurface: 'rgba(255, 255, 255, 0.92)',
  surfaceOnDark: 'rgba(255, 255, 255, 0.14)',
  shadow: '#000000',
} as const;
