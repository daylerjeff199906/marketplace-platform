# 16 — Plan de lo que falta (administración y vendedor)

_Actualizado: 20-nov-2026, tras la Fase 5. Se contrastó `docs/06_ADMIN_PANEL.md` y `docs/07_SELLER_PANEL.md` con lo implementado (ver `docs/15_ESTADO_IMPLEMENTACION.md`)._

**Tamaños** (esfuerzo relativo, sin fechas): **S** ≈ un vertical slice pequeño · **M** ≈ varios slices · **L** ≈ una fase propia. **Bloqueo** = depende de algo externo (credenciales, contador, abogado, decisión de negocio). Cada ítem se entrega como vertical slice (UI + endpoint + permisos + auditoría + pruebas), como pide AGENTS.md.

## 0. Qué ya existe (resumen)

| Área | Hecho |
|---|---|
| Admin | Dashboard con alertas, comercios y solicitudes (aprobar/observar/rechazar/suspender), catálogo (productos, categorías, marcas, moderación de ofertas), pedidos y checkouts (solo lectura), pagos, conciliación, comisiones (reglas + simulador), libro contable, reembolsos, comprobantes (cola, reintento), emisores (verificar RUC), proveedor fiscal, despachos (con retraso), devoluciones, auditoría (lista) |
| Vendedor | Onboarding de 4 pasos y estado, dashboard básico, publicaciones (wizard de 5 pasos, edición), inventario, almacenes, pedidos (preparar/despachar/entregar + seguimiento), pagos, comisiones, cuenta de cobro, facturación, datos fiscales (lectura), devoluciones, tarifas de envío, equipo (solo lectura) |

## 1. Pendiente en ADMINISTRACIÓN

### 1.1 Seguridad y acceso (bloquea exponer el backoffice)

| # | Pendiente | Detalle y criterio de aceptación | Tam. | Bloqueo |
|---|---|---|---|---|
| A1 | **MFA (TOTP) obligatorio** para roles de plataforma | Alta de TOTP, códigos de recuperación, reautenticación en acciones sensibles (reembolsos, verificar RUC, suspender, reglas de comisión). Sin MFA no se entra al panel. | M | — |
| A2 | **`/settings/staff`**: personal interno | Invitar/desactivar usuarios, asignar rol (SUPER_ADMIN, OPERATIONS, FINANCE, CATALOG_MODERATOR, SUPPORT, READ_ONLY), ver permisos efectivos, auditoría reforzada, no auto-elevarse. | M | — |
| A3 | Sesiones y seguridad | Lista y revocación de sesiones propias y ajenas (super admin), bloqueo por inactividad, política de contraseñas. | S | — |
| A4 | Auditoría avanzada | `before/after` de campos no sensibles, filtros por entidad/actor/request ID, **exportación limitada** con permiso. | S | — |

### 1.2 Comercios y solicitudes

| # | Pendiente | Detalle | Tam. | Bloqueo |
|---|---|---|---|---|
| A5 | Documentos del vendedor | Ver documentos legales con **URL firmada** y acceso limitado; checklist por solicitud; review paso a paso (identidad, negocio, RUC, categoría, acuerdo). | M | depende de V3 |
| A6 | Detalle de comercio por pestañas | `Documentación`, `Miembros`, `Publicaciones`, `Pedidos`, `Integraciones` (pagos y emisor), `Auditoría`; columnas de la tabla: ventas, pedidos, productos activos. | M | — |
| A7 | Filtros de comercios | región, onboarding, **pagos conectados**, **emisor configurado**, fecha. | S | — |
| A8 | Miembros | Invitar/revocar miembros desde el admin con auditoría. | S | A2/V2 |
| A9 | Identidad fiscal de la tienda PLATFORM | Edición solo `SUPER_ADMIN` con reautenticación. | S | A1 |

### 1.3 Catálogo

| # | Pendiente | Detalle | Tam. |
|---|---|---|---|
| A10 | Editar contenido de la ficha desde la UI | El endpoint existe; falta pantalla + archivar sin destruir pedidos. | S |
| A11 | Búsqueda por SKU/GTIN y filtros avanzados de productos | incl. número de ofertas, fecha, estado de fotos. | S |
| A12 | Atributos de filtro por categoría | modelado + administración (hoy no existen). | M |
| A13 | Fusión de marcas/fichas duplicadas y acciones masivas con resultado parcial | validación por fila. | M |
| A14 | Revisión de imágenes (reglas de contenido no apto) | marcado/rechazo por imagen. | S |

### 1.4 Pedidos, despachos y devoluciones

| # | Pendiente | Detalle | Tam. | Bloqueo |
|---|---|---|---|---|
| A15 | Acciones sobre el pedido | cancelar si elegible (con liberación/reposición coordinada), solicitar reembolso desde el pedido, abrir caso de soporte. | M | A25 |
| A16 | Detalle de pedido completo | inventario reservado/consumido, comisión, intentos de pago, documentos vinculados, tickets; columnas pago/logística/fiscal/SLA. | S | — |
| A17 | Filtros avanzados de pedidos | retraso, reembolso, parcial, rango de importe. | S | — |
| A18 | Despachos: excepciones | «sin tracking», filtro por transportista, gestionar excepciones y SLA configurable. | S | — |
| A19 | Devoluciones: evidencia y política | fotos/archivos adjuntos (URL firmada), política aplicable por tienda, responsable. | M | V3 |
| A20 | Cancelación de pedidos **ya pagados** | reembolso + reposición de stock + nota de crédito coordinados. | M | contador/negocio |

### 1.5 Finanzas

| # | Pendiente | Detalle | Tam. | Bloqueo |
|---|---|---|---|---|
| A21 | **Liquidaciones `/settlements`** | periodos por comercio: bruto, comisiones, ajustes, **estimado** neto y **real liquidado solo si lo confirma el proveedor**; exportar; sin botón que simule transferencia. | L | acuerdo comercial (quién absorbe comisión de pasarela y reembolsos) |
| A22 | **Mercado Pago real** | verificar adaptador en sandbox, OAuth con redirect HTTPS, firma vigente; (Culqi opcional). | M | **credenciales + habilitación** |
| A23 | Conciliación avanzada | reportes del proveedor, duplicados rechazados, refunds incompletos, «último webhook» y anomalía por pago; job que reconsulte pagos `PENDING` antiguos; contracargos con flujo de disputa y ajuste contable. | M | A22 |
| A24 | Comisiones: wizard e historial | wizard de reglas, **historial de cambios**, impuesto sobre el servicio si aplica. | S | contador |
| A24b | Reembolsos hechos fuera de la plataforma | detectar y conciliar desde el proveedor. | S | A22 |

### 1.6 Tributación

| # | Pendiente | Detalle | Tam. | Bloqueo |
|---|---|---|---|---|
| A25a | **PSE real** (`PseApiFiscalProvider`) | UBL/firma, CDR real, credenciales por emisor en almacén seguro, pruebas de interoperabilidad, cola fallida y límites del proveedor. | L | **convenio PSE + contador** |
| A25b | `ExternalFiscalRecordProvider` | registrar comprobantes emitidos fuera con evidencia y verificación. | M | — |
| A25c | **`CommissionCharge`** | factura del operador al vendedor por la comisión (servicio de intermediación). | M | contador |
| A25d | Nota de crédito por ítem, PDF/representación impresa, correo con adjuntos | hoy: nota de una línea y solo XML simulado. | M | A25a |
| A25e | Verificación de RUC con consulta/evidencia | hoy es manual por el admin. | S | fuente oficial |

### 1.7 Soporte, configuración y reportes

| # | Pendiente | Detalle | Tam. |
|---|---|---|---|
| A26 | **`/support/cases`** | tickets ligados a checkout/pedido/reembolso/comercio; prioridad, SLA, responsable, notas internas, mensajes al comprador. | L |
| A27 | `/settings/platform` | nombre, moneda, políticas (plazo de devolución, SLA de despacho, umbral de boleta), identidad pública, términos. | M |
| A28 | `/settings/shipping` (plataforma) | reglas de tarifa por zona/comercio. | M |
| A29 | `/settings/integrations` | estado de proveedores, activar/desactivar adaptadores por entorno, sin mostrar secretos. | S |
| A30 | **Dashboard completo** | KPIs con periodo y fórmula visibles (GMV, ventas propias vs terceros, comisiones devengadas, reembolsos, órdenes pagadas), gráfico por día/semana, distribución por categoría, «acciones pendientes» con gravedad y responsable, **export CSV** con permiso. | M |
| A31 | Shell | sidebar colapsable, drawer móvil con filtros en sheet, selector de periodo, filtros guardados. | S |
| A32 | Notificaciones al operador | correos/alertas por casos de conciliación, comprobantes rechazados, devoluciones nuevas. | S |

## 2. Pendiente en el VENDEDOR

### 2.1 Cuenta, seguridad y equipo

| # | Pendiente | Detalle | Tam. |
|---|---|---|---|
| V1 | **`/settings/security`** | cambiar contraseña, **MFA**, sesiones activas y revocación. | M |
| V2 | **Equipo `/settings/team`** | invitar/revocar miembros, cambiar roles (OWNER/MANAGER/STAFF), auditoría; reglas: MANAGER no reemplaza al titular fiscal. | M |
| V3 | **Documentos del vendedor** | subida protegida (hash, URL firmada, antivirus) en onboarding y reenvío tras observaciones. | M |
| V4 | Cambio de titular/RUC de un comercio aprobado | proceso reforzado con revisión del admin. | M |

### 2.2 Tienda y catálogo

| # | Pendiente | Detalle | Tam. |
|---|---|---|---|
| V5 | **`/settings/store`** | **logo** (subida), banner, políticas de envío/devolución, contactos, horario; el logo alimenta las tarjetas de tienda (hoy monograma). | M |
| V6 | Publicaciones: duplicar, importar/exportar CSV, umbral de stock bajo configurable, varias fotos por variante | | M |
| V7 | Subida de imágenes por URL prefirmada, miniaturas/optimización, CDN | | M |
| V8 | Atributos por categoría en el wizard | depende de A12. | S |

### 2.3 Operación

| # | Pendiente | Detalle | Tam. |
|---|---|---|---|
| V9 | Pedidos: filtros de pago/logística, cancelar con motivo, etiquetas y guía de despacho | | M |
| V10 | Envío avanzado | por peso/volumen, zonas, recojo en tienda, cotización con transportistas, tracking automático. | L |
| V11 | Devolución con evidencia y logística inversa | fotos del comprador, instrucciones de envío, recepción parcial. | M |
| V12 | Notificaciones | pedido nuevo (hoy solo propietarios por correo), stock crítico, comprobante con error, centro de notificaciones en el panel. | M |

### 2.4 Finanzas y fiscal

| # | Pendiente | Detalle | Tam. | Bloqueo |
|---|---|---|---|---|
| V13 | **`/settlements`** | estimados y liquidaciones confirmadas por el proveedor; evidencia de fondos. | L | A21 |
| V14 | Dashboard completo | ventas del periodo, pagos pendientes, comisión devengada, **estimado a liquidar** (sin «dinero disponible» si el proveedor no lo confirmó), estado de conexión de pagos, CPE pendientes, tareas (moderación, cuenta no conectada, por despachar). | M | — |
| V15 | Facturación: errores comprensibles, descarga de PDF, solicitar reemisión | | S | A25a |
| V16 | Conexión Mercado Pago real (OAuth) y revocación segura | | M | A22 |
| V17 | Reportes y exportación CSV (ventas, comisiones, devoluciones) | | M | — |

### 2.4 Ayuda

| # | Pendiente | Detalle | Tam. |
|---|---|---|---|
| V18 | **`/help`** | centro de ayuda, reportar problema (crea caso en A26), políticas. | M |

## 3. Transversal (Fase 6: calidad y puesta en marcha)

| # | Pendiente | Tam. | Bloqueo |
|---|---|---|---|
| T1 | **E2E con Playwright** de rutas críticas + pruebas de componentes de `packages/ui` | M | — |
| T2 | Auditoría de accesibilidad (contraste, lector de pantalla, teclado) y verificación **móvil/tablet** real | M | — |
| T3 | Pruebas de **carga y concurrencia** (reservas, webhooks, emisión fiscal), tope de reservas por usuario | M | — |
| T4 | **Observabilidad**: logs estructurados, métricas, alertas (cola de outbox, webhooks fallidos, comprobantes atascados), trazas | M | — |
| T5 | **Backups y restauración probados**, runbooks de incidentes, `compose.prod` desplegado en staging con Caddy/HTTPS | M | **servidor y dominio** |
| T6 | CI/CD a staging (el `ci.yml` nunca corrió en GitHub) | S | repo remoto |
| T7 | Seguridad: revisión de OWASP, `TRUST_PROXY_HOPS`/rate limit con el proxy real, escaneo de dependencias, gestor de secretos | M | — |
| T8 | **Protección de datos personales** (Ley 29733): política, consentimientos, retención, exportación/borrado | M | **abogado** |
| T9 | Cliente API generado desde OpenAPI y esquemas de respuesta en Swagger | M | — |
| T10 | Catálogo de ubigeo (departamento → provincia → distrito) y carrito de invitado | M | — |
| T11 | Piloto con cuentas reales habilitadas y flujo completo de ventas y soporte | M | **todo lo anterior + externos** |

## 4. Orden recomendado (olas) — prioridad: VENDEDOR primero, TRIBUTACIÓN al final

> Criterio: primero lo que permite que un vendedor se dé de alta, publique, venda y opere solo (con el backoffice mínimo que necesita para eso). Todo lo de **tributación/facturación real** va en la última ola. Las decisiones externas (credenciales, PSE, contador, acuerdos) **se dejan para después**: ninguna ola inicial depende de ellas.

**Ola 1 — Vendedor autónomo** *(sin dependencias externas)*
> **Avance:** hechos V1 (contraseña y sesiones), V2 equipo, V3 documentos + A5 revisión, V5 tienda y logo, V6 (duplicar y umbral de stock), V9 (filtro por fechas y guía de despacho), V12 notificaciones, V14 dashboard, V18 ayuda y A8. **Falta:** MFA (Ola 3), importar CSV (Ola 2) y cancelar pedidos con reembolso (Ola 2).

V1 seguridad (contraseña, MFA, sesiones) · V2 equipo (invitar, roles) · V3 documentos del vendedor (subida protegida) · V5 tienda y **logo** (`/settings/store`) · V14 dashboard con KPIs reales · V6 duplicar/importar CSV y umbral de stock · V9 pedidos (filtros, cancelar con motivo, etiquetas) · V12 notificaciones · V18 ayuda.
Backoffice mínimo para sostenerlo: A5 revisión de documentos · A8 miembros desde el admin.

**Ola 2 — Operación del vendedor y del operador**
> **Avance (20-nov):** hechos V17 reportes CSV, V6 importación/exportación CSV de precio y stock, A7 filtros de comercios, A17 filtros de pedidos y A18 excepciones de despacho. hecha también V11/A19 evidencia de devoluciones (falta recepción parcial por cantidad y etiqueta de envío de vuelta). **V7 parcial** (fotos por variante, alt, ETag/caché y optimización en la tienda; faltan miniaturas/EXIF en servidor y URL prefirmada). **V10 hecho sin transportistas externos** (peso/volumen, recojo en tienda; falta cotización y tracking automáticos con transportistas y zonas por provincia). **V4 hecho** (cambio de titular y de RUC con revisión del admin). **Falta:** V8/A12, A6, A10–A16, A20.
>
> **Avance (22-nov) — A1 MFA del backoffice (ADR 0015):** TOTP con códigos de recuperación, política `ADMIN_MFA=required` obligatoria en producción, pantallas `/verificacion` y `/security`, restablecimiento operativo y auditoría. **Falta** la reautenticación por acción sensible (reembolsos, verificar RUC, suspender, reglas de comisión) y el código QR.
>
> **Avance (21-nov) — lanzamiento en modo vitrina (ADR 0013):** `SALES_MODE=catalog` (sin carrito ni checkout; «Pedir por WhatsApp»), `CATALOG_MODERATION=off` (publicación directa), `SELLER_SIGNUP=invite` (alta de negocios por el administrador con enlace de activación de un solo uso), correos con Resend (`docs/runbooks/RESEND.md`) y pantallas de acceso rediseñadas para comprador, vendedor y admin (recuperación de contraseña también para admin). Reactivar ventas en línea = `SALES_MODE=online`.

V10 envío avanzado (peso, zonas, recojo) · V11 devolución con evidencia · V7 imágenes (URL prefirmada, miniaturas) · V4 cambio de titular/RUC con revisión · V17 reportes CSV · V8 atributos por categoría (con A12) · A15–A20 acciones sobre pedidos y cancelación de pagados · A6–A7 detalle y filtros de comercios · A10–A14 catálogo admin · A16–A19 detalle de pedido, despachos y devoluciones.

**Ola 3 — Backoffice seguro y soporte**
A1 MFA · A2 staff · A3 sesiones · A4 auditoría avanzada · A26 soporte · A27–A29 configuración · A30 dashboard admin completo · A31–A32 shell y avisos · A9 identidad fiscal de la tienda PLATFORM (solo la reautenticación).

**Ola 4 — Calidad** *(en paralelo desde la Ola 2)*
T1 E2E · T2 accesibilidad y móvil · T3 carga y concurrencia · T4 observabilidad · T7 seguridad · T9 cliente OpenAPI · T10 ubigeo y carrito de invitado.

**Ola 5 (última) — Tributación y dinero real**
- Dinero: A22/V16 Mercado Pago real · A23 conciliación avanzada · A21/V13 liquidaciones · A24 historial de comisiones · A24b.
- **Tributación**: A25a PSE real · A25c comisión como factura propia · A25d nota por ítem y PDF · A25b registro externo · A25e verificación de RUC · V15 facturación del vendedor.
- Puesta en marcha: T5 backups y staging · T6 CI/CD · T8 protección de datos · T11 piloto.

## 5. Para después: decisiones de negocio y externas

_No bloquean las olas 1 a 4. Se retoman al llegar a la Ola 5._

1. Credenciales de Mercado Pago (marketplace, redirect HTTPS, webhook secret) → A22, A23, V16.
2. Convenio con un PSE y contador peruano → toda la tributación (A25a–A25e), umbral de S/ 700, IGV por régimen.
3. Acuerdo comercial: quién absorbe la comisión de la pasarela y los reembolsos → A21/V13.
4. Política de devolución (plazo, motivos, quién paga el flete) → A19, V11, A27 (mientras tanto rigen los valores por defecto del ADR-0008).
5. Comprobante único para el cliente (ADR-0009): por ahora cada tienda factura por su cuenta.
6. Servidor, dominio y DNS (T5), repositorio remoto (T6), abogado de datos personales (T8).
