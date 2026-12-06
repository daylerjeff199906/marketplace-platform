# Prompt 05 — Completar panel Admin con UX excepcional

Lee `AGENTS.md`, `docs/04_DESIGN_SYSTEM.md`, `docs/06_ADMIN_PANEL.md` y el resto de docs de negocio/seguridad.

**Enfócate en `apps/admin`**, reutiliza `packages/ui` y conecta datos reales desde NestJS.

Implementar sidebar agrupada, breadcrumbs, roles/permiso de cada ruta, búsqueda, filtros persistentes, paginación y tabla responsive. Completar: dashboard de operaciones, merchants+applications y detail, catálogo+moderación, orders+checkouts y detail, shipments, returns, payments+reconciliation, commissions+rule editor, settlements, invoices+issuers+providers, support cases, audit, settings/platform/shipping/staff/integrations.

Para CADA ruta: loading, empty, error, forbidden, data, acciones reales con confirmación y auditoría si mutan; cambiar status de pago solo por confirmación de proveedor; no alterar ledger. Las cifras del dashboard deben computarse con consulta real y periodo; NO crear métricas ficticias.

Visual: sobrio zinc `#fafaf9/#fff/#18181b`, borde `#e4e4e7`, lima `#84cc16` solo en acción primaria y estados activos, no sombras. Desktop y 375px móvil. Documentar permisos por menú y probar con SUPER_ADMIN, FINANCE_ADMIN, OPERATIONS_ADMIN, SUPPORT_AGENT y READ_ONLY.

Priorizar funcionamiento de los vertical slices ya existentes y probar build/lint/typecheck/e2e en rutas críticas.
