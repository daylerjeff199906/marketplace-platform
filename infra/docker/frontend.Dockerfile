# syntax=docker/dockerfile:1.7
# Frontends Next.js (storefront | seller | admin) con output standalone.
#   docker build -f infra/docker/frontend.Dockerfile --build-arg APP=storefront -t marketplace/storefront .
ARG NODE_VERSION=22.23.1
ARG PNPM_VERSION=11.11.0

FROM node:${NODE_VERSION}-alpine AS base
ARG PNPM_VERSION
# Corepack fija la versión de pnpm declarada en package.json (evita desajustes de lockfile).
RUN corepack enable && corepack install --global pnpm@${PNPM_VERSION}
WORKDIR /repo

FROM base AS build
ARG APP
# Las variables NEXT_PUBLIC_* se incorporan en build (son públicas por definición; nunca secretos).
ARG NEXT_PUBLIC_SELLER_URL
ARG NEXT_PUBLIC_STOREFRONT_URL
# Los rewrites de next.config se resuelven en build y quedan fijos en routes-manifest: la URL interna
# de la API debe conocerse aquí (en Compose el servicio se llama "api").
ARG API_INTERNAL_URL=http://api:4410
ENV API_INTERNAL_URL=${API_INTERNAL_URL} \
    NEXT_PUBLIC_SELLER_URL=${NEXT_PUBLIC_SELLER_URL} \
    NEXT_PUBLIC_STOREFRONT_URL=${NEXT_PUBLIC_STOREFRONT_URL} \
    NEXT_TELEMETRY_DISABLED=1
COPY . .
# Caché del store de pnpm entre builds + menos concurrencia: reintentos baratos ante cortes de red.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm-store \
    pnpm install --frozen-lockfile --store-dir /pnpm-store --network-concurrency=8
RUN pnpm turbo run build --filter=@marketplace/${APP}...

FROM node:${NODE_VERSION}-alpine AS runtime
ARG APP
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    APP_DIR=apps/${APP}
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
# El trazado parte de la raíz del monorepo: server.js queda en apps/<app>/server.js
COPY --from=build --chown=app:app /repo/apps/${APP}/.next/standalone ./
COPY --from=build --chown=app:app /repo/apps/${APP}/.next/static ./apps/${APP}/.next/static
# Logos, iconos del manifiesto y demás archivos estáticos (`standalone` no los incluye).
COPY --from=build --chown=app:app /repo/apps/${APP}/public ./apps/${APP}/public
USER app
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "-c", "node ${APP_DIR}/server.js"]
