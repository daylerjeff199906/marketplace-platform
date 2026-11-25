# syntax=docker/dockerfile:1.7
# Worker BullMQ: mismo repositorio/versión que la API, proceso distinto y sin puertos públicos.
ARG NODE_VERSION=22.23.1
ARG PNPM_VERSION=11.11.0

FROM node:${NODE_VERSION}-alpine AS base
ARG PNPM_VERSION
# Corepack fija la versión de pnpm declarada en package.json (evita desajustes de lockfile).
RUN corepack enable && corepack install --global pnpm@${PNPM_VERSION}
WORKDIR /repo

FROM base AS build
COPY . .
# Caché del store de pnpm entre builds + menos concurrencia: reintentos baratos ante cortes de red.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm-store \
    pnpm install --frozen-lockfile --store-dir /pnpm-store --network-concurrency=8
RUN pnpm turbo run build --filter=@marketplace/worker...
RUN pnpm --filter @marketplace/worker deploy --prod --legacy /out/worker

FROM node:${NODE_VERSION}-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /out/worker/ ./
USER app
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.WORKER_HEALTH_PORT||4411)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
