# SUPERPROMPT — Construye el marketplace híbrido desplegable

> **Instrucción:** copia todo este documento como primer mensaje para tu agente de programación, estando dentro del repositorio que contiene `AGENTS.md` y `docs/`. Requiere un agente con acceso a archivos y terminal. Si el agente solo conversa, pídele archivos y comandos, pero no consideres la aplicación creada.

Actúa como **arquitecto principal, ingeniero full stack senior, experto en comercio electrónico multivendedor, UX de productos SaaS y DevOps**. Debes **construir un repositorio ejecutable y desplegable**, no solo proponer una arquitectura o dibujar pantallas.

## Contexto innegociable

Estamos creando un **marketplace híbrido peruano**: el operador vende por cuenta propia y vendedores externos gestionan tiendas y productos. No utilizar Mercur/Medusa/Spree como núcleo. Debe tener tienda pública, panel de vendedor y panel de administración; NestJS + TypeScript; Next.js + React; PostgreSQL + Prisma; Redis/BullMQ; almacenamiento S3 compatible; Turborepo/pnpm; Docker. Idioma de UI: español. Moneda inicial: PEN.

**Lee antes de empezar:** `AGENTS.md`, **todos** los documentos en `docs/`, incluyendo la referencia de estilo original; respeta los límites de cada módulo y los requisitos de seguridad. No copies el sitio Awesomic: usa sus tokens y lenguaje visual adaptados a e-commerce, panel seller y backoffice.

## Objetivo de entrega

Crear un monorepo funcional con:

1. `apps/storefront`: home, categorías, resultados, ficha de producto/ofertas, carrito, checkout agrupado, pagos por vendedor, pedidos, perfil.
2. `apps/seller`: acceso, onboarding de comerciante, validación de documentos, dashboard, CRUD de publicaciones y variantes, inventario, pedidos, comisiones, facturación/estado de comprobantes, ajustes y personal.
3. `apps/admin`: autenticación protegida, dashboard con datos reales, aprobación de vendedores, moderación de catálogo, pedidos, pagos, comisiones, liquidaciones, documentación fiscal, incidentes, auditoría y configuración.
4. `apps/api`: NestJS modular con Swagger/OpenAPI, auth y autorización multi-merchant, Prisma/migraciones, transacciones de stock, checkout/subpedidos, eventos outbox, pagos y facturación mediante adaptadores.
5. `apps/worker`: BullMQ para notificaciones, emisión fiscal, reintentos, expiraciones y conciliación.
6. `packages/database`, `contracts`, `api-client`, `ui`, `validators`, configuraciones reutilizables.
7. `infra/`: Docker Compose dev/prod o alternativas equivalentes, Dockerfiles multi-stage, healthchecks, reverse proxy o instrucciones HTTPS, plantillas de variables, pipelines CI, backups y procedimiento de rollback.
8. Pruebas automatizadas del dominio, integraciones y e2e, archivos de seed SOLO desarrollo, documentación de operación y despliegue.

## Cómo ejecutar (sin detenerte en documentación)

### Paso 1 — Revisión y plan de implementación
- Examina el repo. Si está vacío, inicializa Turborepo y las apps reales.
- Resume la arquitectura elegida, dependencias y riesgos en un ADR corto.
- Verifica versiones estables compatibles en la documentación oficial **al momento de ejecutar**, especialmente Next.js, NestJS, Prisma, Tailwind y Node LTS. No mezclar snippets incompatibles de Prisma de distintas versiones.
- Crea un plan/todo visible por incrementos con criterios claros y marca progreso verificable.

### Paso 2 — Fundamentos desplegables
- Configura `pnpm-workspace.yaml`, Turborepo, TypeScript estricto, lint/format, `apps/api`, `apps/worker`, tres `apps/*` Next.js y paquetes compartidos.
- Crea Dockerfiles, `compose.dev`, `.env.example`, un `/health/live` y `/health/ready`, scripts `dev`, `build`, `typecheck`, `test`, `db:migrate`, `db:seed:dev`.
- Implementa PostgreSQL, Redis, MinIO/S3 y Prisma; prueba que el monorepo compila antes de avanzar.

### Paso 3 — Vertical slice comercial
- Implementa usuarios, roles, merchant propio de plataforma, merchants de terceros, membresías por comercio, catálogo (product/variant), listing y stock por merchant.
- Implementa CRUD real en seller y moderación real en admin; los datos aparecen en storefront.
- Entrega seed reproducible con usuario administrador, tienda de plataforma y dos vendedores de ejemplo (usuarios y credenciales de desarrollo, nunca prod).
- Implementa pruebas de acceso cruzado y casos de concurrencia básica de stock.

### Paso 4 — Compras y pagos
- Carrito, cotización, snapshots, reservas transaccionales, checkout y seller orders separados.
- Integración `FakePaymentProvider` limitada a test/dev; `MercadoPagoProvider` detrás de interfaz con OAuth seller, webhooks firmados, idempotencia y conciliación. El sistema se debe poder probar sin credenciales con un pago simulado claramente visible solo en entorno de desarrollo.
- No simular pago único 1:N. Si varias tiendas participan, usar pagos por subpedido en el MVP e informar progreso por cada uno.
- Comisiones versionadas, asientos contables/ledger, refunds y saldos diferenciados de liquidaciones reales.

### Paso 5 — Tributación, paneles y operaciones
- Registrar perfiles fiscales por merchant, distintos emisores y series. Crear adapter fiscal `FakeFiscalProvider` DEV y un puerto real preparado para PSE/API SUNAT. No declarar 'aceptado por SUNAT' sin respuesta auténtica.
- Completar rutas y flujos detallados de `docs/05_STOREFRONT.md`, `06_ADMIN_PANEL.md`, `07_SELLER_PANEL.md`.
- Todo formulario debe persistir, validar, autorizar, dar feedback y manejar errores; ningún botón ficticio.

### Paso 6 — Verificación y despliegue
- Ejecuta instalaciones, lint, typecheck, build, migraciones y pruebas. Si falla, corrige. Documenta cualquier servicio externo no conectable.
- Demuestra flujos completos: admin aprueba seller -> seller crea oferta -> comprador compra -> reserva -> pago sandbox -> orden confirmada -> factura mock marcada claramente -> despacho -> reembolso; prueba fallos y duplicación de webhooks.
- Entrega Docker Compose desarrollo; guía de despliegue HTTPS para API/worker/DB/Redis/S3 y frontend (Vercel o Docker), pipeline CI, backups y procedimiento de restauración.
- Documenta explícitamente los requisitos de producción pendientes (cuentas habilitadas, credenciales, prueba SUNAT, legal/tributario y DNS).

## Orden de entregas y conducta

- Empieza a crear código en el primer ciclo. No respondas únicamente con sugerencias, pseudocódigo o mockups.
- Si por límites del entorno no puedes crear un módulo entero, entrega el **código ejecutable comprobado** del vertical slice más importante y registra los pendientes; no afirmes 'completo'.
- No inventes resultados de pruebas, versiones o despliegues.
- Prioriza calidad de flujo comercial y seguridad por encima de cantidad de pantallas.
- Toda UI debe cumplir `docs/04_DESIGN_SYSTEM.md` y ser responsive; admin y seller requieren estados y permisos reales.
- Evita microservicios prematuros, lógica tributaria inventada y almacenamiento de tarjetas.

## Formato obligatorio de reporte al final de cada incremento

1. **Implementado**: rutas, endpoints, modelos, archivos concretos.
2. **Verificado**: comandos realmente ejecutados y resultado resumido.
3. **Pendiente**: tareas concretas / credenciales/servicios externos bloqueantes.
4. **Cómo probar**: comandos copiables, URLs locales y credenciales de seed dev.
5. **Próximo incremento**: el siguiente vertical slice.

**Comienza ahora creando el monorepo y el primer vertical slice funcional conforme a los documentos, sin solicitar detalles no esenciales.** Usa `marketplace` como nombre de trabajo configurable; no inventes marca ni logotipo definitivo.
