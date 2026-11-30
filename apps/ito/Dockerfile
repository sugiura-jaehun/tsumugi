FROM node:24-alpine

ENV EXPO_NO_TELEMETRY=1
WORKDIR /app
RUN npm install --global pnpm@10.27.0 && addgroup -S appgroup && adduser -S appuser -G appgroup

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/ito/package.json apps/ito/package.json
COPY apps/hata/package.json apps/hata/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN pnpm install --frozen-lockfile
COPY --chown=appuser:appgroup . .

USER appuser
EXPOSE 8081 19000 19001 19002
CMD ["pnpm", "--filter", "@tsumugi/ito", "start:lan"]
