import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import type {
  AuthResponse,
  CursorPage,
  FamilyMember,
  InitiateUploadResponse,
  InviteResponse,
  UserProfile,
} from '@tsumugi/contracts';
import { apiPath } from '../config/api';
import type { MediaItem } from '../types/media';

export type { AuthResponse, FamilyMember, InviteResponse, UserProfile };

const TOKEN_STORAGE_KEY = 'tsumugi.access-token';

type ApiErrorBody = { message?: string };

export type UploadAsset = {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
  fileSize?: number | null;
  type?: string | null;
  pairedVideoAsset?: UploadAsset | null;
};

/**
 * アクセストークンを読み出す。
 *
 * 通常のネイティブビルドでは暗号化ストレージ（SecureStore）を優先し、
 * Expo Go でネイティブ実装とのバージョン差が出た場合や Web 環境では AsyncStorage へフォールバックする。
 */
export async function getToken(): Promise<string | null> {
  try {
    const token = await SecureStore.getItemAsync(TOKEN_STORAGE_KEY);
    if (token) return token;
  } catch {
    // SecureStore が利用できない実行環境では AsyncStorage にフォールバックする。
  }
  return AsyncStorage.getItem(TOKEN_STORAGE_KEY);
}

/** アクセストークンを安全に永続化する。 */
export async function saveToken(token: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, token);
    await AsyncStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    await AsyncStorage.setItem(TOKEN_STORAGE_KEY, token);
  }
}

/** 両ストレージからアクセストークンを削除する。 */
export async function clearToken(): Promise<void> {
  await Promise.allSettled([
    SecureStore.deleteItemAsync(TOKEN_STORAGE_KEY),
    AsyncStorage.removeItem(TOKEN_STORAGE_KEY),
  ]);
}

/**
 * hata API に対する共通 JSON HTTP クライアント。
 */
export async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const response = await fetch(apiPath(path), {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
    throw new Error(body.message ?? `通信に失敗しました (${response.status})`);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

/** 端末の URI からバイナリ Blob を読み出す。 */
async function readLocalBlob(uri: string): Promise<Blob> {
  const response = await fetch(uri);
  return response.blob();
}

/**
 * 選択された写真・動画・Live Photo を 3 段階フロー（開始 → PUT 送信 → 完了確定）でアップロードする。
 * ローカル URI の読み込みを 1 回に抑え、サイズ算出と本体送信で同じ Blob を再利用する。
 */
export async function uploadMedia(asset: UploadAsset, token: string): Promise<void> {
  const isVideo = asset.type === 'video';
  const contentType = asset.mimeType ?? (isVideo ? 'video/mp4' : 'image/jpeg');
  const fileName = asset.fileName ?? `upload-${Date.now()}.${isVideo ? 'mp4' : 'jpg'}`;
  const primaryBlob = await readLocalBlob(asset.uri);
  const fileSize = asset.fileSize ?? primaryBlob.size;

  const pairedVideo = asset.pairedVideoAsset ?? undefined;
  const pairedVideoContentType = pairedVideo?.mimeType ?? 'video/quicktime';
  const pairedVideoFileName = pairedVideo?.fileName ?? `live-${Date.now()}.mov`;
  const pairedVideoBlob = pairedVideo ? await readLocalBlob(pairedVideo.uri) : undefined;
  const pairedVideoFileSize = pairedVideo
    ? (pairedVideo.fileSize ?? pairedVideoBlob?.size)
    : undefined;

  const initiated = await request<InitiateUploadResponse>(
    '/v1/uploads',
    {
      method: 'POST',
      body: JSON.stringify({
        fileName,
        contentType,
        byteSize: fileSize,
        ...(pairedVideo && pairedVideoFileSize !== undefined
          ? {
              pairedVideo: {
                fileName: pairedVideoFileName,
                contentType: pairedVideoContentType,
                byteSize: pairedVideoFileSize,
              },
            }
          : {}),
      }),
    },
    token,
  );

  const primaryUpload = await fetch(initiated.uploadUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': contentType,
    },
    body: primaryBlob,
  });
  if (!primaryUpload.ok) {
    throw new Error('ファイルの送信に失敗しました。');
  }

  if (pairedVideoBlob && initiated.pairedVideoUploadUrl) {
    const pairedUpload = await fetch(initiated.pairedVideoUploadUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': pairedVideoContentType,
      },
      body: pairedVideoBlob,
    });
    if (!pairedUpload.ok) {
      throw new Error('Live Photoの動画送信に失敗しました。');
    }
  }

  await request<void>(`/v1/uploads/${initiated.mediaId}/complete`, { method: 'POST' }, token);
}

export function fetchMedia(token: string, cursor?: string): Promise<CursorPage<MediaItem>> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return request<CursorPage<MediaItem>>(`/v1/media${query}`, {}, token);
}

export function fetchMediaItem(token: string, mediaId: string): Promise<MediaItem> {
  return request<MediaItem>(`/v1/media/${encodeURIComponent(mediaId)}`, {}, token);
}

export function deleteMedia(token: string, mediaId: string): Promise<void> {
  return request<void>(`/v1/media/${encodeURIComponent(mediaId)}`, { method: 'DELETE' }, token);
}

export function fetchMe(token: string): Promise<UserProfile> {
  return request<UserProfile>('/v1/me', {}, token);
}

export function fetchFamilyMembers(token: string): Promise<{ members: FamilyMember[] }> {
  return request<{ members: FamilyMember[] }>('/v1/family/members', {}, token);
}

export function updateFamilyMember(
  token: string,
  memberId: string,
  values: { email?: string; password?: string },
): Promise<void> {
  return request<void>(
    `/v1/family/members/${encodeURIComponent(memberId)}`,
    { method: 'PATCH', body: JSON.stringify(values) },
    token,
  );
}

export function createInvite(token: string): Promise<InviteResponse> {
  return request<InviteResponse>(
    '/v1/invites',
    { method: 'POST', body: JSON.stringify({}) },
    token,
  );
}
