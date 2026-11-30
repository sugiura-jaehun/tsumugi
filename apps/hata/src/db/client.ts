import postgres from 'postgres';
import { config } from '../config.js';

/**
 * アプリケーション共有の PostgreSQL 接続プール。
 */
export const sql = postgres(config.DATABASE_URL, { max: 10 });
