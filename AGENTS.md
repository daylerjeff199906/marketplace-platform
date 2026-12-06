# AGENTS.md — Reglas obligatorias del repositorio

Estas instrucciones gobiernan **todo** el código creado o modificado por asistentes de programación en este repositorio. El trabajo se hace de forma incremental y verificable.

## Orden de lectura obligatorio

1. `docs/00_PRODUCT_BRIEF.md`
2. `docs/01_ARCHITECTURE.md`
3. `docs/02_BUSINESS_LOGIC.md`
4. `docs/03_DATABASE.md`
5. `docs/04_DESIGN_SYSTEM.md`
6. Documento de la app afectada: `05_STOREFRONT.md`, `06_ADMIN_PANEL.md`, `07_SELLER_PANEL.md`
7. Documentos de pagos, facturación, API, despliegue y QA según el cambio.

## Objetivo y límites

- Construir un marketplace **híbrido**: el operador vende productos propios y terceros venden usando sus propias cuentas.
- Mantener una plataforma **independiente de Mercur, Medusa, Spree y similares**. Usar librerías genéricas con licencias revisadas; nunca incorporar un motor de e-commerce como núcleo.
- Crear tres frontends Next.js y una API NestJS, con PostgreSQL, Redis/BullMQ y almacenamiento S3 compatible.
- La implementación debe ser real, no solo una maqueta. Cuando falten credenciales externas, usar adaptadores `sandbox`/`fake` claramente delimitados a desarrollo, sin pretender habilitación productiva.
- Usar español para la interfaz y documentación de negocio, inglés para identificadores técnicos, nombres de tablas y API.

## Invariantes: NUNCA ROMPER

1. `Merchant` es la unidad comercial y tributaria; la propia plataforma es un Merchant de tipo `PLATFORM`. Un usuario puede pertenecer a varios merchants con roles específicos.
2. `Product` y `ProductVariant` describen artículos; `Listing` es la oferta específica del comerciante (precio, SKU, moneda, condición, estado). Inventario se gestiona por oferta y almacén.
3. Un checkout puede tener muchos `SellerOrder`; cada `SellerOrder` contiene artículos de **un solo Merchant** y tiene su propio ciclo de pago, despacho, documentación y devoluciones.
4. Nunca confiar en `merchantId` o `role` desde el cliente. Autorizar en servidor cada acción y consulta por contexto de comercio; prevenir IDOR y fugas entre tenants.
5. No confirmar pedido ni descontar stock definitivo sin confirmar el cobro (o un método explícito, aprobado, como contraentrega); utilizar reserva transaccional antes del pago.
6. Pagos, webhooks, reintentos, cambios de estado financiero y emisión fiscal son idempotentes. Persistir IDs del proveedor, firma verificada y estado consultado.
7. Guardar importes en unidad mínima con moneda y snapshots. Usar cálculo decimal explícito para bases imponibles, impuestos y redondeos; prohibido `float` para dinero.
8. Liquidación/comisión del negocio NO equivale a transferencia bancaria confirmada. Separar intención, transacción, comisión, ledger y liquidación.
9. Cada comprobante pertenece a un emisor tributario determinado (RUC/TaxProfile); no emitir en nombre del vendedor usando el RUC de la plataforma sin fundamento legal.
10. Nunca almacenar credenciales reales en git, secretos en localStorage, CVV ni PAN de tarjetas; no loguear tokens OAuth ni datos personales innecesarios.
11. Historial de pedidos, ledger, comprobantes y auditoría no se borran físicamente. Corregir mediante eventos, anulaciones legales o notas de crédito según corresponda.
12. El sistema debe soportar escenarios de pago parcial: no marcar un checkout multivendedor `PAID` mientras haya subpedidos sin pagar.

## Estilo (obligatorio para TODO frontend)

- Seguir `docs/04_DESIGN_SYSTEM.md`: marca **dondeki.**: neutros zinc, fondo `#fafaf9`, tarjetas blancas, tinta `#18181b`, bordes `#e4e4e7`, lima `#84cc16` para acción primaria (texto grafito encima, nunca texto pequeño lima sobre blanco), bosque `#14532d` para estructura/foco y amarillo `#fde68a` puntual.
- **Sin sombras** en tarjetas, sin gradientes, sin fondos ruidosos, sin iconografía superflua. Usar DM Sans por defecto; Cosmica solo si existe licencia y usuario aporta los archivos legalmente.
- `storefront`: editorial, fotografía de producto y amplios espacios; `admin/seller`: más compactos, tablas accesibles, filtros y densidad útil, misma familia visual.
- Estados de éxito/advertencia/error pueden usar colores semánticos accesibles excepcionalmente (nunca como paleta decorativa).
- Toda pantalla tiene carga, vacío, error, permisos, éxito, móvil y teclado; no simular acciones con botones sin conectar.

## Ingeniería

- TypeScript estricto. No `any` salvo frontera externa validada y justificada. Zod/class-validator con validación de entrada, DTOs versionados, respuestas de error consistentes.
- Módulos por dominio, aplicación, infraestructura y presentación cuando aporte claridad. Evitar capas triviales y microservicios prematuros.
- Aplicar migraciones versionadas; datos de seed solo de desarrollo. Nunca `db push` destructivo en producción.
- Usar índices y restricciones reales (unique por comercio, FK, check constraints SQL cuando Prisma no las declare) y transacciones con bloqueo para stock.
- Prohibido utilizar mocks en aplicaciones productivas para aparentar compras, reportes, ganancias o facturas reales.
- Operaciones de red con timeout, retry con backoff e idempotencia. Notificaciones, facturación y conciliaciones fuera de la petición HTTP mediante outbox + workers.
- Escribir pruebas unitarias de reglas, integración con PostgreSQL, e2e de escenarios cruciales y validación de aislamiento por vendedor.
- En infraestructura, no exponer PostgreSQL/Redis/MinIO al público. Usar TLS, healthchecks, migraciones de despliegue, backups y logs.

## Método de trabajo del agente

1. Antes de codificar: localizar archivos existentes, leer documentación, indicar módulo afectado y cambios previstos.
2. Desarrollar **un vertical slice funcional** (UI + endpoint + validación + persistencia + permisos + prueba) antes de multiplicar pantallas.
3. Comprobar `lint`, `typecheck`, `test`, `build`, migraciones y rutas; corregir errores en vez de ignorarlos.
4. Entregar en cada fase: archivos creados, decisiones, comandos ejecutados, pruebas ejecutadas, resultados, limitaciones y siguiente fase.
5. Si una integración necesita cuenta/credenciales, implementar contrato + adapter sandbox + documentación; dejar explícitamente bloqueada la funcionalidad productiva.
6. Nunca afirmar que algo fue desplegado o probado sin mostrar ejecución o evidencia verificable.
7. Actualizar ADRs y documentación si se cambia arquitectura, entidades o reglas.

## Definición de terminado

Un módulo está terminado cuando tiene reglas comprobables, persistencia real, autorización, estados de error/vacío/carga, pruebas y documentación de configuración. `COMPLETE` no equivale a 'pantalla bonita'.
