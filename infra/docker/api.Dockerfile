# syntax=docker/dockerfile:1.7
# API NestJS: deps -> build -> runtime (usuario no root, solo artefactos necesarios).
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
RUN pnpm turbo run build --filter=@marketplace/api...
# Árbol autocontenido con solo dependencias de producción del API y de los paquetes del workspace.
RUN pnpm --filter @marketplace/api deploy --prod --legacy /out/api

FROM node:${NODE_VERSION}-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /out/api/ ./
USER app
EXPOSE 4410
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||4410)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
