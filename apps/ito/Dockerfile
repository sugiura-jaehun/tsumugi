FROM node:24-alpine AS base

ENV EXPO_NO_TELEMETRY=1
WORKDIR /app
RUN npm install --global pnpm@10.27.0 && addgroup -S appgroup && adduser -S appuser -G appgroup

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/ito/package.json apps/ito/package.json
COPY apps/hata/package.json apps/hata/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN pnpm install --frozen-lockfile
COPY --chown=appuser:appgroup . .

# E2E テスト用の静的 Web ビルド配信ターゲット（Expo Web を事前ビルドし 8081 で配信する）
FROM base AS web-e2e
ARG EXPO_PUBLIC_API_URL=http://hata:3000
ENV EXPO_PUBLIC_API_URL=${EXPO_PUBLIC_API_URL}
RUN pnpm --filter @tsumugi/ito exec expo export --platform web
USER appuser
EXPOSE 8081
CMD ["node", "tests/e2e/serve-web.mjs"]

# ローカル開発用の既定ターゲット（docker-compose.yml から target 無指定で起動される）
FROM base AS development
USER appuser
EXPOSE 8081 19000 19001 19002
CMD ["pnpm", "--filter", "@tsumugi/ito", "start:lan"]
