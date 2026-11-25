# 08 — Motor de pagos y comisiones reemplazable

## Contexto peruano verificado

- Mercado Pago documenta **Split de Pagos 1:1** para marketplace, con **OAuth por vendedor** y Checkout Pro / Checkout API (también otras alternativas según documentación).
- En Split 1:1, debe usarse el access token OAuth del seller; la comisión del marketplace se envía por `marketplace_fee` (Checkout Pro) o `application_fee` (Checkout API). Las reglas exactas de retención de fees y reembolsos las fija el proveedor.
- **1:N no se presupone disponible:** su acceso comercial está restringido. Para el MVP, cobrar por vendedor/subpedido.
- Verificar habilitación específica, requisitos KYC, métodos de pago y comisiones vigentes antes de activar producción.

Fuentes: https://www.mercadopago.com.pe/developers/es/docs/split-payments/split-1-1/integration-configuration/integrate-marketplace
https://www.mercadopago.com.pe/developers/es/docs/split-payments/split-1-1/prerequisites

## Puerto del proveedor

```ts
export type Currency = 'PEN';
export interface CreateChargeInput {
  sellerOrderId: string;
  merchantId: string;
  amountMinor: bigint;
  marketplaceFeeMinor: bigint;
  currency: Currency;
  idempotencyKey: string;
  successUrl: string;
  failureUrl: string;
}
export interface ChargeResult {
  provider: string;
  externalChargeId: string;
  state: 'CREATED' | 'PENDING' | 'APPROVED' | 'FAILED';
  redirectUrl?: string;
}
export interface PaymentProvider {
  createCharge(input: CreateChargeInput): Promise<ChargeResult>;
  getCharge(externalChargeId: string, merchantId: string): Promise<ChargeResult>;
  refund(externalChargeId: string, amountMinor: bigint, idempotencyKey: string): Promise<ChargeResult>;
  validateWebhook(rawBody: Buffer, headers: Record<string, string>): Promise<{ valid: boolean; eventId?: string; externalId?: string }>;
}
```

**Atención:** esta es una interfaz INTERNA. Convertir céntimos a decimal por proveedor con biblioteca decimal, validar límites y redondeos. Los nombres/formatos externos se implementan según SDK/API vigente, no copiar este contrato a HTTP de Mercado Pago directamente.

## Adaptadores

- `FakePaymentProvider`: solo DEV/TEST, UI identificada `MODO PRUEBA`, sin transacciones reales; bloqueado por configuración en producción.
- `MercadoPagoProvider`: MVP real. Implementa autorización OAuth sellers, almacenamiento cifrado de token+refresh en secreto seguro, refresh/expiry, creación de preferencia/pago, webhook `x-signature` validado, consulta externa y refunds.
- `CulqiProvider`: futuro, tras verificar compatibilidad comercial de cobro por seller/split en Perú; no asumir que el mismo flujo 1:1 de MP se traslada directamente.

## Separación de responsabilidades

- `Checkout`: experiencia comercial agrupada.
- `SellerOrder`: venta un merchant.
- `PaymentIntent`: solicitud local a proveedor; amount/currency previstos, idempotency key.
- `PaymentTransaction`: resultado confirmado, external ID, proveedor, comisión proveedor y horarios.
- `Commission`: fee del operador calculado a partir de regla versionada.
- `LedgerJournal/Entry`: registro inmutable de movimientos económicos; asientos balanceados.
- `Settlement`: resumen y evidencia de liquidación cuando proveedor lo confirma; no alterar ledger previo.
- `Refund`: devolución parcial/total, posibilidad de falla y compensación.

## Comisión

- Reglas por global/merchant/categoría, precedencia explícita, vigencia (`validFrom/validTo`), tasa expresada en `basis points` y/o fee fijo.
- Ejemplo hipotético: venta S/ 100, comisión contractual 10% -> fee marketplace S/ 10 **antes** de tratar comisiones de proveedor, tributos y retenciones; NO prometer que seller recibirá S/ 90.
- Congelar regla/base/fee en snapshot transaccional al confirmar pedido.
- Comisión sobre venta propia = 0 salvo regla interna contable explícita, separada de intermediación.

## Máquina de estados

`INTENT: CREATED -> REDIRECTED/PENDING -> APPROVED | FAILED | CANCELED; APPROVED -> PARTIALLY_REFUNDED | REFUNDED | CHARGEBACK`.
- No permitir transición de FAILED a APPROVED sin nueva confirmación externa real.
- Webhook duplicado o recibido fuera de orden: recuperar estado en proveedor, usar transacción y evento deduplicado.
- Webhook tardío de pago aprobado contra reserva expirada: crear caso de conciliación y política compensatoria, **nunca** entregar automáticamente sin stock.

## OAuth vendedores

1. Admin/merchant configura aplicación de marketplace y URL exacta redirect HTTPS.
2. Seller hace clic `Conectar Mercado Pago` en seller settings; generar state firmado/almacenado y asociarlo a sesión+merchant.
3. OAuth callback valida state, scope, identidad y pertenencia; guarda tokens cifrados fuera de logs.
4. Mostrar cuenta conectada/pendiente/expirada/revocada sin exponer secretos.
5. Reconectar/suspender al cambiar titular/merchant, preservar órdenes anteriores.

## Confirmación por webhook

1. Recibir raw body + cabeceras.
2. Validar firma con algoritmo oficial vigente, identidad de proveedor, IP u otras medidas recomendadas (firma es obligatoria si disponible).
3. Insertar inbox con `UNIQUE(provider, account, eventId)`.
4. Consultar pago en API autenticada, cotejar externalId, merchant, order, currency, amount, estado.
5. Registrar transacción y evento outbox en una transacción; confirmar orden y consumir reserva exactamente una vez.
6. Responder estado HTTP pronto, procesar trabajos pesados en worker.

## Matriz de pruebas de pagos

- Aprobado; rechazado; expirado; refund parcial/total; chargeback; timeout createCharge; webhook duplicado; evento fuera de orden; callback manipulado; OAuth state inválido; merchant token revocado; datos moneda/monto incorrectos; merchant A usa token B; carrito con dos seller orders, uno pagado otro rechazado; reintento sin doble cobro; conciliación manual/automática.
