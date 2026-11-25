# 01 — Arquitectura técnica y límites

## Topología

```mermaid
flowchart TD
  B[Storefront Next.js] --> API[NestJS REST /api/v1]
  S[Seller Next.js] --> API
  A[Admin Next.js] --> API
  API --> DB[(PostgreSQL)]
  API --> R[(Redis)]
  API --> O[(Object Storage S3/MinIO)]
  API --> OUT[(Outbox events)]
  OUT --> W[Worker BullMQ]
  W --> PAY[Payment Adapter]
  W --> FISC[Fiscal Adapter]
  W --> MAIL[Notification Adapter]
  API --> PAY
```

- **Monolito modular**: módulos compilados en un servicio `api`; worker aislado ejecuta colas. No microservicios al inicio.
- API REST versionada bajo `/api/v1`, documentación OpenAPI; cliente TS generado para UI.
- Autenticación: cookies seguras `HttpOnly`/`SameSite` y sesiones rotativas o una estrategia coherente de access/refresh; RBAC+scope merchant en servidor, MFA admin.
- Persistencia: una PostgreSQL con ownership por módulo, Prisma con migraciones versionadas, transacciones, SQL explícito para restricciones/locks si hace falta.
- Redis: BullMQ, rate-limits y datos efímeros. **No** fuente de verdad para dinero/stock.
- S3: media y documentos privados por objeto, URLs firmadas limitadas, metadatos y hash en BD.

## Módulos y fronteras

| Módulo | Entidades que controla | Interacciones |
|---|---|---|
| identity/access | User, Session, Role, Permission | autentica y autoriza |
| merchants | Merchant, Member, StoreProfile, TaxProfile | aprueba tiendas, miembros |
| catalog | Product, Variant, Category, Brand, Media | describe el artículo |
| listings | Listing, ListingPrice | ofrece variante por merchant |
| inventory | Warehouse, Balance, Movement, Reservation | reserva y confirma inventario |
| carts/checkout | Cart, CartItem, Checkout | valida y crea seller orders |
| orders | SellerOrder, OrderItem, StatusHistory | ciclo comercial |
| payments | PaymentIntent, Transaction, Refund, ProviderAccount | cobro + conciliación |
| commissions/settlements | Rule, Commission, LedgerJournal, Settlement | comisión y saldos |
| billing | IssuerTaxProfile, Invoice, FiscalEvent | comprobantes por emisor |
| shipping | Shipment, Tracking, Return | entrega, devoluciones |
| audit/notifications | AuditLog, Notification, Outbox | trazabilidad + mensajería |

**No** introducir importaciones cíclicas ni mutaciones directas de tabla entre módulos. Publicar casos de uso o eventos (`CheckoutConfirmed`, `PaymentApproved`, `SellerOrderPaid`, `InvoiceAccepted`, `RefundSettled`).

## Flujo sincrónico y asíncrono

1. `CheckoutService` comprueba precios, estados y disponibilidad con una transacción; crea snapshot, subpedidos y reservas temporales; emite evento outbox.
2. `PaymentOrchestrator` crea intentos por seller order usando provider real o fake DEV; guarda provider reference y URL.
3. Webhook verificado + consulta API actualizan `PaymentTransaction` de forma idempotente; en transacción confirma estado de subpedido y consume reserva; genera outbox.
4. Worker procesa notificación y solicitud de emisión CPE; una falla fiscal nunca borra pago confirmado ni repite el cobro.
5. Procesos programados concilian pagos, expiraciones, reintentos y documentos pendientes.

## Concurrencia y consistencia

- Reservas con transacción SQL y control de versión/bloqueo (`SELECT ... FOR UPDATE` o UPDATE condicional de stock disponible); nunca primero leer y luego actualizar sin protección.
- Los workers son al-menos-una-vez: consumers idempotentes. Outbox único en la misma transacción de evento de dominio, con `eventId`, versión y claves de deduplicación.
- Efectos externos: no se incluyen en transacción PostgreSQL; registrar intención antes de enviar y recuperar por idempotency key después de timeout.
- Si se pagan solo algunas subórdenes, las otras permanecen pendientes/expiradas; no hacer rollback ficticio del pago aprobado.

## Escalado

- Primero escalar API y workers horizontalmente con procesos stateless; locks/colas en sistemas compartidos.
- Extraer solo cuando métricas demuestren saturación específica (búsqueda, imagen, facturación, analytics).
- Instrumentar traces por `requestId`, `checkoutId`, `sellerOrderId`, `paymentIntentId`, sin exponer información sensible.

## ADR iniciales

- ADR-001: monolito modular vs microservicios.
- ADR-002: producto común vs publicación por seller.
- ADR-003: pago por seller order, sin asumir 1:N.
- ADR-004: fiscal profile por contribuyente, adapter intercambiable.
- ADR-005: Ledger append-only separado de settlements.
