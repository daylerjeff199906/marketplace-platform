import { describe, expect, it } from 'vitest';
import {
  ORDER_FULFILLABLE_STATUSES,
  PERU_DEPARTMENTS,
  SELLER_ORDER_TRANSITIONS,
  canTransitionOrder,
  departmentOfUbigeo,
  includedIgvMinor,
} from './orders.js';
import { MERCHANT_ROLE_PERMISSIONS, PLATFORM_ROLE_PERMISSIONS } from './permissions.js';

describe('IGV contenido (BigInt, half-up)', () => {
  it('descompone importes con IGV incluido sin floats', () => {
    expect(includedIgvMinor(11800n)).toBe(1800n);
    expect(includedIgvMinor(100n)).toBe(15n);
    expect(includedIgvMinor(21500n)).toBe(3280n);
    expect(includedIgvMinor(0n)).toBe(0n);
  });
  it('base + IGV reconstruye el total y el IGV nunca supera el total', () => {
    for (const total of [1n, 99n, 1000n, 12345n, 999_999_999_999n]) {
      const igv = includedIgvMinor(total);
      expect(igv >= 0n && igv <= total).toBe(true);
      // la base imponible es total − IGV; con 18 % debe cuadrar a ±1 céntimo del redondeo
      const base = total - igv;
      expect(base * 118n - total * 100n <= 59n && total * 100n - base * 118n <= 59n).toBe(true);
    }
  });
});

describe('ciclo del pedido por vendedor', () => {
  it('no se puede preparar, despachar ni entregar sin pago confirmado', () => {
    expect(canTransitionOrder('PENDING_PAYMENT', 'PREPARING')).toBe(false);
    expect(canTransitionOrder('PENDING_PAYMENT', 'SHIPPED')).toBe(false);
    expect(canTransitionOrder('PENDING_PAYMENT', 'DELIVERED')).toBe(false);
    expect(canTransitionOrder('PENDING_PAYMENT', 'PAID')).toBe(true);
  });
  it('avanza en orden y los estados finales no tienen salida', () => {
    expect(canTransitionOrder('PAID', 'PREPARING')).toBe(true);
    expect(canTransitionOrder('PREPARING', 'SHIPPED')).toBe(true);
    expect(canTransitionOrder('SHIPPED', 'DELIVERED')).toBe(true);
    expect(canTransitionOrder('PAID', 'SHIPPED')).toBe(false);
    for (const final of ['DELIVERED', 'CANCELED', 'EXPIRED'] as const) {
      expect(SELLER_ORDER_TRANSITIONS[final]).toEqual([]);
    }
    // un pedido pagado no se cancela ni expira por esta vía (requiere reembolso: Fase 4)
    expect(canTransitionOrder('PAID', 'CANCELED')).toBe(false);
    expect(canTransitionOrder('PAID', 'EXPIRED')).toBe(false);
  });
  it('los datos de entrega solo se revelan al vendedor con el pedido cobrado', () => {
    expect(ORDER_FULFILLABLE_STATUSES).not.toContain('PENDING_PAYMENT');
    expect(ORDER_FULFILLABLE_STATUSES).not.toContain('CANCELED');
    expect(ORDER_FULFILLABLE_STATUSES).toContain('PAID');
  });
});

describe('geografía Perú', () => {
  it('extrae el departamento del ubigeo y conoce los 25', () => {
    expect(departmentOfUbigeo('150101')).toBe('15');
    expect(PERU_DEPARTMENTS['15']).toBe('Lima');
    expect(PERU_DEPARTMENTS['07']).toBe('Callao');
    expect(Object.keys(PERU_DEPARTMENTS)).toHaveLength(25);
  });
});

describe('permisos de pedidos', () => {
  it('el personal despacha pero no administra tarifas; el solo-lectura de admin consulta', () => {
    expect(MERCHANT_ROLE_PERMISSIONS.STAFF).toContain('orders:fulfill');
    expect(MERCHANT_ROLE_PERMISSIONS.STAFF).not.toContain('shipping:manage');
    expect(MERCHANT_ROLE_PERMISSIONS.MANAGER).toContain('shipping:manage');
    expect(PLATFORM_ROLE_PERMISSIONS.READ_ONLY).toContain('orders:read');
    expect(PLATFORM_ROLE_PERMISSIONS.CATALOG_MODERATOR).not.toContain('orders:read');
  });
});
