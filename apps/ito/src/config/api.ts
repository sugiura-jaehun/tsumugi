const configuredApiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '');

/**
 * API の基点。実機テストでは .env.local に家庭内 LAN から到達できる hata の
 * アドレスを EXPO_PUBLIC_API_URL として指定する。
 */
export const apiUrl = configuredApiUrl ?? 'http://localhost:3000';

export function apiPath(path: string) {
  return `${apiUrl}${path.startsWith('/') ? path : `/${path}`}`;
}
