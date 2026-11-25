# Prompt 01 — Identidad, merchants y admin de aprobación

Leer `AGENTS.md`, `docs/00_PRODUCT_BRIEF.md`, `02_BUSINESS_LOGIC.md`, `03_DATABASE.md`, `06_ADMIN_PANEL.md`, `07_SELLER_PANEL.md`, `13_QUALITY_SECURITY.md`.

Crear migraciones para User, Session, Merchant, MerchantMember, TaxProfile y AuditLog. Desarrollar auth segura, hash adaptativo, sesión/cookies, guards de NestJS, permisos scoped por merchant; API de registro/login/logout/me, alta seller y revisión/admin.

Crear en `apps/seller`: `/onboarding`, `/onboarding/status`, `/dashboard` inicial con datos reales. Crear en `apps/admin`: `/merchants`, `/merchants/applications`, detalle y acciones aprobar/observar/rechazar/suspender con motivo y auditoría. Crear merchant PLATFORM por seed solo DEV y admin inicial seguro.

Pruebas: seller no aprobado no publica, staff A no puede ver merchant B, admin no autorizado no aprueba, retry no duplica merchant, validación RUC formato sin fingir estado tributario externo.

Completar experiencia loading/empty/error/success, responsive, y mostrar comandos de pruebas ejecutadas.
