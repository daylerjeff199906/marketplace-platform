import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SecretBox, apiEnvSchema, parseEnv } from './index.js';

const key = randomBytes(32).toString('base64');
const baseEnv = {
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/db',
  REDIS_URL: 'redis://127.0.0.1:6379',
  TOKEN_ENCRYPTION_KEY: key,
  S3_ACCESS_KEY: 'minio_dev',
  S3_SECRET_KEY: 'minio_dev_only',
};

describe('SecretBox', () => {
  it('cifra y descifra', () => {
    const box = new SecretBox(key);
    const enc = box.encrypt('token-secreto');
    expect(enc).not.toContain('token-secreto');
    expect(box.decrypt(enc)).toBe('token-secreto');
  });
  it('falla con clave distinta o payload alterado', () => {
    const enc = new SecretBox(key).encrypt('x');
    expect(() => new SecretBox(randomBytes(32).toString('base64')).decrypt(enc)).toThrow();
    expect(() => new SecretBox(key).decrypt(enc.slice(0, -2) + 'AA')).toThrow();
  });
});

describe('entorno', () => {
  it('rechaza proveedores fake en producción', () => {
    expect(() => parseEnv(apiEnvSchema, { ...baseEnv, NODE_ENV: 'production' })).toThrow(/fake/);
  });
  it('permite fake en desarrollo', () => {
    expect(parseEnv(apiEnvSchema, { ...baseEnv, NODE_ENV: 'development' }).PAYMENT_PROVIDER).toBe(
      'fake',
    );
  });
  it('exige clave de cifrado válida', () => {
    expect(() => parseEnv(apiEnvSchema, { ...baseEnv, TOKEN_ENCRYPTION_KEY: 'corta' })).toThrow();
  });
});

describe('entorno: verificación en dos pasos del backoffice', () => {
  const prod = {
    ...baseEnv,
    NODE_ENV: 'production',
    PAYMENT_PROVIDER: 'none',
    FISCAL_PROVIDER: 'none',
    SALES_MODE: 'catalog',
  };
  it('en producción exige ADMIN_MFA=required', () => {
    expect(() => parseEnv(apiEnvSchema, prod)).toThrow(/ADMIN_MFA/);
    expect(() => parseEnv(apiEnvSchema, { ...prod, ADMIN_MFA: 'optional' })).toThrow(/ADMIN_MFA/);
    expect(parseEnv(apiEnvSchema, { ...prod, ADMIN_MFA: 'required' }).ADMIN_MFA).toBe('required');
  });
  it('en desarrollo es opcional por defecto', () => {
    expect(parseEnv(apiEnvSchema, { ...baseEnv, NODE_ENV: 'development' }).ADMIN_MFA).toBe(
      'optional',
    );
  });
});

describe('entorno: modo vitrina sin proveedores de pago', () => {
  const vitrina = {
    ...baseEnv,
    NODE_ENV: 'production',
    ADMIN_MFA: 'required',
    SALES_MODE: 'catalog',
    PAYMENT_PROVIDER: 'none',
    FISCAL_PROVIDER: 'none',
  };
  it('arranca en producción con «none» si no hay ventas en línea', () => {
    const env = parseEnv(apiEnvSchema, vitrina);
    expect(env.PAYMENT_PROVIDER).toBe('none');
  });
  it('«none» no vale con ventas en línea', () => {
    expect(() => parseEnv(apiEnvSchema, { ...vitrina, SALES_MODE: 'online' })).toThrow(
      /SALES_MODE/,
    );
  });
  it('fake sigue prohibido en producción aunque sea vitrina', () => {
    expect(() => parseEnv(apiEnvSchema, { ...vitrina, PAYMENT_PROVIDER: 'fake' })).toThrow(/fake/);
  });
});

describe('entorno: inicio de sesión federado', () => {
  const prod = {
    ...baseEnv,
    NODE_ENV: 'production',
    ADMIN_MFA: 'required',
    PAYMENT_PROVIDER: 'mercadopago',
    FISCAL_PROVIDER: 'pse',
    MP_CLIENT_ID: 'a',
    MP_CLIENT_SECRET: 'b',
    MP_WEBHOOK_SECRET: 'c',
  };
  it('el IdP simulado no se permite en producción', () => {
    expect(() => parseEnv(apiEnvSchema, { ...prod, OIDC_PROVIDER: 'fake' })).toThrow(
      /OIDC_PROVIDER=fake/,
    );
  });
  it('Google exige credenciales y por defecto está desactivado', () => {
    expect(() => parseEnv(apiEnvSchema, { ...baseEnv, OIDC_PROVIDER: 'google' })).toThrow(
      /GOOGLE_CLIENT_ID/,
    );
    expect(parseEnv(apiEnvSchema, { ...baseEnv }).OIDC_PROVIDER).toBe('none');
    expect(
      parseEnv(apiEnvSchema, {
        ...prod,
        OIDC_PROVIDER: 'google',
        GOOGLE_CLIENT_ID: 'x',
        GOOGLE_CLIENT_SECRET: 'y',
      }).OIDC_PROVIDER,
    ).toBe('google');
  });
});
