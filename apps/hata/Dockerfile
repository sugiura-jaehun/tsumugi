FROM node:24-alpine AS base
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/hata/package.json apps/hata/package.json
COPY apps/ito/package.json apps/ito/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN pnpm install --frozen-lockfile
COPY . .

FROM base AS development
EXPOSE 3000
CMD ["sh", "-c", "pnpm --filter @tsumugi/hata db:migrate && pnpm --filter @tsumugi/hata dev"]

FROM base AS build
RUN pnpm --filter @tsumugi/hata build
RUN pnpm --filter @tsumugi/hata deploy --legacy --prod /runtime

FROM node:24-alpine AS production
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /runtime/package.json ./package.json
COPY --from=build /runtime/node_modules ./node_modules
COPY --from=build /app/apps/hata/dist ./dist
EXPOSE 3000
CMD ["sh", "-c", "node dist/db/migrate.js && exec node dist/server.js"]

FROM production AS test-runner
COPY tests ./tests
