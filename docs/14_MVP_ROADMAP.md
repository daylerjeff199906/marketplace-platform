# 14 — Roadmap por entregables verificables

## Estrategia: vertical slices y producto operativo

No crear 40 pantallas desconectadas. Cada fase debe entregar UX, API, BD, permisos y pruebas para una función completa. Un MVP no necesita automatizar todas las integraciones externas, pero antes de vender en producción debe cumplir cobros, fiscalidad y políticas vigentes.

## Fase 0 — Base técnica

- Monorepo Turborepo + pnpm; tres Next.js, Nest API, worker; TypeScript strict, lint, test, CI.
- Dev compose PostgreSQL/Redis/MinIO, `.env.example`, Prisma, health, Swagger.
- Sistema de diseño y shells responsive admin/seller/storefront.
- **Aceptación:** instalaciones, migraciones, `pnpm build`, `pnpm dev` y health comprobados; sin credenciales en repo.

## Fase 1 — Identidad y merchants

- Signup/login/logout, reset password, sesiones, RBAC merchant, Merchant PLATFORM seed, solicitud/administración Third-Party.
- Onboarding seller y cola admin de aprobación.
- **Aceptación:** vendedor en revisión no puede publicar, aprobado puede entrar al panel; cross-tenant 403.

## Fase 2 — Catálogo e inventario

- Product/Variant/Listing, media, categoría/marca, moderación, almacén, ajustes y reservas.
- Seller crea ofertas y administra stock; admin modera; storefront muestra solo ofertas válidas.
- **Aceptación:** cambios persisten y se ven en las tres apps; no vender oversold.

## Fase 3 — Carrito y órdenes

- Carrito, direcciones Perú, checkout por merchant, snapshot/order items, estado de SellerOrder, shipping manual.
- **Aceptación:** carrito con dos merchants crea dos seller orders y reservas separadas, total correcto.

## Fase 4 — Pagos, comisiones y reembolsos

- Adapter fake dev y Mercado Pago sandbox con seller OAuth, webhook, conciliación, ledger/fees/refunds.
- **Aceptación:** pago aprobado real sandbox mueve estados, webhook duplicado no duplica, carrito parcial se refleja correctamente.

## Fase 5 — Facturación y operación

- TaxProfile, FiscalProvider adapter y PSE real si se cuenta con autorización; documentos y errores. Paneles pedidos, shipping, returns, notificaciones.
- **Aceptación:** actor emisor correcto, series consistentes, archivos referenciados y estados externos reales; rechazo no anula pago.

## Fase 6 — Piloto y despliegue

- QA, escenarios de concurrencia, performance, accesibilidad, seguridad, protección de datos, backups y restauración, CI/CD, infraestructura HTTPS.
- **Aceptación:** runbook de despliegue reproducible y piloto con cuentas habilitadas; ejecución probada del flujo de ventas y soporte.

## Prioridades por pantalla

**P0:** store listado/producto/carrito/checkout/pedidos; seller onboarding/productos/inventario/pedidos; admin dashboard/vendedores/moderación/pedidos; auth.

**P1:** admin pagos/conciliación/comisiones/facturación; seller pagos/comisiones/facturación; buyer devoluciones; tracking básico.

**P2:** admin liquidaciones/soporte/reportes avanzados, promociones, reviews, marketing.

## Definition of MVP

1. Operador crea/gestiona productos propios.
2. Seller externo se registra, admin lo aprueba y configura pagos/fiscalidad.
3. Seller publica y recibe una orden real visible en panel.
4. Comprador paga al merchant correcto; pago verificado, stock y comisiones coherentes.
5. El emisor responsable entrega documentación tributaria válida por vía integrada o proceso externo aceptado y trazado.
6. Admin observa pagos, documentos, anomalías y puede gestionar incidentes sin editar cifras a mano.
7. El proyecto compila y se despliega con logs, backups, alertas y seguridad básica.

**No crear fechas ficticias ni prometer duración sin estimar contra equipo y dependencias de aprobación.**
