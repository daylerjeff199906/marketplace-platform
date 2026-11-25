import { describe, expect, it } from 'vitest';
import {
  identityDocSchema,
  isValidRucFormat,
  maskIdentityDoc,
  maskRuc,
  normalizeEmail,
  registerSchema,
  taxProfileSchema,
  updateMerchantSchema,
} from './index.js';

describe('RUC (solo formato)', () => {
  it('acepta un RUC con dígito verificador correcto', () => {
    expect(isValidRucFormat('20131312955')).toBe(true);
  });
  it('rechaza dígito verificador incorrecto, longitud y prefijo', () => {
    expect(isValidRucFormat('20131312956')).toBe(false);
    expect(isValidRucFormat('2013131295')).toBe(false);
    expect(isValidRucFormat('99131312955')).toBe(false);
    expect(isValidRucFormat('abcdefghijk')).toBe(false);
  });
  it('enmascara el RUC', () => {
    expect(maskRuc('20131312955')).toBe('20*******55');
  });
});

describe('esquemas', () => {
  it('normaliza correos', () => {
    expect(normalizeEmail('  Ana@Example.TEST ')).toBe('ana@example.test');
  });
  it('registro exige contraseña de 10+ caracteres', () => {
    const r = registerSchema.safeParse({
      email: 'a@example.test',
      password: 'corta',
      displayName: 'Ana',
    });
    expect(r.success).toBe(false);
  });
  it('registro no permite audiencia ADMIN', () => {
    const r = registerSchema.safeParse({
      email: 'a@example.test',
      password: 'una-clave-larga-1',
      displayName: 'Ana',
      audience: 'ADMIN',
    });
    expect(r.success).toBe(false);
  });
  it('perfil fiscal rechaza RUC inválido', () => {
    const r = taxProfileSchema.safeParse({
      ruc: '12345678901',
      legalName: 'Empresa SAC',
      fiscalAddress: 'Av. Siempre Viva 123',
      ubigeo: '150101',
    });
    expect(r.success).toBe(false);
  });
  it('actualización de merchant ignora campos desconocidos como merchantId/status', () => {
    const r = updateMerchantSchema.parse({ name: 'Nueva', status: 'APPROVED', merchantId: 'x' });
    expect(r).toEqual({ name: 'Nueva' });
  });
});

describe('documento de identidad opcional', () => {
  it('valida el formato por tipo (no la existencia real)', () => {
    expect(identityDocSchema.safeParse({ type: 'DNI', number: '12345678' }).success).toBe(true);
    expect(identityDocSchema.safeParse({ type: 'DNI', number: '1234567' }).success).toBe(false);
    expect(identityDocSchema.safeParse({ type: 'DNI', number: '1234567a' }).success).toBe(false);
    expect(identityDocSchema.safeParse({ type: 'CE', number: '001234567' }).success).toBe(true);
    expect(identityDocSchema.safeParse({ type: 'CE', number: '123' }).success).toBe(false);
    expect(identityDocSchema.safeParse({ type: 'RUC', number: '20100070970' }).success).toBe(true);
    expect(identityDocSchema.safeParse({ type: 'RUC', number: '20100070971' }).success).toBe(false);
    expect(identityDocSchema.safeParse({ type: 'PASAPORTE', number: '12345678' }).success).toBe(
      false,
    );
  });
  it('normaliza el CE a mayúsculas y recorta espacios', () => {
    expect(identityDocSchema.parse({ type: 'CE', number: ' abc123456 ' })).toEqual({
      type: 'CE',
      number: 'ABC123456',
    });
  });
  it('enmascara dejando solo los extremos', () => {
    expect(maskIdentityDoc('12345678')).toBe('12****78');
    expect(maskIdentityDoc('123')).toBe('***');
  });
});
