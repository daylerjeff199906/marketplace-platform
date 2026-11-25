import { describe, expect, it } from 'vitest';
import {
  CATALOG_LIMITS,
  LISTING_TRANSITIONS,
  PRODUCT_TRANSITIONS,
  canTransitionListing,
  canTransitionProduct,
  describeAttributes,
  formatMinor,
  parseSolesToMinor,
  publicAvailability,
  slugify,
  variantKeyOf,
} from './catalog.js';
import { MERCHANT_ROLE_PERMISSIONS, PLATFORM_ROLE_PERMISSIONS } from './permissions.js';

describe('dinero en unidad mínima (sin floats)', () => {
  it('formatea céntimos con separador de miles', () => {
    expect(formatMinor('0')).toBe('S/ 0,00');
    expect(formatMinor('5')).toBe('S/ 0,05');
    expect(formatMinor('19990')).toBe('S/ 199,90');
    expect(formatMinor(100_000_000n)).toBe('S/ 1 000 000,00');
    expect(formatMinor('-250')).toBe('-S/ 2,50');
  });
  it('convierte texto de personas a céntimos exactos', () => {
    expect(parseSolesToMinor('12,50')).toBe('1250');
    expect(parseSolesToMinor('12.5')).toBe('1250');
    expect(parseSolesToMinor(' 1 299,99 ')).toBe('129999');
    expect(parseSolesToMinor('0,10')).toBe('10');
    expect(parseSolesToMinor('7')).toBe('700');
    // 0.1 + 0.2 no se desvía: no se usa aritmética de coma flotante
    expect(parseSolesToMinor('0,30')).toBe('30');
  });
  it('rechaza importes inválidos', () => {
    for (const bad of ['', 'abc', '-5', '1,234', '12.345', '1e3', '1.000.000,00', '1234567890']) {
      expect(parseSolesToMinor(bad), bad).toBeNull();
    }
  });
});

describe('claves de variante', () => {
  it('son independientes del orden y de mayúsculas', () => {
    expect(variantKeyOf({ Talla: 'M', Color: 'Rojo' })).toBe('color=rojo|talla=m');
    expect(variantKeyOf({ color: ' rojo ', TALLA: 'm' })).toBe('color=rojo|talla=m');
  });
  it('una ficha sin atributos usa la clave "default"', () => {
    expect(variantKeyOf({})).toBe('default');
    expect(variantKeyOf({ color: '' })).toBe('default');
    expect(describeAttributes({})).toBe('Única');
    expect(describeAttributes({ talla: 'M' })).toBe('talla: M');
  });
});

describe('slugify', () => {
  it('quita tildes y símbolos', () => {
    expect(slugify('Audífonos Bluetooth Ñandú 2.0')).toBe('audifonos-bluetooth-nandu-2-0');
    expect(slugify('  --Hola   Mundo--  ')).toBe('hola-mundo');
    expect(slugify('¡¡¡')).toBe('');
  });
  it('respeta el máximo sin dejar guion final', () => {
    expect(slugify('a'.repeat(80), 60)).toHaveLength(60);
    expect(slugify('palabra '.repeat(20), 20).endsWith('-')).toBe(false);
  });
});

describe('máquinas de estado', () => {
  it('la ficha aprobada solo vuelve a moderación o se archiva', () => {
    expect(canTransitionProduct('APPROVED', 'PENDING_REVIEW')).toBe(true);
    expect(canTransitionProduct('APPROVED', 'ARCHIVED')).toBe(true);
    expect(canTransitionProduct('APPROVED', 'REJECTED')).toBe(false);
    expect(canTransitionProduct('DRAFT', 'APPROVED')).toBe(false); // nunca se salta la moderación
    expect(PRODUCT_TRANSITIONS.ARCHIVED).toEqual([]); // estado terminal
  });
  it('una oferta solo llega a ACTIVE por moderación o al reanudar una pausa', () => {
    expect(canTransitionListing('DRAFT', 'ACTIVE')).toBe(false);
    expect(canTransitionListing('REJECTED', 'ACTIVE')).toBe(false);
    expect(canTransitionListing('PENDING_REVIEW', 'ACTIVE')).toBe(true);
    expect(canTransitionListing('PAUSED', 'ACTIVE')).toBe(true);
    expect(canTransitionListing('ACTIVE', 'PAUSED')).toBe(true);
    // todo origen conocido está definido
    expect(Object.keys(LISTING_TRANSITIONS)).toHaveLength(5);
  });
});

describe('disponibilidad pública', () => {
  it('no expone el stock exacto salvo quedan pocas unidades', () => {
    expect(publicAvailability(0)).toBe('OUT_OF_STOCK');
    expect(publicAvailability(-3)).toBe('OUT_OF_STOCK');
    expect(publicAvailability(1)).toBe('LOW_STOCK');
    expect(publicAvailability(CATALOG_LIMITS.lowStockThreshold)).toBe('LOW_STOCK');
    expect(publicAvailability(CATALOG_LIMITS.lowStockThreshold + 1)).toBe('IN_STOCK');
  });
});

describe('permisos de catálogo', () => {
  it('el personal opera stock pero no crea fichas ni almacenes', () => {
    const staff = MERCHANT_ROLE_PERMISSIONS.STAFF;
    expect(staff).toContain('inventory:write');
    expect(staff).not.toContain('catalog:write');
    expect(staff).not.toContain('warehouse:manage');
    expect(MERCHANT_ROLE_PERMISSIONS.MANAGER).toContain('catalog:write');
  });
  it('solo moderadores y operaciones moderan; solo lectura no', () => {
    expect(PLATFORM_ROLE_PERMISSIONS.CATALOG_MODERATOR).toContain('catalog:moderate');
    expect(PLATFORM_ROLE_PERMISSIONS.OPERATIONS_ADMIN).toContain('catalog:moderate');
    expect(PLATFORM_ROLE_PERMISSIONS.READ_ONLY).toContain('catalog:read');
    expect(PLATFORM_ROLE_PERMISSIONS.READ_ONLY).not.toContain('catalog:moderate');
    expect(PLATFORM_ROLE_PERMISSIONS.FINANCE_ADMIN).not.toContain('catalog:moderate');
  });
});
