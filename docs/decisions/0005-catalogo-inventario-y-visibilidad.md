# ADR-0005 — Catálogo, ofertas, inventario y visibilidad pública

- **Estado:** aceptada (Fase 2) · **Fecha:** 18-nov-2026
- **Relacionada con:** AGENTS.md invariantes 2, 4, 5, 7 y 11; `docs/02_BUSINESS_LOGIC.md` (catálogo e inventario); `docs/03_DATABASE.md`.

## Contexto

La plataforma es híbrida: el operador y vendedores externos venden **el mismo artículo** con precio, stock y condiciones propias. Hay que decidir cómo separar la descripción del artículo de la oferta comercial, quién modera qué, cómo se garantiza que nunca se venda más de lo que hay y qué significa exactamente "visible para un comprador".

## Decisiones

### 1. Ficha global vs. oferta

- `Product` + `ProductVariant` describen el **artículo** (nombre, descripción, imágenes, atributos). `Listing` es la **oferta de un comercio** sobre una variante (SKU del vendedor, precio en céntimos `BigInt`, estado). Solo el `Listing` vende.
- Cada `Product` tiene un `ownerMerchantId`. **Solo el comercio propietario (o un administrador con `catalog:manage`) edita la ficha.** Otro comercio puede ofertar sobre una ficha **APROBADA** pero nunca modificarla: las rutas de edición responden 404 (no revelan existencia ajena).
- Restricciones: `sellerSku` único por comercio; una oferta por (comercio, variante); `variantKey` único por ficha (atributos canonizados e insensibles a orden/mayúsculas).
- Dos fichas duplicadas pueden coexistir (la deduplicación es una mejora futura, `docs/02`).

### 2. Moderación

- Ficha: `DRAFT → PENDING_REVIEW → APPROVED | REJECTED → …`, `ARCHIVED` terminal. Oferta: `DRAFT → PENDING_REVIEW → ACTIVE | REJECTED`, `ACTIVE ⇄ PAUSED`. Las máquinas viven en `packages/contracts/src/catalog.ts` y se aplican con `UPDATE … WHERE status = <origen>` (concurrencia optimista, reintentos idempotentes).
- **Editar contenido público de una ficha aprobada (nombre, descripción, categoría, marca, imágenes) la devuelve a `PENDING_REVIEW`** y la oculta hasta una nueva aprobación. Cambiar el **precio** de una oferta no re-modera (es dato comercial) y queda auditado con el valor anterior; no altera pedidos ya confirmados (snapshots, Fase 3).
- Aprobar una oferta exige ficha y comercio aprobados. Si un administrador pausa una oferta (`pausedByAdmin`), el vendedor **no puede reanudarla**.
- Un comercio no aprobado no crea fichas ni ofertas (409 `MERCHANT_NOT_APPROVED`). Un comercio **suspendido** conserva acciones operativas (mover stock, pausar) pero no publica ni modifica contenido.
- Cada transición registra `AuditLog` en la misma transacción y publica un evento en el outbox (`ProductApproved/Rejected`, `ListingApproved/Rejected/PausedByAdmin`) que el worker convierte en correo al propietario.

### 3. "Visible" se define una sola vez

`apps/api/src/modules/catalog/visibility.ts` contiene la **única** definición SQL de oferta comprable: oferta `ACTIVE` + variante activa + ficha `APPROVED` + categoría activa + comercio `APPROVED` + al menos una imagen + stock disponible > 0 en almacenes activos. Listados, facetas, conteos de categorías y detalle público parten de esa CTE; no hay filtros duplicados que puedan divergir. El detalle público no expone SKU, `merchantId` ni el stock exacto (solo "últimas N unidades" cuando N ≤ 5).

### 4. Inventario

- `InventoryBalance (listingId, warehouseId)` con `onHand` y `reserved`; **CHECK en BD**: `onHand ≥ 0`, `reserved ≥ 0`, `reserved ≤ onHand`. Disponible = `onHand − reserved`.
- `InventoryMovement` es un **libro append-only** (trigger `forbid_mutation`): cada cambio de `onHand` deja un movimiento con el delta firmado y el `onHandAfter`. Invariante comprobado en pruebas: suma de movimientos = `onHand` = último `onHandAfter`. Corregir = movimiento compensatorio.
- Un trigger impide asociar una oferta con un almacén de **otro comercio** aunque falle la aplicación (defensa en profundidad del invariante 4).
- Ajustes/ingresos/transferencias: transacción con `SELECT … FOR UPDATE` del saldo (transferencias bloquean en orden determinista); idempotentes con `Idempotency-Key` (único por comercio). Un ajuste no puede dejar el stock físico por debajo de lo **reservado**.
- **Reservas** (`ReservationsService`, aún sin endpoint HTTP — lo consumirá el checkout de la Fase 3): `UPDATE … SET reserved = reserved + n WHERE onHand − reserved ≥ n` es atómico bajo READ COMMITTED, así que dos compras de la última unidad se serializan y solo una cumple. Todo-o-nada por checkout, idempotente por `checkoutId`, reparto entre almacenes, `release`/`consume`/`expireDue`. `consume` solo actúa sobre reservas `ACTIVE` (una sola vez); un pago tardío sobre una reserva expirada se **reporta** (`notActive`) para conciliación en la Fase 4.

### 5. Imágenes

- La API recibe el archivo (multipart, tope 5 MB, máx. 8 por ficha), valida el **tipo real por firma** (JPEG/PNG/WebP; **SVG excluido** por riesgo de scripts) y lo guarda en un bucket S3-compatible **privado**; se sirve por la API con `nosniff` y caché (público solo para fichas aprobadas; privado en los paneles). Borrado lógico: un archivo referenciado nunca se pierde.
- Compromiso: la subida pasa por la API en lugar de URL prefirmada directa. Es más simple y verificable (el contenido se valida antes de tocar el bucket) pero consume ancho de banda de la API. **Pendiente:** URL prefirmada + validación posterior + antivirus, miniaturas/optimización y CDN.

### 6. Búsqueda

`ILIKE` por términos (nombre, marca, categoría) con índice `pg_trgm` sobre `lower(name)`; los comodines del usuario se escapan. **Pendiente:** búsqueda sin tildes (`unaccent`), relevancia/typo-tolerance y, si el volumen lo exige, un motor dedicado.

## Consecuencias

- La visibilidad pública depende de varias tablas: las consultas son más costosas que un simple filtro por estado. Hay índices parciales y paginación; hay que medir con volumen real (Fase 6).
- Las lecturas de saldo de la tienda son informativas (sin bloqueo); **la reserva del checkout revalida de forma atómica**, así que mostrar disponibilidad ligeramente obsoleta no puede producir sobreventa.
- Moderar por separado ficha y oferta añade un paso, pero evita que un vendedor publique contenido global sin revisión y permite a otros comercios reutilizar fichas aprobadas.
