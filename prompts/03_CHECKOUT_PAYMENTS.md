# Prompt 03 — Checkout, pagos sandbox y comisiones

Leer `AGENTS.md`, `docs/02_BUSINESS_LOGIC.md`, `03_DATABASE.md`, `08_PAYMENTS.md`, `10_API_AND_EVENTS.md`, `13_QUALITY_SECURITY.md`.

Implementar Cart, Checkout, SellerOrder, OrderItem snapshots, InventoryReservations TTL, PaymentIntent/PaymentTransaction, CommissionRule/Commission, WebhookInbox, outbox, ledger y refund. `checkout` agrupa por merchant; cada merchant tiene su PaymentIntent. No permitir venta sin stock ni valores de precio enviados por cliente.

Crear `FakePaymentProvider` permitido SOLO DEV/TEST con etiqueta visible y `MercadoPagoProvider` integrado con OAuth seller y sandbox cuando haya credenciales. Si no hay credenciales, el código real queda preparado y claramente bloqueado de producción. No simular split 1:N.

Crear UI buyer `/carrito`, `/checkout`, `/checkout/[id]/pagos`, `/checkout/[id]/resultado`, `/cuenta/pedidos`; admin `/orders`, `/checkouts`, `/payments`, `/commissions`; seller `/orders`, `/payments`, `/commissions`.

Tests: 20 compras última unidad, doble webhook, webhook falso, timeout, retries, A pagado B rechazado, snap histórico de comisiones, refund parcial, integridad de ledger. Documentar cómo probar flujo completo con seed DEV, sin afirmar operaciones financieras reales.
