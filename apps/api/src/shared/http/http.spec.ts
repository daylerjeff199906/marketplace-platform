import { describe, expect, it } from 'vitest';
import { z } from '@marketplace/validators';
import { COOKIE_NAMES, parseCookie, resolveAudience } from './audience.js';
import { ZodPipe } from './zod.pipe.js';
import { AppError } from './app-error.js';
import { paginated } from './pagination.js';

const req = (path: string, headers: Record<string, string> = {}) => ({ path, headers });

describe('resolveAudience', () => {
  it('las rutas /admin y /seller fijan la audiencia aunque el cliente declare otra', () => {
    expect(resolveAudience(req('/api/v1/admin/merchants', { 'x-client-app': 'storefront' }))).toBe(
      'ADMIN',
    );
    expect(resolveAudience(req('/api/v1/seller/dashboard', { 'x-client-app': 'admin' }))).toBe(
      'SELLER',
    );
  });
  it('el resto usa X-Client-App y por defecto tienda', () => {
    expect(resolveAudience(req('/api/v1/me', { 'x-client-app': 'seller' }))).toBe('SELLER');
    expect(resolveAudience(req('/api/v1/me', { 'x-client-app': 'desconocida' }))).toBe(
      'STOREFRONT',
    );
    expect(resolveAudience(req('/api/v1/me'))).toBe('STOREFRONT');
  });
});

describe('parseCookie', () => {
  it('lee la cookie por nombre', () => {
    expect(parseCookie(`a=1; ${COOKIE_NAMES.ADMIN}=tok-en_123; b=2`, COOKIE_NAMES.ADMIN)).toBe(
      'tok-en_123',
    );
    expect(parseCookie('a=1', COOKIE_NAMES.ADMIN)).toBeUndefined();
    expect(parseCookie(undefined, 'x')).toBeUndefined();
  });
});

describe('ZodPipe', () => {
  const pipe = new ZodPipe(z.object({ name: z.string().min(2) }));
  it('descarta claves desconocidas (merchantId, role, status)', () => {
    expect(pipe.transform({ name: 'Ana', merchantId: 'x', role: 'OWNER' })).toEqual({
      name: 'Ana',
    });
  });
  it('devuelve errores por campo con código VALIDATION_FAILED', () => {
    try {
      pipe.transform({ name: 'A' });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe('VALIDATION_FAILED');
      expect(
        ((e as AppError).details as { fields: Record<string, string[]> }).fields.name,
      ).toBeDefined();
    }
  });
});

describe('paginated', () => {
  it('calcula totalPages con mínimo 1', () => {
    expect(paginated([], 1, 20, 0).meta.totalPages).toBe(1);
    expect(paginated([], 1, 20, 41).meta.totalPages).toBe(3);
  });
});
