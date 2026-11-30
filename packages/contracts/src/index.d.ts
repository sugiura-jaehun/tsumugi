/**
 * Tsumugi モノレポ全体で共有する API 契約型。
 *
 * 型宣言専用ファイル (.d.ts) として提供することで、バックエンドのビルド出力構造
 * (dist/server.js) やランタイム依存に影響を与えずに、hata / ito 間で型を共有する。
 */

/** アプリケーション上で扱うメディア種別。 */
export type MediaKind = 'image' | 'video' | 'livePhoto';

/** ストレージ保存から変換完了までのメディア処理状態。 */
export type MediaStatus = 'uploading' | 'processing' | 'ready' | 'failed';

/** 家族グループ内でのユーザー権限。 */
export type UserRole = 'owner' | 'member';

/** 認証済みユーザーの基本プロフィール。 */
export type UserProfile = {
  id: string;
  familyId: string;
  role: UserRole;
  displayName?: string;
};

/** ログイン・新規登録 API のレスポンス。 */
export type AuthResponse = {
  accessToken: string;
  user: UserProfile;
};

/** 管理者向け家族メンバー一覧の 1 件分。 */
export type FamilyMember = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  joinedAt: string;
};

/** 招待コード発行 API のレスポンス。 */
export type InviteResponse = {
  code: string;
  expiresInHours: number;
};

/** アップロード開始 API のレスポンス。 */
export type InitiateUploadResponse = {
  mediaId: string;
  uploadUrl: string;
  pairedVideoUploadUrl?: string;
};

/** メディア詳細・一覧 API が返すメディア表現。 */
export type MediaDto = {
  id: string;
  kind: MediaKind;
  caption: string | null;
  createdAt: string;
  author: {
    id: string;
    name: string;
  };
  status: MediaStatus;
  playbackUrl?: string;
  pairedVideoUrl?: string;
  thumbnailUri?: string;
};

/** カーソルベースページネーションの共通レスポンス形式。 */
export type CursorPage<T> = {
  items: T[];
  nextCursor: string | null;
};
