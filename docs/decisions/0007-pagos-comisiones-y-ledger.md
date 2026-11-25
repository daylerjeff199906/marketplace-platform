# ADR-0007 — Pagos, webhooks, comisiones versionadas, libro contable y reembolsos

- **Estado:** aceptada (Fase 4) · **Fecha:** 19-nov-2026
- **Relacionada con:** AGENTS.md invariantes 5, 6, 7, 8, 10, 11 y 12; `docs/08_PAYMENTS.md`; `docs/02_BUSINESS_LOGIC.md`; ADR-0006.

## Contexto

Un checkout multivendedor genera un pedido por comercio y cada comercio cobra en **su** cuenta del proveedor (split 1:1). Hay que confirmar pagos de forma segura frente a webhooks falsos, repetidos o tardíos; calcular la comisión del marketplace sin que un cambio de tasa reescriba la historia; llevar un libro contable que no se pueda alterar; y poder devolver dinero sin perder trazabilidad. No hay credenciales reales de ningún proveedor en este entorno.

## Decisiones

### 1. Puerto de pagos + adaptadores

`PaymentProvider` (crear cobro, consultar cobro, reembolsar, validar webhook) con dos adaptadores:

- **`FakePaymentProvider`** — solo DEV/TEST. No mueve dinero. Se comporta como uno real a propósito: el cobro nace `PENDING`, el resultado llega por **webhook firmado (HMAC-SHA256 sobre el cuerpo en crudo)** y el estado definitivo se **vuelve a consultar** antes de aprobar. La API **no arranca** en producción con `PAYMENT_PROVIDER=fake`, y las rutas de la pasarela de prueba responden 404 fuera de DEV/TEST.
- **`MercadoPagoPaymentProvider`** — OAuth por vendedor, preferencia con `marketplace_fee`, consulta autenticada, reembolsos y validación de `x-signature` (HMAC, anti-replay de 5 min). ⚠ **Escrito contra la documentación pública y probado solo con `fetch` simulado (contrato): NO se verificó contra el sandbox real.** Antes de activarlo hay que probar en sandbox, confirmar nombres de campos y regla de firma vigentes, y contar con la habilitación comercial (docs/08, docs/12).

Los tokens OAuth del vendedor se guardan **cifrados** (`SecretBox`, AES-GCM) y nunca se devuelven ni se registran. El `state` del OAuth es aleatorio, de un solo uso, ligado a sesión + comercio, y se guarda solo su hash.

### 2. Confirmación del pago (invariantes 5 y 6)

Un pedido pasa a `PAID` **únicamente** por la tubería de webhooks (o la acción «Reconsultar»), nunca por una ruta que lo marque a mano:

1. validar la **firma** con el cuerpo en crudo (`rawBody`); sin firma válida → 401 y no se guarda nada;
2. **deduplicar** en `WebhookInbox` (único por proveedor + cuenta + evento);
3. **consultar** el pago al proveedor con las credenciales del comercio (el webhook solo avisa);
4. **cotejar** cuenta, importe y moneda con lo esperado: cualquier diferencia → **cuarentena** + `ReconciliationCase` y no se aprueba nada;
5. en **una transacción** (bloqueo `Checkout → PaymentIntent FOR UPDATE`): `PaymentTransaction`, pedido `PAID` con historial, **consumo de la reserva** (movimiento `SALE`), comisión `ACCRUED`, asiento contable, recálculo del checkout y evento `OrderPaid` en el outbox.

Las transiciones son **monótonas** (`FAILED`/`CANCELED` son terminales; un evento viejo no retrocede un pago aprobado) y un índice único parcial garantiza **un solo intento abierto por pedido** (el doble clic en «Pagar» reutiliza el intento; la clave de idempotencia con el proveedor hace seguro el reintento tras un timeout).

Una cuenta del proveedor solo puede estar **conectada a un comercio a la vez** (índice único parcial): evita acreditar el cobro de uno a otro y hace inequívoca la búsqueda por cuenta.

### 3. Pagos parciales, tardíos y expiración (invariante 12)

- Cada `SellerOrder` se cobra por separado. `Checkout` pasa a `PARTIALLY_PAID` (nunca `PAID` con pedidos sin pagar) y a `PAID` solo cuando todos están pagados.
- Cancelar o **expirar** un checkout parcial cierra **solo los pedidos sin pagar** y libera **solo sus** reservas; lo pagado se conserva (`closeUnpaidCheckout`).
- El worker consulta `paymentInProgressGuard`: no libera la reserva de un checkout con un pago `PENDING` actualizado hace menos de 15 min.
- **Pago aprobado tras vencer la reserva:** el dinero SÍ se cobró (queda la transacción) pero **no se vende ni se descuenta stock automáticamente** (podría no haber stock). Se abre un caso `LATE_PAYMENT`; el operador lo reembolsa o lo resuelve a mano.

### 4. Comisiones versionadas con snapshot (invariante 7)

`CommissionRule` por alcance (global / comercio / categoría / comercio + categoría), con tasa en puntos básicos (máx. 50 %), cargo fijo por pedido, prioridad y vigencia. Gana la regla **más específica** y, a igual alcance, la de mayor prioridad; no se permiten reglas activas solapadas del mismo alcance. La comisión se calcula **por línea sobre el subtotal de productos (sin envío)**, half-up en céntimos con BigInt, tope = base. Se **congela** en `Commission.ruleSnapshot` al iniciar el pago (el proveedor necesita el `marketplace_fee` antes de cobrar): cambiar la tasa después **no altera comisiones ya calculadas**. Las ventas del propio operador (`Merchant PLATFORM`) no pagan comisión.

### 5. Libro contable de doble partida (invariantes 8 y 11)

`LedgerJournal` + `LedgerEntry` + `LedgerAccount` (único por tipo + dueño + moneda). Cuentas: `PROVIDER_RECEIVABLE` (por liquidar por el proveedor), `MERCHANT_EXPECTED` (importe **esperado** para el comercio) y `PLATFORM_FEE_REVENUE`. En BD: **append-only** (triggers) y un **trigger diferido** que rechaza al confirmar cualquier asiento con débitos ≠ créditos. Un asiento es único por origen (`PAYMENT_APPROVED`/`REFUND` + id), lo que lo hace idempotente.

**Separación explícita (invariante 8):** intención de pago → transacción → comisión → ledger → liquidación son entidades distintas. «Importe esperado para el comercio» **no** es un saldo retirable ni una transferencia confirmada: **la plataforma no custodia fondos**. Las liquidaciones reales (confirmadas por el proveedor) quedan para una fase posterior.

### 6. Reembolsos

`POST /admin/payments/:id/refunds` con `Idempotency-Key` obligatoria (única en BD). Total o parcial, nunca más de lo cobrado (la fila de la transacción se bloquea `FOR UPDATE`), solo sobre pagos aprobados. En una transacción: llamada al proveedor, `Refund`, nuevo `refundedMinor`, estado `PARTIALLY_REFUNDED`/`REFUNDED`, **asiento contrario** y **reversión proporcional de la comisión** (el reembolso que completa el total revierte exactamente lo que falte, sin deriva de redondeo). Si el pago nunca se asentó en el libro (pago tardío) no hay asiento que revertir. Sin borrar nada (invariante 11). Requiere el permiso `payments:refund` (solo finanzas y super admin).

### 7. Permisos

Plataforma: `payments:read` (operaciones, soporte, solo lectura, finanzas), `payments:refund` y `commissions:manage` (finanzas, super admin). Comercio: `payments:read`, `commissions:read` (propietario y gerente), `payments:connect` (solo propietario). El comercio sale siempre de la membresía de la sesión (invariante 4).

## Consecuencias

- Todo comercio (incluida la tienda del operador) necesita una **conexión vigente** para recibir pagos; sin ella el checkout lo informa como problema.
- El webhook es el único camino a `PAID`; el backoffice sigue sin poder marcar «pagado» a mano.
- Los correos (`OrderPaid` a comprador y propietarios, `RefundProcessed`) salen por el outbox, fuera de la petición.

## Pendiente / límites

- Verificación contra el **sandbox real de Mercado Pago** (y Culqi si se decide); manejo de contracargos más allá de marcar el intento y abrir un caso; liquidaciones confirmadas por el proveedor; conciliación automática por reporte del proveedor; impuestos/retenciones sobre la comisión (Fase 5, con contador).
- Reembolsos hechos fuera de la plataforma (en el panel del proveedor) no se aplican solos: se concilian a mano.
