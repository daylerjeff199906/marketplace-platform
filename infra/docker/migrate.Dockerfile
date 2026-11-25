# syntax=docker/dockerfile:1.7
# Job de release: aplica SOLO migraciones versionadas (prisma migrate deploy). Nunca seeds, nunca `db push`.
# Se ejecuta una vez por despliegue, no por réplica de API (evita carreras).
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
# El cliente generado está en .gitignore: se genera aquí para el seed de desarrollo.
RUN pnpm --filter @marketplace/database db:generate
# El seed importa el paquete database, que usa @marketplace/contracts (dist ignorado por git): se compila y se copia abajo.
RUN pnpm --filter @marketplace/contracts build
# Incluye la CLI de Prisma (devDependency) para poder ejecutar migrate deploy.
RUN pnpm --filter @marketplace/database deploy --legacy /out/database

FROM node:${NODE_VERSION}-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /out/database/ ./
# pnpm deploy respeta .gitignore y omite el cliente generado; el seed de desarrollo lo necesita.
COPY --from=build --chown=app:app /repo/packages/database/src/generated ./src/generated
# El dist de contracts también queda fuera del deploy (.gitignore).
COPY --from=build --chown=app:app /repo/packages/contracts/dist ./node_modules/@marketplace/contracts/dist
USER app
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]
