import { createSign, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { IdTokenError, verifyIdToken } from './id-token.js';
import { safeReturnTo } from './oidc.service.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwks = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }] };
const other = generateKeyPairSync('rsa', { modulusLength: 2048 });

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
function sign(
  payload: Record<string, unknown>,
  opts: { alg?: string; kid?: string; key?: typeof privateKey } = {},
) {
  const head = b64({ alg: opts.alg ?? 'RS256', kid: opts.kid ?? 'k1', typ: 'JWT' });
  const body = b64(payload);
  const sig = createSign('RSA-SHA256')
    .update(`${head}.${body}`)
    .sign(opts.key ?? privateKey)
    .toString('base64url');
  return `${head}.${body}.${sig}`;
}

const NOW = 1_800_000_000;
const good = {
  iss: 'https://accounts.google.com',
  aud: 'cliente-123',
  exp: NOW + 600,
  nonce: 'n1',
  sub: '1099',
  email: 'rosa@example.test',
  email_verified: true,
  name: 'Rosa',
};
const expected = { audience: 'cliente-123', nonce: 'n1', now: NOW };

describe('verifyIdToken', () => {
  it('acepta un token válido y devuelve el perfil', () => {
    expect(verifyIdToken(sign(good), jwks, expected)).toEqual({
      sub: '1099',
      email: 'rosa@example.test',
      emailVerified: true,
      name: 'Rosa',
    });
    expect(
      verifyIdToken(
        sign({ ...good, iss: 'accounts.google.com', email_verified: 'true' }),
        jwks,
        expected,
      ).emailVerified,
    ).toBe(true);
  });

  it('rechaza firma ajena, algoritmo none/HS256, clave desconocida y cuerpo alterado', () => {
    expect(() => verifyIdToken(sign(good, { key: other.privateKey }), jwks, expected)).toThrow(
      'Firma inválida',
    );
    expect(() => verifyIdToken(sign(good, { alg: 'none' }), jwks, expected)).toThrow(
      'Algoritmo no permitido',
    );
    expect(() => verifyIdToken(sign(good, { alg: 'HS256' }), jwks, expected)).toThrow(
      'Algoritmo no permitido',
    );
    expect(() => verifyIdToken(sign(good, { kid: 'zzz' }), jwks, expected)).toThrow(
      'Clave de firma desconocida',
    );
    const [h, , s] = sign(good).split('.');
    const tampered = `${h}.${b64({ ...good, email: 'otro@example.test' })}.${s}`;
    expect(() => verifyIdToken(tampered, jwks, expected)).toThrow(IdTokenError);
  });

  it('rechaza emisor, audiencia, vencimiento y nonce incorrectos', () => {
    const bad = (over: Record<string, unknown>) => () =>
      verifyIdToken(sign({ ...good, ...over }), jwks, expected);
    expect(bad({ iss: 'https://evil.test' })).toThrow('Emisor inválido');
    expect(bad({ aud: 'otro-cliente' })).toThrow('Audiencia inválida');
    expect(bad({ exp: NOW - 1 })).toThrow('Token vencido');
    expect(bad({ nonce: 'otro' })).toThrow('Nonce inválido');
    expect(bad({ sub: '' })).toThrow('Sin sujeto');
    expect(bad({ email: undefined })).toThrow('Sin correo');
    expect(() => verifyIdToken('a.b', jwks, expected)).toThrow('Formato de token inválido');
  });

  it('no da por verificado un correo que Google no confirmó', () => {
    expect(
      verifyIdToken(sign({ ...good, email_verified: false }), jwks, expected).emailVerified,
    ).toBe(false);
    expect(
      verifyIdToken(sign({ ...good, email_verified: undefined }), jwks, expected).emailVerified,
    ).toBe(false);
  });
});

describe('safeReturnTo', () => {
  it('solo admite rutas internas', () => {
    expect(safeReturnTo('/cuenta/pedidos', 'STOREFRONT')).toBe('/cuenta/pedidos');
    expect(safeReturnTo('/settings/store?x=1', 'SELLER')).toBe('/settings/store?x=1');
    for (const evil of [
      'https://evil.test',
      '//evil.test',
      '/\\evil.test',
      'cuenta',
      '',
      undefined,
    ]) {
      expect(safeReturnTo(evil, 'STOREFRONT')).toBe('/cuenta');
      expect(safeReturnTo(evil, 'SELLER')).toBe('/dashboard');
    }
    expect(safeReturnTo('/a\nb', 'STOREFRONT')).toBe('/cuenta');
    expect(safeReturnTo(`/${'a'.repeat(300)}`, 'STOREFRONT')).toBe('/cuenta');
  });
});
