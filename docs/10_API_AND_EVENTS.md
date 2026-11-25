# 10 — API REST, OpenAPI, eventos y contratos

## Contratos HTTP

- Base `/api/v1`. JSON para operación y OpenAPI versionado. Fechas ISO UTC, moneda `PEN`, valores `amountMinor` serializados como cadena decimal (si BigInt), locales del frontend hacen formato `S/`.
- Paginación `?page=1&pageSize=20`, filtrado por query params y `sort`; respuesta `{data, meta:{page,pageSize,totalPages,total}}`.
- Errores `{error:{code,message,details?,requestId}}`. Mensajes técnicos y datos sensibles nunca expuestos.
- Entradas con DTO validado y sanitización; `Idempotency-Key` en operaciones mutantes de checkout/pago/refund donde aplique.

## Endpoints públicos/comprador

```http
GET  /api/v1/catalog/categories
GET  /api/v1/catalog/products?q=&category=&minPrice=&maxPrice=&sort=&page=
GET  /api/v1/catalog/products/:slug
GET  /api/v1/merchants/:slug/public
POST /api/v1/auth/register
POST /api/v1/auth/login
POST /api/v1/auth/logout
POST /api/v1/auth/password/forgot
POST /api/v1/auth/password/reset
GET  /api/v1/me
PATCH /api/v1/me
GET  /api/v1/cart
POST /api/v1/cart/items
PATCH /api/v1/cart/items/:id
DELETE /api/v1/cart/items/:id
POST /api/v1/checkouts
POST /api/v1/checkouts/:id/confirm
GET  /api/v1/checkouts/:id
GET  /api/v1/orders
GET  /api/v1/orders/:id
POST /api/v1/orders/:id/returns
```

## Endpoints seller

```http
POST /api/v1/seller/merchants
GET  /api/v1/seller/merchants/current
PATCH /api/v1/seller/merchants/current
POST /api/v1/seller/merchants/current/submit
GET  /api/v1/seller/dashboard
GET  /api/v1/seller/listings
POST /api/v1/seller/listings
PATCH /api/v1/seller/listings/:id
POST /api/v1/seller/listings/:id/submit-review
GET  /api/v1/seller/inventory
POST /api/v1/seller/inventory/adjustments
GET  /api/v1/seller/orders
GET  /api/v1/seller/orders/:id
POST /api/v1/seller/orders/:id/ship
GET  /api/v1/seller/commissions
GET  /api/v1/seller/settlements
GET  /api/v1/seller/billing/invoices
GET  /api/v1/seller/payments/connections
POST /api/v1/seller/payments/mercadopago/connect
GET  /api/v1/seller/settings/team
```

## Endpoints admin

```http
GET  /api/v1/admin/dashboard
GET  /api/v1/admin/merchants
GET  /api/v1/admin/merchants/applications
GET  /api/v1/admin/merchants/:id
POST /api/v1/admin/merchants/:id/approve
POST /api/v1/admin/merchants/:id/request-changes
POST /api/v1/admin/merchants/:id/suspend
GET  /api/v1/admin/catalog/products
GET  /api/v1/admin/catalog/listings/moderation
POST /api/v1/admin/catalog/listings/:id/approve
POST /api/v1/admin/catalog/listings/:id/reject
GET  /api/v1/admin/orders
GET  /api/v1/admin/checkouts
GET  /api/v1/admin/payments
GET  /api/v1/admin/payments/reconciliation
GET  /api/v1/admin/commissions/rules
POST /api/v1/admin/commissions/rules
GET  /api/v1/admin/settlements
GET  /api/v1/admin/billing/invoices
GET  /api/v1/admin/billing/issuers
GET  /api/v1/admin/audit
```

## Callbacks externos

```http
POST /api/v1/webhooks/payments/mercadopago
POST /api/v1/webhooks/fiscal/:provider
GET  /api/v1/oauth/mercadopago/callback
GET  /health/live
GET  /health/ready
```

Webhooks no requieren cookie usuario pero sí autenticación de origen vía firma/secret/provider rules. Validar raw body antes de transformación.

## Eventos internos outbox

| Evento | Productor | Consumidor principal |
|---|---|---|
| `MerchantSubmitted` | merchants | notifications, audit |
| `MerchantApproved` | merchants | notifications |
| `ListingApproved` | catalog/listings | search index, notifications |
| `CheckoutCreated` | checkout | payment orchestration |
| `InventoryReserved` | inventory | reservation expiry job |
| `PaymentApproved` | payments | orders, ledger, notifications |
| `SellerOrderPaid` | orders | billing, shipping notification |
| `RefundApproved` | payments | order/ledger, billing adjustment |
| `InvoiceAccepted` | billing | notifications |
| `InvoiceRejected` | billing | operations queue |
| `ShipmentUpdated` | shipping | notifications |

Cada evento: `id`, `type`, `aggregateId`, `occurredAt`, `version`, `payload`, `correlationId` y datos mínimos necesarios. No incluir secretos, tarjetas o PII superflua.

## Adapters recomendados

- `PaymentProvider`: create, get, refund, validateWebhook.
- `FiscalProvider`: issue, status, credit note.
- `ObjectStorage`: put/get presigned, delete soft, metadata.
- `EmailProvider`: template send, status, idempotency.
- `ShippingRateProvider`: quote, createShipment, tracking; manual initial.
