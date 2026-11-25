# 03 — Modelo de datos PostgreSQL / Prisma

## Convenciones

- UUID interno para PK. `createdAt`, `updatedAt`, `deletedAt?` cuando aplique; transacciones financieras/fiscales y logs append-only.
- Valores monetarios: `BigInt` en céntimos para PEN, columna `currency` ISO 4217; operaciones fiscales `Decimal(18,6)` y reglas explícitas de redondeo con pruebas.
- Prisma: usar la **versión estable compatible verificada en el momento**; revisar cambios de adapters y archivos `prisma.config.*`. Migraciones SQL para constraints que Prisma no modele.
- Todas las referencias llevan FK y ON DELETE correcto; no cascade a órdenes, facturas, ledger o auditoría.
- Identificadores externos no reutilizados, con índices únicos por `(provider, externalId, accountId)`.

## Entidades por grupo

### Identidad y autorización

| Modelo | Campos mínimos | Restricciones |
|---|---|---|
| `User` | id, emailNormalized, passwordHash, displayName, status | unique emailNormalized |
| `Session` | id, userId, refreshTokenHash, expiresAt, revokedAt | tokens hash, index userId |
| `Merchant` | id, type, name, slug, status, approvedAt | unique slug |
| `MerchantMember` | id, merchantId, userId, role, status | unique merchantId+userId+role si aplica |
| `MerchantAddress` | id, merchantId, ubigeo, address, type | index merchantId |
| `MerchantTaxProfile` | id, merchantId, ruc, legalName, address, status | unique merchantId+ruc; validar estado externo según proveedor |
| `AuditLog` | id, actorId, merchantId?, action, resourceType, resourceId, beforeHash?, afterHash?, createdAt | append-only |

### Catálogo y stock

| Modelo | Campos mínimos | Restricciones |
|---|---|---|
| `Category` | id, parentId?, name, slug | unique slug; prevenir ciclos |
| `Brand` | id, name, slug | unique slug |
| `Product` | id, categoryId, brandId?, name, slug, description, moderationStatus | index categoryId+status |
| `ProductVariant` | id, productId, attributesJson, gtin? | unique productId + variantKey |
| `MediaAsset` | id, objectKey, ownerId, mime, sizeBytes, visibility | unique objectKey |
| `Listing` | id, merchantId, variantId, sellerSku, priceMinor, currency, status | unique merchantId+sellerSku |
| `Warehouse` | id, merchantId, name, addressId? | index merchantId |
| `InventoryBalance` | id, listingId, warehouseId, onHand, reserved, version | unique listingId+warehouseId; SQL CHECK nonnegative & reserved<=onHand |
| `InventoryMovement` | id, listingId, warehouseId, type, quantity, sourceId, createdAt | append-only |
| `InventoryReservation` | id, checkoutId, listingId, warehouseId, quantity, expiresAt, status | unique checkoutId+listingId+warehouseId |

### Compra y envío

| Modelo | Campos mínimos | Restricciones |
|---|---|---|
| `Cart` | id, userId?, guestKey?, currency, status | index owner |
| `CartItem` | id, cartId, listingId, quantity | unique cartId+listingId |
| `Checkout` | id, buyerId?, status, currency, totalMinor, expiresAt, addressSnapshot | index buyerId+createdAt |
| `SellerOrder` | id, checkoutId, merchantId, status, subtotalMinor, shippingMinor, taxMinor, totalMinor | index merchantId+status+createdAt |
| `OrderItem` | id, sellerOrderId, listingId, variantId, qty, unitPriceMinor, taxMinor, snapshotJson | index sellerOrderId |
| `OrderStatusHistory` | id, sellerOrderId, from, to, actorId?, reason, createdAt | append-only |
| `Shipment` | id, sellerOrderId, provider?, trackingCode?, status | index sellerOrderId |
| `Return` | id, sellerOrderId, status, reason, refundId? | append-only events |
| `ReturnItem` | id, returnId, orderItemId, quantity | unique returnId+orderItemId |

### Pagos, comisión y registro financiero

| Modelo | Campos mínimos | Restricciones |
|---|---|---|
| `ProviderConnection` | id, merchantId, provider, externalAccountId, secretRef, status | unique merchantId+provider+externalAccountId |
| `PaymentIntent` | id, sellerOrderId, provider, idempotencyKey, amountMinor, currency, status | unique provider+idempotencyKey |
| `PaymentTransaction` | id, intentId, externalPaymentId, providerAccountId, amountMinor, currency, status | unique providerAccountId+externalPaymentId |
| `WebhookInbox` | id, provider, accountId, eventId, payloadHash, status, receivedAt | unique provider+accountId+eventId |
| `CommissionRule` | id, merchantId?, categoryId?, rateBps, fixedFeeMinor?, validFrom, validTo? | priority + overlapping validation |
| `Commission` | id, sellerOrderId, ruleSnapshotJson, baseMinor, feeMinor, status | unique sellerOrderId + feeKind |
| `Refund` | id, transactionId, providerRefundId?, amountMinor, status, reason | idempotency key unique |
| `LedgerAccount` | id, ownerType, ownerId, currency, kind | unique ownerType+ownerId+currency+kind |
| `LedgerJournal` | id, sourceType, sourceId, createdAt | unique sourceType+sourceId for event type |
| `LedgerEntry` | id, journalId, accountId, side, amountMinor | double-entry, balanced per journal/currency |
| `Settlement` | id, merchantId, currency, periodStart, periodEnd, status, expectedNetMinor | index merchantId+periodEnd |
| `SettlementLine` | id, settlementId, sourceRef, amountMinor | unique settlementId+sourceRef |

### Facturación y procesos

| Modelo | Campos mínimos | Restricciones |
|---|---|---|
| `FiscalConnection` | id, merchantTaxProfileId, provider, secretRef, status | unique profile+provider |
| `InvoiceSeries` | id, merchantTaxProfileId, documentType, series, nextCorrelative | unique issuer+type+series |
| `Invoice` | id, merchantTaxProfileId, sellerOrderId?, commissionId?, type, series, number, status, providerId?, idempotencyKey | unique issuer+type+series+number; unique issuer+idempotencyKey |
| `InvoiceItem` | id, invoiceId, qty, description, taxableBase, taxAmount, total | index invoiceId |
| `InvoiceAsset` | id, invoiceId, kind XML/PDF/CDR, objectKey, sha256 | unique invoiceId+kind+revision |
| `FiscalEvent` | id, invoiceId, externalStatus, responseCode, payloadRef?, createdAt | append-only |
| `OutboxEvent` | id, eventType, aggregateId, payload, availableAt, processedAt?, attempts | index processedAt+availableAt |
| `Notification` | id, userId, channel, template, status, createdAt | index user+createdAt |

## Esquema de relaciones de negocio

```mermaid
erDiagram
  User ||--o{ MerchantMember : works_for
  Merchant ||--o{ MerchantMember : has
  Merchant ||--o{ Listing : publishes
  Product ||--o{ ProductVariant : has
  ProductVariant ||--o{ Listing : offered_as
  Listing ||--o{ InventoryBalance : stock
  Checkout ||--o{ SellerOrder : groups
  Merchant ||--o{ SellerOrder : sells
  SellerOrder ||--o{ OrderItem : includes
  SellerOrder ||--o{ PaymentIntent : collects
  PaymentIntent ||--o{ PaymentTransaction : updates
  SellerOrder ||--o{ Commission : charges
  MerchantTaxProfile ||--o{ Invoice : issues
  SellerOrder ||--o{ Invoice : documents
```

## Restricciones y snapshots

- Guardar `OrderItem.snapshotJson`: nombre, atributos, SKU, seller, estado, cantidad, precio, bases/impuestos y moneda en tiempo de transacción.
- Los montos de checkout son derivaciones: subtotal+descuentos+tributos+shipping = total; recalcular en backend y verificar reconciliación.
- `unique` sobre idempotencyKey por proveedor y tipo de operación, correlativos por emisor y eventId recibido.
- `LedgerJournal` balancea entradas en pares; testea que `sum(debits) == sum(credits)` por moneda y por journal. No crear ledger mock en prod.
- `Address` incluye `ubigeo` peruano, dirección y referencias; no convertir la provincia o región en texto libre si pueden normalizarse por código.
- Crear índices de búsqueda para nombre/categoría, listing merchant+status, sellerOrder merchant+status+createdAt, invoices issuer+status y outbox due jobs.

## Migrations y seeds

- Orden de migraciones: identity/merchant -> catalog/listings -> inventory -> cart/orders -> payment/ledger -> billing -> events/audit.
- Un `seed:dev` crea admin, merchant PLATFORM y 2 sellers+productos+inventario con datos claramente ficticios. Nunca ejecutar en producción.
- `db:migrate:deploy` solo migrations versionadas, sin generación de datos ficticios.
