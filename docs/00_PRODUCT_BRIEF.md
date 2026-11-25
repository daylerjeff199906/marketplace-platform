# 00 — Producto, alcance y experiencia

## Visión

Marketplace híbrido B2C para Perú. El operador vende productos propios y también intermedia ventas de comercios externos. El comprador descubre productos de varias categorías en una experiencia única; los vendedores administran sus negocios con autonomía y controles; los operadores moderan y mantienen trazabilidad.

**Principio:** no depender de un motor de comercio de terceros; sí aprovechar librerías, servicios de infraestructura y proveedores auditables bajo contratos propios.

## Roles y responsabilidades

| Actor | Hace | No puede |
|---|---|---|
| Invitado | Buscar, navegar, agregar al carrito; iniciar compra con contacto | Acceder a pedidos ajenos |
| Comprador | Mantener perfil, direcciones, carrito, ver subpedidos, pedir devoluciones | Modificar inventario u órdenes comerciales |
| Merchant Owner | Gestionar negocio, personal, pagos vinculados, catálogo y reportes propios | Ver datos privados de otro comerciante |
| Merchant Manager | Gestión operativa configurada | Cambiar titularidad o datos fiscales sensibles sin permiso |
| Merchant Staff | Operar inventario y pedidos asignados | Ver datos financieros si rol no lo permite |
| Platform Admin | Moderar vendedores, catálogo, órdenes, devoluciones y reportes | Acceder a claves o secretos completos |
| Finance Admin | Revisar conciliaciones, reglas y liquidaciones | Alterar movimientos de ledger confirmados |
| Super Admin | Configuración global y auditoría | Saltarse auditoría o emitir a nombre de terceros incorrectamente |

## Modelo comercial

- Un `Merchant` de tipo `PLATFORM` representa al operador vendiendo inventario propio.
- `Merchant` tipo `THIRD_PARTY` representa cada vendedor externo.
- Cada merchant tiene datos de negocio, staff, RUC/TaxProfile y cuentas de proveedor de pagos propias donde corresponda.
- Comisiones: tasa global, por categoría o por vendedor, con vigencia y prioridad; la regla aplicada se congela en cada venta. Ventas propias no generan comisión de intermediación.
- El comprador puede hacer un checkout agrupado con pagos por comerciante. El seguimiento y documentación se gestionan por subpedido.

## Alcance MVP (obligatorio)

### Storefront
- Inicio, menú de categorías, búsqueda, filtros, listado, detalle de producto + ofertas, vendedor visible, carrito, checkout con dirección y costo, progreso de pagos por subpedido, historial, detalle de pedido, perfil.
- Accesibilidad, SEO básico, imágenes optimizadas, skeletons, errores y estados vacíos.

### Seller
- Solicitar cuenta merchant, revisión de datos/RUC, activación, dashboard, CRUD de productos/ofertas/variantes, stock, pedidos, preparación y despachos, comisiones, liquidaciones y documentos asociados, ajustes y miembros.

### Admin
- Dashboard con métricas verificables, gestión/aprobación merchant, moderación de ofertas, catálogo, pedidos, pagos/conciliación, comisión, facturación/monitoreo, incidencias, auditoría, configuración y usuarios internos.

### Backend y operaciones
- Auth+RBAC, tenants por merchant, carrito/checkouts, stock con reservas, outbox+workers, pagos sandbox y adapter real, comisiones, CPE por emisor con adapter, notificaciones, REST+Swagger, tests, Docker, migraciones, CI.

## Fuera del MVP

- Mobile nativo, recomendador IA, marketplace B2B, marketplace multi-país, marketplace wallet, custodia de fondos, split 1:N sin acuerdo, ERP integrado, programa de fidelización complejo, transportistas integrados, SaaS de tiendas marca blanca.

## KPI iniciales

- Conversión visita→checkout, checkout→pago exitoso, pedidos por merchant, GMV, ventas propias vs terceros, comisiones calculadas/conciliadas, tasa de cancelación/reembolso, tiempo aprobación merchant, pedidos atrasados, facturas rechazadas y tiempo resolución de incidentes.
- Los dashboards deben mostrar origen, periodo, moneda, actualización de datos y distinguir métricas pendientes (no rellenar con números ficticios en producción).

## Hechos por validar antes de producción

- Contrato entre plataforma y vendedores, rol en la venta, política de devoluciones y protección al consumidor.
- Elegibilidad comercial de pasarelas y reparto de pagos por RUC.
- Documento tributario que corresponde a venta propia, venta tercero y comisión, por tipo de emisor/operación; revisar con contador peruano.
- Obligaciones de privacidad y tratamiento de datos personales.
