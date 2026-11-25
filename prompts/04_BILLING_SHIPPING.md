# Prompt 04 — SUNAT modular, operación y devoluciones

Leer `AGENTS.md`, `docs/02_BUSINESS_LOGIC.md`, `09_SUNAT_BILLING.md`, `06_ADMIN_PANEL.md`, `07_SELLER_PANEL.md`, `10_API_AND_EVENTS.md`.

Crear TaxProfile, FiscalConnection, InvoiceSeries, Invoice, InvoiceItems, InvoiceAsset, FiscalEvent, Shipping, Tracking, Return/ReturnItems y flujos de notas de crédito como dominio separado. Definir emisor por seller order, y comisión plataforma como servicio propio. Worker en cola para emisión y consulta de estados; snapshots y seriales atómicos.

Implementar `FakeFiscalProvider` DEV marcado SIMULATED, `ExternalFiscalRecordProvider` con evidencias y puerto `PseApiFiscalProvider` listo para integración autorizada. No marcar SUNAT ACCEPTED por mock. Si hay credenciales sandbox reales autorizadas, conectar y demostrar respuesta.

Seller `/billing`, `/settings/tax`, `/orders/[id]`; admin `/billing/invoices`, `/billing/issuers`, `/billing/providers`, `/shipments`, `/returns`; buyer descarga documentos realmente existentes y rastrea pedidos.

Tests: RUC A nunca emite pedido B, timeout fiscal no repite serie, rechazo fiscal no deshace pago, devolución parcial respeta pedido histórico, control de acceso XML/CDR. Ejecutar y reportar comandos comprobados.
