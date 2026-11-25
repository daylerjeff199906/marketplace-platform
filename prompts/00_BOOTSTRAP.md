# Prompt 00 — Bootstrap ejecutable

Lee `AGENTS.md`, `MASTER_PROMPT.md`, `docs/01_ARCHITECTURE.md`, `docs/04_DESIGN_SYSTEM.md`, `docs/11_MONOREPO.md`, `docs/12_DEPLOYMENT.md`.

**Ejecuta, no solo documentes.** Inicializa monorepo pnpm+Turborepo; crea `apps/storefront`, `apps/seller`, `apps/admin` con Next.js, `apps/api` NestJS, `apps/worker` con BullMQ, `packages/database`, `packages/ui`, `packages/contracts`, configuración lint/TS y Dockerfiles. Configura Prisma PostgreSQL, Redis, S3/MinIO DEV, variables y secretos, Swagger y rutas health.

Implementa `packages/ui` conforme a diseño Awesomic adaptado, con tema claro, navbar tienda, sidebar admin/seller y componentes básicos. Conecta los tres frontends a una API real `GET /health/ready` o `GET /api/v1/public/config`.

Entrega migración inicial, scripts reproducibles, README operativo, `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, tests básicos y comandos realmente probados. Si falla algún comando, depúralo. No uses datos falsos como estadísticas reales ni claims de producción.
