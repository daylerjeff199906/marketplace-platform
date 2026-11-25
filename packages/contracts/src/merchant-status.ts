import { MerchantStatus, type MerchantType, type VerificationLevel } from './enums.js';

export type MerchantAction =
  'submit' | 'approve' | 'request_changes' | 'reject' | 'suspend' | 'reactivate';

/** Máquina de estados de Merchant (docs/02_BUSINESS_LOGIC.md). */
export const MERCHANT_TRANSITIONS: Record<
  MerchantAction,
  { from: readonly MerchantStatus[]; to: MerchantStatus; reasonRequired: boolean }
> = {
  submit: { from: ['DRAFT', 'NEEDS_INFO'], to: 'IN_REVIEW', reasonRequired: false },
  approve: { from: ['IN_REVIEW'], to: 'APPROVED', reasonRequired: false },
  request_changes: { from: ['IN_REVIEW'], to: 'NEEDS_INFO', reasonRequired: true },
  reject: { from: ['IN_REVIEW'], to: 'REJECTED', reasonRequired: true },
  suspend: { from: ['APPROVED'], to: 'SUSPENDED', reasonRequired: true },
  reactivate: { from: ['SUSPENDED'], to: 'APPROVED', reasonRequired: true },
};

export function canTransition(from: MerchantStatus, action: MerchantAction): boolean {
  return MERCHANT_TRANSITIONS[action].from.includes(from);
}

/** Solo un merchant aprobado puede publicar ofertas visibles y recibir pagos productivos. */
export function merchantCanPublish(status: MerchantStatus): boolean {
  return status === MerchantStatus.APPROVED;
}

/**
 * Vender (que un comprador pueda comprar la oferta) exige comercio aprobado y verificado. Un comercio aprobado pero
 * sin verificar puede armar y mostrar su catálogo, no recibir pedidos. La plataforma (tienda propia) siempre vende.
 */
export function merchantCanSell(m: {
  type: MerchantType;
  status: MerchantStatus;
  verificationLevel: VerificationLevel;
}): boolean {
  if (m.status !== MerchantStatus.APPROVED) return false;
  return m.type === 'PLATFORM' || m.verificationLevel !== 'UNVERIFIED';
}

/** El vendedor solo edita su ficha mientras no esté en revisión/aprobado/rechazado. */
export function merchantProfileEditable(status: MerchantStatus): boolean {
  return status === MerchantStatus.DRAFT || status === MerchantStatus.NEEDS_INFO;
}
