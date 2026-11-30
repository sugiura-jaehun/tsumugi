import { z } from 'zod';

const DEFAULT_DEV_JWT_SECRET = 'development-only-change-this-secret';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    HOST: z.string().default('0.0.0.0'),
    DATABASE_URL: z.string().default('postgres://tsumugi:change-me@postgres:5432/tsumugi'),
    REDIS_URL: z.string().default('redis://redis:6379'),
    JWT_SECRET: z.string().min(24).default(DEFAULT_DEV_JWT_SECRET),
    // 旧環境変数 STORAGE_ROOT からの移行期間中も動作するようフォールバックを許容する。
    ORIGINAL_STORAGE_ROOT: z.string().default(process.env.STORAGE_ROOT ?? '/storage'),
    DERIVED_STORAGE_ROOT: z.string().default('/derived'),
    API_PUBLIC_ENDPOINT: z.url().default('http://localhost:3000'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && env.JWT_SECRET === DEFAULT_DEV_JWT_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message: '本番環境ではデフォルトの JWT_SECRET を使用できません。十分に長いランダム文字列を設定してください。',
      });
    }
  });

/**
 * 起動時に検証済みの環境変数設定。
 * 不正な設定値や本番環境でのデフォルトシークレット使用は起動直後に失敗させる。
 */
export const config = envSchema.parse(process.env);
