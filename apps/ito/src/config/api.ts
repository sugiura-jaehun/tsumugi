/**
 * 環境変数の公開 API URL を正規化する。
 * 空文字・空白のみの場合はローカル開発用の既定値へフォールバックし、末尾スラッシュを除去する。
 */
export function resolveApiBaseUrl(rawUrl: string | undefined): string {
  const trimmed = rawUrl?.trim().replace(/\/+$/, '');
  return trimmed || 'http://localhost:3000';
}

/**
 * API の基点。実機テストでは .env.local に家庭内 LAN から到達できる hata の
 * アドレスを EXPO_PUBLIC_API_URL として指定する。
 */
export const apiUrl = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL);

export function buildApiPath(path: string, baseUrl: string = apiUrl): string {
  return `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
}

export function apiPath(path: string): string {
  return buildApiPath(path, apiUrl);
}
