# Prompt 06 — Hardening y despliegue controlado

Lee `AGENTS.md`, `docs/12_DEPLOYMENT.md`, `docs/13_QUALITY_SECURITY.md`, `docs/14_MVP_ROADMAP.md`.

Audita el repositorio. Completa Dockerfiles multi-stage api/worker/Next, `compose.prod.yml` seguro o guías Vercel+VPS, CI GitHub Actions install/lint/typecheck/test/build/scan, health/readiness, migraciones por job, scripts de backup/restore probados, observabilidad, rate-limits y alertas. No publicar DB/Redis/MinIO directamente.

Ejecuta y registra: `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, migraciones en Postgres limpio, smoke tests locales. Añade pruebas de permisos entre sellers, concurrencia stock, webhooks duplicados y pago parcial; usa proveedores sandbox.

Prepara `DEPLOYMENT_RUNBOOK.md` final con DNS, TLS, variables, comandos, deploy/redeploy, migration, rollback, backup y recuperación. Genera `GO_LIVE_CHECKLIST.md` distinguiendo **infra listo** vs **pasarelas/SUNAT legalmente habilitadas**. Nunca declarar producción operativa sin credenciales y pruebas reales.
