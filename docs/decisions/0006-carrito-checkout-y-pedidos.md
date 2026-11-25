# ADR-0006 — Carrito, checkout multivendedor y pedidos por vendedor

- **Estado:** aceptada (Fase 3) · **Fecha:** 18-nov-2026
- **Relacionada con:** AGENTS.md invariantes 3, 4, 5, 7, 11 y 12; `docs/02_BUSINESS_LOGIC.md` (carrito/checkout, inventario); `docs/05_STOREFRONT.md`; ADR-0005.

## Contexto

Un comprador puede llevar productos de varios comercios. Cada comercio es una unidad comercial y tributaria distinta: cobra, despacha, factura y atiende devoluciones por su cuenta. Hay que modelar eso sin permitir sobreventa, sin confiar en datos del cliente y sin simular pagos que todavía no existen (los pagos llegan en la Fase 4).

## Decisiones

### 1. Un checkout, N pedidos por vendedor

`Checkout` (comprador, dirección, importes proyectados, plazo de pago) agrupa un `SellerOrder` **por comercio**; cada uno tiene su propio estado, importes, envío, historial y despacho. Un trigger de BD impide insertar en un pedido un artículo de **otro** comercio (invariante 3) y CHECKs garantizan `total = subtotal + envío` y `item.total = precio × cantidad`. El `Checkout.status` (`PAYMENT_PENDING → PARTIALLY_PAID → PAID | CANCELED | EXPIRED`) es derivado de los pedidos: nunca `PAID` mientras haya subpedidos sin pagar (invariante 12).

### 2. El servidor decide todos los importes

El carrito guarda solo `listingId + cantidad`. Cotización y creación recalculan **precios vigentes, stock, envío e IGV en el servidor** con BigInt. El cliente solo puede reenviar el total que vio (`expectedTotalMinor`); si difiere → `409 PRICE_CHANGED` con la cotización nueva y **no se crea ni reserva nada** hasta que el comprador acepte el nuevo importe (docs/05). Los campos extra (`unitPriceMinor`, `totalMinor`…) se descartan por validación Zod.

### 3. Reserva atómica ANTES del cobro (invariante 5)

Al confirmar, en **una sola transacción**: se bloquea el carrito (`FOR UPDATE`, serializa dobles clics y pestañas), se recotiza, se crea el checkout, se reserva stock con el servicio de la Fase 2 (`reserveWithin`: `UPDATE … WHERE onHand − reserved ≥ n`, todo o nada) y se crean pedidos, líneas con **snapshot** (nombre, atributos, SKU, imagen, precio) e historial. Si falta stock se revierte todo (sin reservas parciales). Comprobado: 20 compradores por la última unidad → exactamente un checkout.

**Idempotencia:** `Idempotency-Key` obligatoria, única por comprador; un reintento (incluso concurrente) devuelve el mismo checkout y no reserva dos veces.

### 4. Plazo, cancelación y expiración

Las reservas duran 30 min (`reservationTtlSeconds`). `closeUnpaidCheckout` (paquete `database`, compartido por la API y el worker) libera reservas, marca pedidos y checkout y deja historial; bloquea el checkout con `FOR UPDATE`, es idempotente y **no toca checkouts con algún pago** (`PARTIALLY_PAID`): ese camino exige conciliación y reembolsos (Fase 4). El **worker** barre cada 30 s (`expireDueCheckouts`) con un hook `shouldExpire` que la Fase 4 conectará para consultar el estado real del pago antes de liberar (webhooks tardíos).

### 5. Ciclo del pedido y despacho manual

`PENDING_PAYMENT → PAID → PREPARING → SHIPPED → DELIVERED` (+ `CANCELED`/`EXPIRED`). **Ninguna ruta de la API marca un pedido como pagado**: ni el vendedor ni el admin (el backoffice es solo lectura); `PAID` lo fijará la confirmación verificada del proveedor en la Fase 4. Preparar/despachar/entregar exigen `PAID` y usan `UPDATE … WHERE status = origen` (idempotentes, auditados, con historial inmutable por trigger). Despachar crea el `Shipment` (transportista y seguimiento manual) y encola un correo al comprador.

Un comercio **suspendido** sigue atendiendo pedidos ya cobrados (acción operativa) pero no recibe compras nuevas. El personal (`STAFF`) puede preparar y despachar pero no administra tarifas.

### 6. Envío manual por departamento

`ShippingRate` por comercio y departamento (`"*"` = resto del país) con costo fijo y umbral de envío gratis. **Sin tarifa aplicable el comercio no despacha a ese destino**: la cotización lo informa como problema y no se puede confirmar. Es el MVP de docs/05 («tabla/manual configurada»); cotización con transportistas queda pendiente.

### 7. Privacidad (PII mínima)

El vendedor solo ve el **departamento** de destino mientras el pedido no esté cobrado; la dirección completa, nombre y teléfono se revelan desde `PAID` (docs/07). Los pedidos guardan un **snapshot** de la dirección: editarla o eliminarla (borrado lógico) no altera pedidos existentes.

### 8. IGV informativo

Los precios minoristas se publican con IGV incluido: el IGV contenido se calcula como `total × 18 / 118` (half-up, BigInt) y se guarda como cifra **referencial**. El tratamiento tributario real de cada comercio (exonerado, régimen, emisor del comprobante) se define en la Fase 5 con asesoría contable.

## Consecuencias

- Los pedidos quedan en `PENDING_PAYMENT` hasta la Fase 4; el flujo posterior al pago (preparar/despachar/entregar) está implementado y probado, pero en las pruebas el pago se simula **solo escribiendo en la BD de pruebas** (no existe ruta para ello).
- Un carrito solo existe para usuarios autenticados (el carrito de invitado con fusión al ingresar está pendiente).
- La reserva retiene stock hasta 30 min por checkout: un abuso (muchos checkouts sin pagar) bloquearía existencias; hay límite de tasa por comprador y la Fase 6 debe medirlo.
