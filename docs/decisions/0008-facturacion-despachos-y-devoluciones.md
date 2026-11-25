# ADR-0008 — Facturación electrónica modular, seguimiento de despachos y devoluciones

- **Estado:** aceptada (Fase 5) · **Fecha:** 20-nov-2026
- **Relacionada con:** AGENTS.md invariantes 3, 6, 7, 9, 11; `docs/09_SUNAT_BILLING.md`; `docs/02_BUSINESS_LOGIC.md`; ADR-0007.

> Documento de ingeniería, no dictamen legal. Un contador/asesor tributario peruano debe validar emisor, tipo de comprobante, umbrales, IGV, comisiones y notas antes de operar.

## Contexto

Cada comercio es un emisor tributario distinto (invariante 9): el comprobante de un pedido lo emite el RUC del comercio dueño de ese pedido, nunca el de la plataforma ni el de otro vendedor. La emisión depende de un proveedor externo (PSE/SEE) que puede fallar, demorar o rechazar, y eso **no** debe afectar el cobro ya confirmado. Además hay que operar despachos y devoluciones sin editar cifras a mano.

## Decisiones

### 1. Dominio fiscal separado, con snapshot

`Invoice` (+ `InvoiceItem`, `InvoiceAsset`, `FiscalEvent`), `InvoiceSeries` y `FiscalConnection` son un dominio aparte del pago. El comprobante guarda **snapshot** de emisor (RUC, razón social, domicilio), receptor y líneas: cambiar el perfil del vendedor después **no** altera lo ya emitido. Los importes se calculan con IGV incluido (base = total − IGV, half-up por línea) y los totales del documento son la **suma de las líneas** (no descuadra).

Restricciones en BD: el comprobante pertenece al comercio del pedido y su emisor (`MerchantTaxProfile`) también (trigger: *el RUC de A nunca emite el pedido de B*); la nota de crédito corresponde al mismo pedido que el original; un comprobante numerado es **inmutable** (serie, número, emisor, importes); `FiscalEvent`, `InvoiceAsset` e `InvoiceItem` son append-only; factura exige RUC del receptor.

### 2. Quién emite y cuándo

Al confirmarse el pago, **en la misma transacción** se crea la solicitud fiscal (`enqueueInvoiceForOrder`, idempotente por pedido). Si el comercio aún no tiene un emisor **verificado** con conexión fiscal activa, queda `ON_HOLD` (nunca se emite con el RUC de otro). La verificación del RUC la hace un administrador con evidencia (`billing:manage`); el formato válido no implica habilitación. Al verificar se crean la conexión y **las series propias del RUC** (F001, B001, FC01, BC01).

Tipo de documento: RUC del comprador → **factura**; DNI/CE → boleta nominativa; sin datos → boleta a «CLIENTES VARIOS». Un pedido por encima de **S/ 700** sin documento de identidad se bloquea en el checkout (umbral a validar con contador).

### 3. Emisión asíncrona en el worker (fuera de la petición HTTP)

`processPendingInvoices` (ciclo cada 10 s):

1. **Promueve** lo que ya puede emitirse (emisor verificado; nota con original numerado).
2. **Numera una sola vez** en una transacción que se confirma **antes** de contactar al proveedor (`UPDATE … RETURNING` sobre `InvoiceSeries`, con `FOR UPDATE SKIP LOCKED` en el comprobante): ciclos concurrentes no duplican ni dejan huecos.
3. **Llama al proveedor** con timeout. Tras un intento previo que pudo haber llegado, **consulta por idempotencia (`lookup`) antes de reemitir**; el timeout nunca repite ni reasigna el número (backoff exponencial, tope 1 h).
4. **Registra** estado, `externalId`, archivos con SHA-256 y `FiscalEvent`; encola `InvoiceIssued` (correo al comprador).

Un **rechazo u observación NO toca el pago ni el pedido**: queda en la cola del backoffice con su causa. El reintento del administrador (`billing:manage`, idempotente) conserva serie y número; un comprobante ya emitido no se reintenta (se corrige con una nota de crédito).

### 4. Proveedores

- **`FakeFiscalProvider`** (solo DEV/TEST): devuelve `SIMULATED` —**nunca `ACCEPTED`**— y un XML que se declara simulado; los archivos y la UI lo marcan «SIMULADO».
- **`PseApiFiscalProvider`**: puerto listo, **NO implementado**. Mientras no haya convenio y credenciales por emisor, los comprobantes quedan pendientes con un error claro y nada se marca como emitido. La API de producción ya rechaza `FISCAL_PROVIDER=fake`.
- `ExternalFiscalRecordProvider` (registro de comprobantes emitidos fuera) y `SunatDirectFiscalProvider`: **pendientes**.

Los archivos se guardan en la BD (`bytea`, tamaño pequeño) para que API y worker no dependan de S3; las descargas validan al dueño (comprador del pedido, comercio emisor o backoffice con permiso), responden `attachment` + `nosniff` + `no-store` y devuelven 404 si el archivo no existe (no se inventa un PDF).

### 5. Notas de crédito por reembolso

Cada reembolso crea una **nota de crédito** (`enqueueCreditNoteForRefund`, idempotente por reembolso) ligada al comprobante original, con el **mismo emisor**, serie `FC01`/`BC01` según el original y motivo `06` (total) o `07` (parcial; a validar). Si el original aún no está emitido, la nota espera `ON_HOLD`. El original se conserva intacto (invariante 11). **Límite:** la nota es de **una sola línea por el importe devuelto** (no detalla ítems).

### 6. Seguimiento de despachos

`ShipmentEvent` append-only registrado por el vendedor (en tránsito, en reparto, entrega fallida, nota) solo con el pedido despachado; el comprador ve una línea de tiempo (salida + novedades + entrega). El backoffice tiene `/shipments` con el indicador **«con retraso»** (pagado y sin despachar tras 3 días) y una alerta en el dashboard.

### 7. Devoluciones

`Return` → `REQUESTED → APPROVED | REJECTED | CANCELED → RECEIVED → REFUNDED | CLOSED`, con eventos append-only y actor. Reglas: solo pedidos **entregados** y dentro de **7 días** desde la entrega (política a validar con negocio/asesoría); nunca se devuelve más de lo comprado (bloqueo del pedido + conteo de unidades comprometidas: solicitudes simultáneas por la misma unidad → una sola prospera); el pedido y el comprobante históricos **no cambian**. El vendedor aprueba/rechaza (motivo obligatorio) y **recibe**; solo las líneas que marca `restock` vuelven al inventario (movimiento `RETURN` al almacén de la venta, idempotente). El operador (`returns:manage`) puede decidir solicitudes (disputas). El **reembolso** sigue siendo de Finanzas (`payments:refund`): ligado a la devolución exige estado `RECEIVED`, se limita al valor de lo devuelto, genera la nota de crédito y deja la devolución en `REFUNDED`.

### 8. Permisos

Plataforma: `billing:read/manage`, `shipments:read`, `returns:read/manage`. Comercio: `billing:read` (propietario y gerente), `returns:manage` (propietario, gerente y personal de bodega).

## Consecuencias

- El pago es independiente de la facturación: un fallo fiscal nunca revierte dinero ni stock.
- Sin emisor verificado el comercio puede vender, pero sus comprobantes esperan; el dashboard del admin cuenta los comprobantes rechazados o con error.

## Pendiente / límites

- **PSE real**: convenio, credenciales por emisor, UBL/firma, CDR real y pruebas de interoperabilidad. Hasta entonces **ningún comprobante es válido ante SUNAT**.
- **Comisión de la plataforma como servicio propio** (`CommissionCharge`: factura del operador al vendedor): no implementada.
- Validar con contador: tipo de comprobante por régimen, umbral de S/ 700, exoneraciones, catálogo de motivos de nota, detracciones/percepciones y retención documental.
- Nota de crédito por ítem; PDF/representación impresa; envío del comprobante por correo con adjuntos (hoy se avisa y se descarga desde la cuenta).
- Etiquetas y tracking automático con transportistas; devolución con logística inversa; compensación automática de stock en cancelaciones de pedidos ya pagados.
