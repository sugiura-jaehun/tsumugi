import type { FastifyError, FastifyInstance } from 'fastify';
import { ZodError } from 'zod';

/**
 * HTTP ステータスコードと利用者向けメッセージを明示する業務エラー。
 * ルートやストレージ層から送出され、グローバルエラーハンドラで応答へ変換する。
 */
export class AppError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
  }
}

/**
 * アプリケーション共通のエラーハンドラを登録する。
 *
 * - ZodError は 400 Bad Request に変換し、入力不備が 500 にならないようにする。
 * - AppError は指定されたステータスコードとメッセージをそのまま返す。
 * - 想定外の 5xx エラーはサーバーログへ記録し、クライアントへ内部情報を露出しない。
 */
export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      const firstIssue = error.issues[0];
      return reply.code(400).send({
        message: firstIssue?.message || '入力内容が正しくありません。',
      });
    }

    if (error instanceof AppError) {
      return reply.code(error.statusCode).send({ message: error.message });
    }

    const fastifyError = error as FastifyError;
    if (typeof fastifyError.statusCode === 'number' && fastifyError.statusCode < 500) {
      return reply.code(fastifyError.statusCode).send({
        message: fastifyError.message || 'リクエストを処理できませんでした。',
      });
    }

    request.log.error({ err: error }, 'Unhandled request error');
    return reply.code(500).send({ message: 'サーバー内部でエラーが発生しました。' });
  });
}
