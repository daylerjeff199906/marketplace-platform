import { ErrorCode } from '@marketplace/contracts';
import { AppError } from '../../../shared/http/app-error.js';
import type { OAuthCapableProvider, PaymentProvider } from './payment-provider.js';

function disabled(): never {
  throw new AppError(
    ErrorCode.SALES_DISABLED,
    'Los cobros en línea aún no están habilitados.',
    409,
  );
}

/**
 * Modo vitrina (`PAYMENT_PROVIDER=none`): no hay cobros y cualquier intento de usar el proveedor falla con
 * SALES_DISABLED. Es una clase con métodos explícitos y no un Proxy: un Proxy que responde a cualquier propiedad
 * también responde a `then`, Nest lo toma por una promesa y la API no llega a arrancar.
 */
export class DisabledPaymentProvider implements PaymentProvider, OAuthCapableProvider {
  readonly name = 'fake';
  readonly simulated = false;
  readonly createCharge = disabled;
  readonly getCharge = disabled;
  readonly refund = disabled;
  readonly validateWebhook = disabled;
  readonly authorizationUrl = disabled;
  readonly exchangeCode = disabled;
  readonly refreshToken = disabled;
}
