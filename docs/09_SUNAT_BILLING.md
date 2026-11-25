# 09 — Facturación electrónica peruana modular

> Documento de ingeniería, no dictamen legal. Antes de operar, un contador/asesor tributario peruano debe validar contratos de intermediación, obligación de emisión, base imponible, IGV, comisiones, detracciones/percepciones y casos especiales.

## Hechos esenciales

- SUNAT permite emisión desde sistemas del contribuyente (SEE) y mediante PSE habilitados; el contribuyente debe estar habilitado y puede requerir autorizar al PSE.
- Un PSE presta servicios al **emisor**, y ese emisor es responsable por el contenido de su comprobante. Cada vendedor es un potencial emisor diferente; no compartir su RUC ni sus series con el operador.
- Datos fiscales de operación incluyen **emisor, receptor, tipo de comprobante, moneda, bases, tributos, series/correlativos y líneas**.
- Deben guardarse archivos XML, representación PDF cuando exista, CDR/respuesta, ID externo, estados e historial; no fabricar aceptación.

Fuentes oficiales:
- https://cpe.sunat.gob.pe/sistema_emision/see_contribuyente
- https://www.gob.pe/26399-proveedores-de-servicios-electronicos-pse
- https://www.gob.pe/institucion/sunat/pages/26398-sistema-de-emision-electronica-operador-de-servicios-electronicos-see-ose

## Matriz de emisores

| Operación | Responsable de venta | Emisor previsto (sujeto a contrato/contabilidad) | Origen técnico |
|---|---|---|---|
| Producto propio | Merchant PLATFORM | RUC del operador | `SellerOrder` plataforma |
| Producto tercero | Merchant THIRD_PARTY | RUC del merchant vendedor | `SellerOrder` tercero |
| Servicio de intermediación | Plataforma | RUC del operador para cobrar comisión al vendedor | `CommissionCharge` |
| Devolución/anulación | Emisor original | Nota o ajuste tributario legal correspondiente | `Refund` + original `Invoice` |

Si la plataforma cambia a revendedor o merchant of record, revisar *todo* este esquema jurídico, fiscal y de cobros antes de desplegar. No inferir régimen tributario por tipo de cuenta técnica.

## Modelo de datos

`MerchantTaxProfile` (RUC, razón social, domicilio fiscal, estado, régimen si corresponde), `FiscalConnection` (provider/secretRef/status), `InvoiceSeries` (issuer/type/serie/next), `Invoice` (issuer, type, series+number, recipient snapshot, sourceType/sourceId, status, externalId, issuedAt), `InvoiceItem`, `InvoiceAsset` XML/PDF/CDR, `FiscalEvent`.

- `RUC` valida estructura mínima y, antes de producción, estado/condición vía consulta pertinente o documentación presentada; no afirmar habilitación solo por regex.
- Las series/correlativos pertenecen a emisor. Proteger asignación concurrente en PostgreSQL; uniqueness y deduplicación por `sourceId`/`idempotencyKey`.
- Datos fiscalizados se guardan como snapshots, no reconstruir desde Customer o Merchant que pueden haber cambiado.

## Puerto fiscal

```ts
export interface FiscalIssueInput {
  issuerProfileId: string;
  sourceType: 'SELLER_ORDER' | 'COMMISSION_CHARGE';
  sourceId: string;
  documentType: 'FACTURA' | 'BOLETA' | 'NOTA_CREDITO' | 'NOTA_DEBITO';
  idempotencyKey: string;
}
export interface FiscalProvider {
  issue(input: FiscalIssueInput): Promise<{ externalId: string; status: 'PENDING' | 'ACCEPTED' | 'OBSERVED' | 'REJECTED' }>;
  getStatus(externalId: string, issuerProfileId: string): Promise<{ status: string; artifacts?: Record<string, string> }>;
  createCreditNote(originalExternalId: string, reasonCode: string, sourceId: string): Promise<{ externalId: string; status: string }>;
}
```

El puerto está simplificado; el adapter real debe construir detalles legales/tributarios y UBL requerido, validación del PSE, y condiciones específicas del documento. Nunca usar un método genérico `void` como reemplazo automático de notas/bajas legales.

## Implementaciones

- `FakeFiscalProvider`: pruebas DEV, genera estado `SIMULATED` visualmente diferenciable; jamás un PDF llamado 'SUNAT aceptado'.
- `PseApiFiscalProvider`: primera opción productiva, con credenciales por contribuyente, tenant-scope, autorización, sandbox PSE y manejo de CDR/archivos.
- `SunatDirectFiscalProvider`: posible futuro; requiere generación UBL, firma, conectividad y actualización de normas/validaciones.
- `ExternalFiscalRecordProvider`: registro trazable de comprobante emitido por tercero, con archivos y estado de verificación; no equivale a emisión propia.

## Flujo asíncrono de emisión

1. `SellerOrderPaid` crea solicitud fiscal `PENDING` con emitter y recipient determinados, o espera datos documentarios del cliente cuando corresponda.
2. Worker asigna número una sola vez con transacción; persiste documento y huella antes de contactar API.
3. Adapter envía; almacena `externalId`, XML/archivos/respuesta. Si hay timeout, consulta por identificador de idempotencia/serie+correlativo antes de reemitir.
4. Resultado `ACCEPTED` solo con respuesta auténtica; `OBSERVED/REJECTED` origina cola operativa con causa sin manipular pago.
5. Envío de comprobante al comprador mediante correo seguro o su área privada, con política de privacidad.
6. Devoluciones producen caso tributario de nota de crédito/débito según regla aplicable. Conservar original.

## UI y auditoría

- Merchant: configurar emisor autorizado, ver series, consultar documentos propios, descargar XML/PDF/CDR existentes, mostrar errores comprensibles.
- Admin: monitorear conexión por RUC, cola de errores, status, identificador, reporte, reintentos idempotentes, sin descargar certificados ni revelar claves.
- Auditoría: usuario, emisor, tipo, folio, request id, respuesta y archivo hash. Acceso protegido por permiso.

## No marcar como listo para producción hasta

- Tener convenio con PSE/solución SEE y pruebas reales de interoperabilidad por emisor habilitado.
- Validar tipos y causales de comprobante y notas con profesional tributario.
- Asegurar retención/conservación documental, seguridad y disponibilidad exigidas.
- Completar test: duplicación, error de SUNAT, timeout, serie concurrente, refund parcial, vendedor cambia RUC, fallos CDR, consulta de estado.
