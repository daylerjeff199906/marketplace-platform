import { describe, expect, it } from 'vitest';
import {
  MerchantPermission,
  PlatformPermission,
  canTransition,
  merchantCanPublish,
  merchantCanSell,
  merchantRoleHas,
  platformRoleHas,
} from './index.js';

describe('merchant state machine', () => {
  it('solo permite enviar desde DRAFT o NEEDS_INFO', () => {
    expect(canTransition('DRAFT', 'submit')).toBe(true);
    expect(canTransition('NEEDS_INFO', 'submit')).toBe(true);
    expect(canTransition('APPROVED', 'submit')).toBe(false);
    expect(canTransition('REJECTED', 'submit')).toBe(false);
  });
  it('aprobar solo desde IN_REVIEW', () => {
    expect(canTransition('IN_REVIEW', 'approve')).toBe(true);
    expect(canTransition('DRAFT', 'approve')).toBe(false);
    expect(canTransition('SUSPENDED', 'approve')).toBe(false);
  });
  it('solo APPROVED puede publicar', () => {
    for (const s of ['DRAFT', 'IN_REVIEW', 'NEEDS_INFO', 'SUSPENDED', 'REJECTED'] as const) {
      expect(merchantCanPublish(s)).toBe(false);
    }
    expect(merchantCanPublish('APPROVED')).toBe(true);
  });
});

describe('vender exige aprobación y verificación', () => {
  it('un comercio aprobado sin verificar muestra catálogo pero no vende', () => {
    const base = {
      type: 'THIRD_PARTY',
      status: 'APPROVED',
      verificationLevel: 'UNVERIFIED',
    } as const;
    expect(merchantCanSell(base)).toBe(false);
    expect(merchantCanSell({ ...base, verificationLevel: 'IDENTITY_VERIFIED' })).toBe(true);
    expect(merchantCanSell({ ...base, verificationLevel: 'BUSINESS_VERIFIED' })).toBe(true);
  });
  it('verificado pero no aprobado tampoco vende; la plataforma siempre vende si está aprobada', () => {
    for (const status of ['DRAFT', 'IN_REVIEW', 'NEEDS_INFO', 'SUSPENDED', 'REJECTED'] as const) {
      expect(
        merchantCanSell({ type: 'THIRD_PARTY', status, verificationLevel: 'BUSINESS_VERIFIED' }),
      ).toBe(false);
    }
    expect(
      merchantCanSell({ type: 'PLATFORM', status: 'APPROVED', verificationLevel: 'UNVERIFIED' }),
    ).toBe(true);
  });
});

describe('permisos', () => {
  it('READ_ONLY no puede revisar comercios', () => {
    expect(platformRoleHas('READ_ONLY', PlatformPermission.MERCHANTS_REVIEW)).toBe(false);
    expect(platformRoleHas('OPERATIONS_ADMIN', PlatformPermission.MERCHANTS_REVIEW)).toBe(true);
    expect(platformRoleHas(null, PlatformPermission.DASHBOARD_READ)).toBe(false);
  });
  it('STAFF y MANAGER no actualizan datos fiscales', () => {
    expect(merchantRoleHas('STAFF', MerchantPermission.TAX_UPDATE)).toBe(false);
    expect(merchantRoleHas('MANAGER', MerchantPermission.TAX_UPDATE)).toBe(false);
    expect(merchantRoleHas('OWNER', MerchantPermission.TAX_UPDATE)).toBe(true);
  });
});
