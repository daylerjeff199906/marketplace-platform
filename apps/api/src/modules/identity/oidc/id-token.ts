import { createPublicKey, verify, type JsonWebKey } from 'node:crypto';

export interface IdTokenExpectations {
  /** Client ID de Google: el `aud` del token debe coincidir. */
  audience: string;
  nonce: string;
  /** Segundos desde epoch (inyectable para pruebas). */
  now?: number;
}

export interface IdTokenClaims {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
}

export class IdTokenError extends Error {}

const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const b64 = (s: string) => Buffer.from(s, 'base64url');

/**
 * Valida un `id_token` de Google (RS256): firma contra las claves públicas (JWKS), emisor, audiencia, expiración
 * y nonce. Cualquier fallo lanza `IdTokenError`; nunca se acepta un token sin verificar.
 */
export function verifyIdToken(
  token: string,
  jwks: { keys: (JsonWebKey & { kid?: string })[] },
  expected: IdTokenExpectations,
): IdTokenClaims {
  const parts = token.split('.');
  if (parts.length !== 3) throw new IdTokenError('Formato de token inválido');
  const [h, p, s] = parts as [string, string, string];
  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(b64(h).toString('utf8'));
    payload = JSON.parse(b64(p).toString('utf8'));
  } catch {
    throw new IdTokenError('Token ilegible');
  }
  if (header.alg !== 'RS256') throw new IdTokenError('Algoritmo no permitido');
  const jwk = jwks.keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new IdTokenError('Clave de firma desconocida');
  const ok = verify(
    'RSA-SHA256',
    Buffer.from(`${h}.${p}`),
    createPublicKey({ key: jwk, format: 'jwk' }),
    b64(s),
  );
  if (!ok) throw new IdTokenError('Firma inválida');

  const now = expected.now ?? Math.floor(Date.now() / 1000);
  if (typeof payload.iss !== 'string' || !ISSUERS.has(payload.iss))
    throw new IdTokenError('Emisor inválido');
  const aud = payload.aud;
  if (aud !== expected.audience && !(Array.isArray(aud) && aud.includes(expected.audience)))
    throw new IdTokenError('Audiencia inválida');
  if (typeof payload.exp !== 'number' || payload.exp <= now)
    throw new IdTokenError('Token vencido');
  if (payload.nonce !== expected.nonce) throw new IdTokenError('Nonce inválido');
  if (typeof payload.sub !== 'string' || !payload.sub) throw new IdTokenError('Sin sujeto');
  if (typeof payload.email !== 'string' || !payload.email) throw new IdTokenError('Sin correo');
  return {
    sub: payload.sub,
    email: payload.email,
    emailVerified: payload.email_verified === true || payload.email_verified === 'true',
    name: typeof payload.name === 'string' ? payload.name : null,
  };
}
