# Marketplace híbrido (Perú) — monorepo

Operador que vende producto propio + vendedores externos con sus propias tiendas. Sin Mercur/Medusa/Spree: dominio propio sobre **NestJS 12 + Next.js 16 + PostgreSQL (Prisma 7) + Redis/BullMQ**.

> **Estado: Fases 0 (base técnica), 1 (identidad y comercios), 2 (catálogo e inventario), 3 (carrito, checkout y pedidos) 4 (pagos, comisiones, ledger y reembolsos) y 5 (facturación, despachos y devoluciones) implementadas y verificadas.** Los pagos funcionan de punta a punta con el **proveedor simulado** (solo desarrollo, no mueve dinero); el adaptador de **Mercado Pago no se verificó contra el sandbox real**. La facturación funciona con un **proveedor fiscal simulado** (documentos marcados «SIMULADO», sin validez tributaria): el PSE real **no está implementado**. Las liquidaciones **aún no existen**. Lo que no existe se declara en pantalla como pendiente; no hay datos simulados disfrazados de reales. Detalle y pendientes: [`docs/15_ESTADO_IMPLEMENTACION.md`](docs/15_ESTADO_IMPLEMENTACION.md).

Reglas del repositorio: [`AGENTS.md`](AGENTS.md) · Especificaciones: [`docs/`](docs) · Decisiones: [`docs/decisions/`](docs/decisions) · Prompts por fases: [`prompts/`](prompts).

## Qué hay

| Pieza | Ruta | Puerto dev | Contenido de esta entrega |
|---|---|---|---|
| Tienda | `apps/storefront` | 3410 | Inicio con novedades y categorías reales, **buscador con filtros**, categorías, **detalle de producto con ofertas por vendedor**, perfil de tienda con sus ofertas, registro/ingreso/recuperación, **carrito, checkout por vendedor, pedidos y direcciones**, cuenta |
| Vendedor | `apps/seller` | 3411 | Registro, onboarding de 4 pasos, estado de solicitud, dashboard con métricas reales, equipo, **publicaciones (asistente de 5 pasos), edición de ficha y oferta, imágenes, inventario por almacén, almacenes, pedidos con despacho manual y tarifas de envío** |
| Admin | `apps/admin` | 3412 | Dashboard real, comercios, solicitudes, auditoría, **fichas de producto, moderación de ofertas, categorías y marcas, pedidos y checkouts (solo lectura)** |
| API | `apps/api` | 4410 | REST `/api/v1`, Swagger en `/docs`, `/health/live`, `/health/ready` (PostgreSQL, Redis y S3) |
| Worker | `apps/worker` | 4411 (interno) | BullMQ + outbox transaccional → correos (SMTP), incl. resultado de moderación de fichas y ofertas |
| Paquetes | `packages/*` | — | `contracts`, `validators`, `core`, `database` (Prisma), `ui`, `api-client`, `tsconfig` |
| Infra | `infra/` | — | `compose.dev.yml`, `compose.local.yml`, `compose.prod.yml`, `compose.dokploy.yml`, Dockerfiles, Caddy, backup/restore |

Los puertos 3000/4000/5432/6379/9000 del kit original suelen estar ocupados en máquinas de desarrollo; esta versión usa **3410–3412, 4410, 5442, 6390, 9100/9101, 1125/8125** (configurables en `.env`).

## Puesta en marcha (desarrollo)

Requisitos: Node ≥ 22.12, pnpm 11, Docker.

```bash
pnpm install
cp .env.example .env
```

Completa en `.env` los secretos vacíos (no se versionan):

```bash
node -e "console.log('TOKEN_ENCRYPTION_KEY='+require('crypto').randomBytes(32).toString('base64'))"
node -e "console.log('SESSION_SECRET='+require('crypto').randomBytes(48).toString('base64url'))"
# DEV_SEED_PASSWORD: una contraseña de desarrollo de ≥10 caracteres (tú la eliges; no hay valor fijo en el repo)
```

```bash
pnpm infra:up              # PostgreSQL, Redis, MinIO y Mailpit (solo 127.0.0.1)
pnpm db:migrate:deploy     # aplica las migraciones versionadas  (o db:migrate:dev para crear nuevas)
pnpm db:seed:dev           # SOLO desarrollo: admin, tienda de plataforma y 2 vendedores ficticios
pnpm dev                   # API + worker + 3 apps (turbo)
```

> Si `pnpm dev` en paralelo falla al compilar los tres Next a la vez en Windows (`0xc0000142`), arranca cada app por separado: `pnpm --filter @marketplace/admin dev`, etc.

- Tienda <http://127.0.0.1:3410> · Vendedor <http://127.0.0.1:3411> · Admin <http://127.0.0.1:3412>
- API <http://127.0.0.1:4410/docs> · Salud <http://127.0.0.1:4410/health/ready>
- **Correos de desarrollo (Mailpit)**: <http://127.0.0.1:8125> — aquí llegan verificación de correo, recuperación de contraseña y avisos de aprobación.

### Usuarios del seed DEV (contraseña = tu `DEV_SEED_PASSWORD`)

| Usuario | Rol |
|---|---|
| `admin@example.test` | SUPER_ADMIN (app admin) |
| `operaciones@example.test` | OPERATIONS_ADMIN (puede aprobar/suspender) |
| `lectura@example.test` | READ_ONLY (ve, no actúa; RUC enmascarado) |
| `vendedor1@example.test` | Propietario de *Andina Tech (DEV)* — aprobado |
| `vendedor2@example.test` | Propietario de *Moda Pacífico (DEV)* — **en revisión** (aparece en la cola de admin) |
| `comprador@example.test` | Comprador (tienda) |

Flujo para probar: registra un vendedor nuevo en `:3411/registro` → confirma el correo desde Mailpit → completa el onboarding → entra a `:3412` como `operaciones@example.test` → *Solicitudes* → aprobar → el vendedor ve su panel y recibe un correo.

## Scripts

```bash
pnpm lint                 # oxlint
pnpm format:check         # prettier
pnpm typecheck
pnpm test                 # unitarias
pnpm test:integration     # PostgreSQL + Redis + SMTP reales (crea la base marketplace_test)
pnpm build
pnpm db:migrate:dev | db:migrate:deploy | db:seed:dev
pnpm infra:up | infra:down
```

## Solución de problemas

- **`pnpm` se cuelga o falla con `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`** (visto en Windows): pnpm intenta resolver/instalar la versión fijada en `packageManager` y no logra completar la operación. Ejecuta con `pnpm_config_manage_package_manager_versions=false` (los scripts raíz ya lo hacen vía `cross-env`). Si un `pnpm` interrumpido dejó `node_modules` incompleto: `pnpm install`.
- **Next dev: la página no hidrata / `/_next/hmr` bloqueado**: acceder por `http://127.0.0.1:<puerto>` (ya permitido con `allowedDevOrigins`).
- **Prisma lento sin red**: exporta `CHECKPOINT_DISABLE=1`.
- **Puertos ocupados**: cambia los `*_HOST_PORT`, `API_PORT` y los `-p` de los `dev` de cada app.
- **`docker build` falla en `pnpm install` con `error (23)` / timeout** (red de Docker Desktop intermitente): reintenta; el store de pnpm está en una caché BuildKit (`--mount=type=cache`), así que cada reintento continúa con lo ya descargado.

## Catálogo e inventario (Fase 2)

Flujo extremo a extremo, con datos reales en PostgreSQL y las imágenes en MinIO (S3):

1. **Vendedor** (aprobado) crea una **ficha** (nombre, categoría, marca, descripción), sus **variantes** y **imágenes**, define **precio y SKU** de su **oferta** y carga **stock** por almacén → envía a moderación. Puede reutilizar una ficha ya aprobada de otro comercio y ofertar solo con su precio, SKU y stock.
2. **Admin** modera la ficha (`/catalog/products`) y la oferta (`/catalog/listings/moderation`); el vendedor recibe un correo con el resultado.
3. **Tienda**: la oferta es visible **solo si** está activa, su ficha y comercio están aprobados, hay imagen y hay stock disponible (`/buscar`, `/categoria/[slug]`, `/producto/[slug]`, `/tiendas/[slug]`).

Reglas clave (ADR-0005): una ficha pertenece a un comercio y nadie más la edita; editar contenido de una ficha aprobada la devuelve a moderación; el stock nunca es negativo ni se reserva más de lo físico (CHECK en BD); el libro de movimientos es inmutable; las reservas son atómicas (la última unidad solo la gana una compra). Las reservas existen como servicio de dominio y se conectan al checkout en la Fase 3.

`pnpm db:seed:dev` (o `pnpm stack:seed` con Docker) crea un catálogo **ficticio** de demostración: 6 categorías, 3 marcas, 4 fichas con ofertas y stock (incluida una ficha y una oferta pendientes de moderación) con imágenes placeholder subidas a MinIO.

## Carrito, checkout y pedidos (Fase 3)

1. **Comprador** (con correo verificado) agrega ofertas al carrito (`/producto/[slug]`), elige o crea una dirección de entrega en Perú (ubigeo) y ve el **desglose por vendedor**: subtotal, envío, IGV contenido y total.
2. Al confirmar, la API **recalcula todo en el servidor**, **reserva el stock de forma atómica** (30 min) y crea **un pedido por vendedor**. Si el total cambió desde la cotización, avisa y no reserva nada.
3. Cada pedido se paga por separado (ver «Pagos» abajo). Sin pago, el stock se libera al cancelar o al vencer el plazo (el worker barre cada 30 s); con un pago parcial solo se cierra lo no pagado.
4. **Vendedor**: `/orders` y `/orders/[id]` (preparar → despachar con transportista y seguimiento → entregado, solo con el pedido pagado) y `/settings/shipping` para sus tarifas por departamento (sin tarifa no despacha a ese destino). **Admin**: `/orders` y `/checkouts`, solo lectura.

Reglas clave (ADR-0006): ninguna ruta marca un pedido como pagado; el vendedor solo ve la dirección completa cuando el pedido está pagado; los pedidos guardan un snapshot de producto, precio y dirección. `pnpm stack:seed` crea tarifas de envío y una dirección para `comprador@example.test`.

## Pagos, comisiones y ledger (Fase 4)

1. **Cuenta de cobro**: cada comercio (también la tienda del operador) necesita una conexión vigente con el proveedor para recibir pagos; sin ella no se le puede comprar. El vendedor la gestiona en `/settings/payments` (solo el propietario).
2. **Pagar** (`/checkout/[id]/pagos`): un botón por pedido. Con `PAYMENT_PROVIDER=fake` (solo desarrollo) lleva a la **pasarela de prueba** `/pagar/[intentId]` («MODO PRUEBA»: aprobar, rechazar o dejar pendiente; no se mueve dinero). Con un proveedor real, redirige a su sitio de pago.
3. **Confirmación**: el pedido pasa a «Pagado» solo cuando llega un **webhook con firma válida**, la API **consulta el pago al proveedor** y coinciden cuenta, importe y moneda; todo en una transacción con la reserva de stock, la comisión y el asiento contable. Duplicados y entregas simultáneas se procesan una sola vez; lo que no cuadra va a **conciliación** (`/payments/reconciliation` en el admin).
4. **Comisiones versionadas** (`/commissions` en el admin): reglas por comercio/categoría con vigencia y prioridad; la comisión se **congela** por pedido y un cambio de tasa no altera lo ya calculado. Las ventas del propio operador no pagan comisión.
5. **Reembolsos** (admin, rol finanzas, `Idempotency-Key`): total o parcial, con reversión proporcional de la comisión y asiento contrario en el **libro contable** (`/ledger`, solo lectura, append-only y con trigger que rechaza asientos descuadrados).

⚠ **Mercado Pago**: el adaptador existe pero **no se verificó contra el sandbox real** (no hay credenciales). Variables: `PAYMENT_PROVIDER=mercadopago`, `MP_CLIENT_ID`, `MP_CLIENT_SECRET`, `MP_WEBHOOK_SECRET` (ver `.env.example`). La plataforma **no custodia fondos**: el «importe esperado para el comercio» no es saldo retirable. Ver [ADR-0007](docs/decisions/0007-pagos-comisiones-y-ledger.md). `pnpm stack:seed` conecta cuentas de cobro **simuladas** y crea una comisión global ficticia del 10 %.

## Facturación, despachos y devoluciones (Fase 5)

1. **Comprobantes**: al confirmarse un pago se crea la solicitud fiscal del pedido; el **worker** la emite fuera de la petición, con numeración atómica y el **RUC del comercio dueño del pedido** (nunca el de otro). Sin emisor verificado queda en espera. Un rechazo fiscal **no deshace el pago**. El comprador descarga sus comprobantes desde el detalle del pedido; el vendedor, en `/billing`; el admin gestiona la cola en `/billing/invoices` y verifica RUC en `/billing/issuers`.
2. **Comprador**: en el checkout puede pedir factura (RUC) o boleta con DNI; los pedidos de más de S/ 700 exigen documento. En su pedido ve el seguimiento del envío y puede **solicitar una devolución** (pedido entregado, dentro de 7 días).
3. **Vendedor**: registra novedades de seguimiento, aprueba o rechaza devoluciones y, al recibir el producto, marca cuáles vuelven a stock. **Admin**: `/shipments` (con retraso), `/returns` y el reembolso por devolución (genera la **nota de crédito**).

⚠ `FISCAL_PROVIDER=fake` (solo desarrollo) emite documentos **SIMULADOS**; el puerto `pse` existe pero **no está implementado**. Ver [ADR-0008](docs/decisions/0008-facturacion-despachos-y-devoluciones.md). `pnpm stack:seed` verifica emisores de demo con RUC ficticios.

## Vendedor: tienda, equipo y seguridad (Ola 1, primer tramo)

El vendedor gestiona su presencia y su cuenta: **Mi tienda** (logo, descripción, horario y políticas visibles al comprador), **Equipo** (el propietario invita por correo, cambia roles y quita miembros con efecto inmediato), **Seguridad** (cambio de contraseña y sesiones activas) y un **dashboard** con ventas, comisión y pendientes reales. También **documentos del vendedor** con revisión del admin, **notificaciones** dentro del panel, umbral de stock configurable, duplicar fichas, filtro de pedidos por fechas y guía de despacho imprimible. Falta MFA (Ola 3); el resto del plan está en [`docs/16_PLAN_PENDIENTE.md`](docs/16_PLAN_PENDIENTE.md).

## Seguridad en breve

Sesiones opacas server-side por audiencia (cookies `mp_sf`/`mp_seller`/`mp_admin`, `HttpOnly`, `SameSite=Lax`), guard global fail-closed, contexto de comercio derivado de la membresía (nunca del cliente), comprobación de `Origin` anti-CSRF, rate limit en Redis, bloqueo por intentos, argon2id, auditoría y historial **append-only por triggers de BD**, outbox transaccional, secretos solo por entorno. `PAYMENT_PROVIDER=fake`/`FISCAL_PROVIDER=fake` impiden arrancar en producción. Ver [ADR-0002](docs/decisions/0002-sesiones-audiencias-y-csrf.md).

## Todo en contenedores (ver la app completa sin pnpm dev)

`infra/compose.local.yml` levanta Postgres, Redis, Mailpit, API, worker y las tres apps a partir de las **imágenes de producción** (sin Caddy/HTTPS; `NODE_ENV=development`, proveedores fake, cookies sin `Secure`). Es independiente de `compose.dev.yml` (proyecto, volúmenes y red propios).

```bash
pnpm stack:up        # construye las 6 imágenes y levanta todo
pnpm stack:migrate   # prisma migrate deploy (job de release)
pnpm stack:seed      # usuarios demo con DEV_SEED_PASSWORD
```

Tienda http://127.0.0.1:3410 · Vendedor :3411 · Admin :3412 · API/Swagger :4410 · Correos (Mailpit) http://127.0.0.1:8126 · MinIO (consola) http://127.0.0.1:9111. Apagar: `pnpm stack:down` (añade `-v` al comando compose para borrar la BD).

## Despliegue

- **Dokploy (recomendado):** `infra/compose.dokploy.yml` usa el Traefik que ya trae Dokploy (sin Caddy/nginx), la red externa `dokploy-network` y labels de Traefik. Compose Path `./infra/compose.dokploy.yml`, pestaña *Domains* vacía y variables de `infra/.env.dokploy.example`. Guía: [`docs/runbooks/DOKPLOY.md`](docs/runbooks/DOKPLOY.md).
- **VPS con Docker Compose:** `infra/compose.prod.yml` (Caddy + HTTPS automático).

Dockerfiles multi-stage sin root, CI en `.github/workflows/ci.yml`, runbooks en `docs/runbooks/`. **No hay producción lista:** faltan verificar el proveedor de pagos real en sandbox, un PSE autorizado, liquidaciones, MFA y revisión legal (ver el documento de estado).

_Marca **dondeki.** (lima + bosque + amarillo suave sobre neutros zinc), ver `docs/brand/dondeki/` y `docs/04_DESIGN_SYSTEM.md`; la tipografía actual es DM Sans (OFL), la guía pide Poppins + Inter. No se incluye Cosmica._
