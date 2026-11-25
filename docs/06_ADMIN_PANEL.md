# 06 — Panel administrativo integral (Backoffice)

> Especificación de **pantallas reales**, no meros mockups. Para cada vista, implementar endpoint, autorización, consultas paginadas, UI, estados, pruebas y auditoría cuando haya mutación.

## Navegación principal

```text
RESUMEN
  /dashboard
COMERCIOS
  /merchants
  /merchants/applications
CATÁLOGO
  /catalog/products
  /catalog/categories
  /catalog/brands
  /catalog/listings/moderation
OPERACIONES
  /orders
  /checkouts
  /shipments
  /returns
FINANZAS
  /payments
  /payments/reconciliation
  /commissions
  /settlements
TRIBUTACIÓN
  /billing/invoices
  /billing/issuers
  /billing/providers
SOPORTE
  /support/cases
  /audit
CONFIGURACIÓN
  /settings/platform
  /settings/shipping
  /settings/staff
  /settings/integrations
```

## Shell

- Desktop: sidebar 248px (colapsable a 72px), header 64px, contenido fluido con padding 24–32px, max-width amplio para tablas operativas.
- Móvil: drawer de menú, filtros en sheet, tabla transformada en cards o scroll horizontal. Keyboard support.
- Breadcrumb + encabezado + descripción + CTA contextual, barra de búsqueda, selector de periodo y filtros guardados en query params.
- El menú depende de permisos: `SUPER_ADMIN`, `OPERATIONS_ADMIN`, `FINANCE_ADMIN`, `CATALOG_MODERATOR`, `SUPPORT_AGENT`, `READ_ONLY`. Definir permisos granulares en backend.

## 1. Dashboard `/dashboard`

**Orden de prioridad:** alertas operativas -> métricas comerciales -> tablas de acción.

- Franja de alertas con contadores enlazables: vendedores pendientes de revisión; pagos sin conciliar; facturas rechazadas; devoluciones abiertas; pedidos con retraso.
- KPI con periodo y fórmula visibles: `GMV confirmado`, `ventas propias`, `ventas terceros`, `comisiones devengadas`, `reembolsos`, `órdenes pagadas`. No mezclar bruto y neto.
- Gráfico de ventas propias vs terceros por día/semana, configurable. Fuente: seller orders pagados y refunds, actualizaciones auditables.
- Distribución por categoría y merchants activos sin datos inventados.
- Lista `Acciones pendientes` con filas: tipo, recurso, comercio, gravedad, fecha, responsable, acción.
- Filtros por rango, merchant, estado, canal. Export CSV solo con permiso y límites.
- Estado vacío cuando aún no hay operaciones: checklist de configuración y vinculación a seed DEV (solo dev).

## 2. Comercios `/merchants`

- Tabla: logo, nombre comercial, RUC (visibilidad controlada), propietario, tipo PLATFORM/THIRD_PARTY, status, fecha de registro, productos activos, pedidos, monto de ventas, acciones.
- Filtros: tipo, status, región, onboarding, pagos conectados, emisor fiscal configurado, fecha.
- Acciones: ver detalle, aprobar, solicitar cambios, suspender/reactivar con motivo, invitar/revocar miembros, ver documentos legales protegidos, ver historial.
- Detalle en pestañas `Resumen`, `Contacto`, `Documentación`, `Miembros`, `Publicaciones`, `Pedidos`, `Integraciones`, `Auditoría`.
- Aprobación requiere confirmación y auditoría; documentos con URLs firmadas y acceso limitado.
- La tienda PLATFORM existe como merchant pero edición de identidad fiscal exige `SUPER_ADMIN`.

## 3. Solicitudes `/merchants/applications`

- Cola con estado `DRAFT/IN_REVIEW/NEEDS_INFO/APPROVED/REJECTED`, tiempo desde solicitud y checklist de documentos.
- Review step-by-step: identidad, negocio, RUC, categoría, acuerdo, datos bancarios/MP conectados (sin mostrar secretos); aprobar/observar/rechazar, motivo obligatorio para rechazar.
- Notificar al vendedor y registrar audit event.

## 4. Catálogo `/catalog/products`, `/catalog/categories`, `/catalog/brands`

- Productos: búsqueda nombre, ID, SKU/GTIN, categoría, estado moderación, fotos, variantes, fecha, número de ofertas; CRUD admin, archivar sin destruir órdenes.
- Categorías: árbol jerárquico, slug, orden, activo, atributos de filtro; prohibir ciclo en categorías.
- Marcas: CRUD, slug, merge asistido futuro; no borrar si hay productos ligados.
- Moderação de listings `/catalog/listings/moderation`: comerciante, producto, precio, imágenes, motivo de rechazo, estado, acciones aprobar/rechazar/pausar con auditoría. Revisar imágenes prohibidas/contenido no apto según reglas comerciales.
- Ver claramente diferencia entre `Product` global y `Listing` ofertado por merchant.

## 5. Pedidos `/orders` y checkouts `/checkouts`

- Tabla pedidos: seller order id, checkout agrupador, fecha, merchant, buyer (PII según rol), total, pago, logística, fiscal, SLA, estado, acciones.
- Filtros: merchant, fecha, pagos pendientes, parcial, reembolso, retraso, importe, estado.
- Detalle: líneas snapshot, merchant, comprador, dirección, intentos/cargos, inventario reservado/consumido, comisión, envío, eventos timeline, documentos vinculados, tickets.
- Acciones `ver`, `cambiar estado despacho`, `cancelar si elegible`, `solicitar reembolso`, `abrir caso`; no cambiar manualmente `PAID` sin confirmación externa.
- Checkout agrupado: visualizar cada subpedido y si comprador pagó 1 de 2; no confundir total pagado con importe proyectado.

## 6. Despachos y devoluciones

- `/shipments`: pendientes de despacho, en tránsito, entregados, sin tracking; filtros merchant/transportista/fecha; gestionar excepciones y SLA.
- `/returns`: cola de devoluciones, motivo, ítems, importes, estado, política aplicable, responsable, pago/refund, reingreso de inventario, nota fiscal. Flujo de aprobación y evidencia.
- Ninguna devolución actualiza stock o comprobante automáticamente sin condiciones explícitas.

## 7. Pagos `/payments` y conciliación `/payments/reconciliation`

- Tabla pagos: intent ID, merchant, sellerOrder, proveedor, external ID, amount, fee conocida, moneda, estado, fecha, último webhook, anomalía.
- Detalle de pago: intentos, historial de webhook, provider references, contexto de error sanitizado, reintentar consulta, no botón 'aprobar pago' arbitrario.
- Conciliación: pendientes de verificar, duplicados rechazados, cobros sin orden, diferencias de monto, refunds incompletos. Acciones seguras reconsultar/abrir caso/escalar.
- Panel separado de credenciales, nunca imprimir tokens.

## 8. Comisiones y liquidaciones

- `/commissions`: lista de reglas (tasa basis points + cargo fijo opcional, alcance merchant/categoría, vigencia, prioridad), wizard crear/editar, simulador de cálculo, historial de cambios.
- Vista `Comisiones generadas`: seller order, base, tasa snapshot, fee, impuesto sobre servicio si aplica, estado, fecha.
- `/settlements`: periodos, merchant, importe bruto, comisiones, ajustes, estimado neto, real liquidado (si lo confirma proveedor), documentos, diferencias. Exportar reporte, marcar revisión; no botón de pago manual que simule transferencia.
- Alertar si falta acuerdo sobre quién absorbe comisión pasarela/refunds.

## 9. Facturación `/billing/*`

- `/billing/invoices`: tipo, serie-número, issuer RUC, recipient, source order/commission, importe, estado externo, fecha, XML/PDF/CDR con permisos, error.
- `/billing/issuers`: perfiles fiscales por merchant, estado habilitación, series, proveedor asignado, validación de datos; no mostrar certificados en texto.
- `/billing/providers`: estado conexión PSE/API, cola fallida, reintentos, historiales de rechazo, límites de proveedor. Marcar adapter de sandbox claramente.
- Acciones: consultar estado, reintentar envío idempotente, registrar documento externo validado, generar nota con flujo legal habilitado; NO fabricar aceptación.

## 10. Soporte, auditoría y configuración

- `/support/cases`: ticket vinculado a checkout/seller order/refund/merchant, prioridad, SLA, responsable, estado, notas internas, mensajes al comprador.
- `/audit`: quién, cuándo, contexto merchant, acción, entidad, resultado, request ID, before/after de campos no sensibles; filtros y exportación limitada.
- `/settings/platform`: nombre configurable, moneda inicial, políticas, identidad pública, contacto, términos.
- `/settings/shipping`: reglas de tarifa manual por zona/merchant MVP.
- `/settings/staff`: usuarios y permisos; MFA obligatorio para roles sensibles.
- `/settings/integrations`: indicadores de proveedores, credenciales por almacén seguro, activar/desactivar adapter según entorno.

## Estados UX obligatorios

- Global loading, error, empty, forbidden, not-found, conflicto de concurrencia y confirmación destructiva.
- Acciones masivas SOLO cuando el backend soporte validación individual y resultado parcial; tabla explicará filas rechazadas.
- Todas las métricas tienen fuente, periodo, moneda y última sincronización; vacíos muestran cero real o "sin datos", jamás inventar ventas.
- Emplear diseño del `04_DESIGN_SYSTEM.md`: panel compacto zinc, superficie `#f4f4f5`, cards 20px y tabla con hairlines, no sombras.

## Priorización por entregas

1. `Dashboard`, `Merchants`, `MerchantApplications`, `Products`, `ListingModeration`, `Orders`.
2. `Payments`, `PaymentReconciliation`, `Commissions`, `Invoices`, `Shipments`.
3. `Settlements`, `Returns`, `Support`, `Audit`, `Settings`.

**Cada ruta debe existir y tener estados coherentes desde el shell**, pero una funcionalidad pendiente se señaliza como pendiente en desarrollo, no se disfraza de operativa con datos mock en producción.
