import { ErrorCode } from '@marketplace/contracts';
import type { AppConfig } from '../../config/app-config.js';
import { AppError } from './app-error.js';

/**
 * Modo vitrina (`SALES_MODE=catalog`): los comercios publican productos con precios y el comprador pide por WhatsApp;
 * el carrito, el checkout y el cobro en línea quedan deshabilitados EN EL SERVIDOR (no solo ocultos en pantalla).
 * Las compras en línea se activan más adelante con `SALES_MODE=online`, sin cambios de código.
 */
export function assertOnlineSales(config: Pick<AppConfig, 'SALES_MODE'>): void {
  if (config.SALES_MODE === 'catalog') {
    throw new AppError(
      ErrorCode.SALES_DISABLED,
      'Las compras en línea aún no están habilitadas. Escríbele al negocio por WhatsApp para hacer tu pedido.',
      409,
    );
  }
}
