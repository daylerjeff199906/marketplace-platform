# 07 — Panel del vendedor

## Objetivo

Hacer que un vendedor pueda comenzar, publicar y operar su tienda sin conocimientos técnicos. UX de tablero compacto, lenguaje claro, campos fiscales de Perú, soporte para empleados y transparencia de comisiones.

## Menú y rutas

| Ruta | UI y flujo real |
|---|---|
| `/onboarding` | Wizard de registro, datos de negocio, RUC, contacto, dirección, aceptar términos, envío a revisión |
| `/onboarding/status` | Estado de revisión y documentos observados, corregir y reenviar |
| `/dashboard` | Ventas pagadas, órdenes por preparar, stock crítico, estado conexión pagos, CPE pendientes |
| `/products` | Listado de publicaciones con estado, precio, stock, edit/duplicate/pause |
| `/products/new` | Wizard nombre/categoría, variantes/atributos, precio, imágenes, inventario, revisión |
| `/products/[id]/edit` | Modificar oferta propia; separar edición de Product global vs Listing |
| `/inventory` | Tabla SKU, almacén, onHand, reservado, disponible, ajustes auditados |
| `/warehouses` | Gestión de almacenes y direcciones |
| `/orders` | Subpedidos del merchant con filtros pagos/logística |
| `/orders/[id]` | Detalle, preparar, registrar despacho, tracking, devolución si aplica |
| `/payments` | Transacciones propias, estados y conciliación visible solo de su merchant |
| `/commissions` | Comisión por venta, regla, base, monto, historial |
| `/settlements` | Estado de liquidación/estimados y evidencia de fondos si proveedor disponible |
| `/billing` | Mis CPE y errores; XML/PDF/CDR cuando corresponda |
| `/settings/store` | Branding y políticas de tienda, contactos, dirección, horario |
| `/settings/tax` | RUC, razón social, condiciones fiscales, series y proveedor autorizado |
| `/settings/payments` | Conectar Mercado Pago por OAuth, estado, revocación segura |
| `/settings/team` | Invitación y permisos por merchant |
| `/settings/security` | Password, MFA, sesiones, revocaciones |
| `/help` | Ayuda, reportar problemas, políticas |

## Onboarding guiado

1. Crear usuario y confirmar correo.
2. Crear Merchant `DRAFT`: nombre, slug, tipo de actividad, datos de contacto, ubicación (ubigeo).
3. Registrar perfil tributario y evidencias, según requisito de negocio; proteger documentos.
4. Enviar a `IN_REVIEW`; mostrar tiempo en estado y observaciones; sin posibilidad de cobro ni oferta pública antes de aprobar.
5. Admin aprueba; seller vincula cuenta de cobros OAuth y configura fiscalidad / series bajo proveedor autorizado.
6. Primer listing -> moderación -> carga de stock -> publicar.

## Wizard de publicación

- Paso A: `Descripción`: categoría, marca, título, descripción, imágenes, si producto global existente elegirlo.
- Paso B: `Variantes`: opciones (talla, color, capacidad), SKU seller único, barcode opcional.
- Paso C: `Precio`: importe PEN y condiciones, vista previa y advertencias de valores inválidos.
- Paso D: `Inventario`: warehouse, stock físico, bajo stock, reserva no editable manualmente.
- Paso E: `Revisar`: previsualización, enviar moderación, estado.
- Guardar borrador por paso, recuperación de formulario y subida de imágenes firmada.

## Dashboard seller

- KPIs: pedidos pagados hoy, ventas confirmadas del periodo, pagos pendientes, inventario crítico, comisión devengada, estimado a liquidar.
- Tareas: productos esperando moderación, cuentas no conectadas, pedidos por despachar, CPE con error.
- No mostrar balance de 'dinero disponible' si la pasarela no confirmó liquidación.
- Selector de merchant para usuarios con acceso a más de una tienda; todas las consultas filtradas en backend.

## Reglas UX y autorización

- STAFF stock no accede a datos completos de comisiones ni credenciales.
- MANAGER no puede reemplazar titular fiscal ni autorizar nuevo payout sin permiso especial.
- Solo puede ver PII de compradores vinculados a sus propios SellerOrders, con mínimo necesario.
- Estado de cada acción visible, manejo de conflictos y permisos 403, accesibilidad teclado.
- Si merchant suspendido, permite consultar histórico y realizar acciones operativas autorizadas, pero no nuevas publicaciones comprables.

## Flujo de pedido seller

`PAID` -> `PREPARING` -> `SHIPPED` (tracking/transportista) -> `DELIVERED`; acciones con auditoría y timestamps. Refund/cancelación pasan por flujo propio, no editan el monto base a mano.
