import { createHash } from 'node:crypto';
import type { SecretBox } from '@marketplace/core';
import type {
  OidcAuthorizeParams,
  OidcExchangeParams,
  OidcProfile,
  OidcProvider,
} from './oidc.types.js';

/**
 * IdP SIMULADO, solo para desarrollo y pruebas (la API no arranca con OIDC_PROVIDER=fake en producción).
 * El «código» es un sobre cifrado y autenticado que lleva el perfil elegido en la página de consentimiento falsa,
 * de modo que nadie puede fabricar un perfil sin pasar por ella. No es Google: no prueba la integración real.
 */
export class FakeOidcProvider implements OidcProvider {
  readonly name = 'fake' as const;
  constructor(private readonly box: SecretBox) {}

  authorizeUrl(p: OidcAuthorizeParams): string {
    const q = new URLSearchParams({
      state: p.state,
      nonce: p.nonce,
      challenge: p.codeChallenge,
      redirect_uri: p.redirectUri,
    });
    // Relativa: el navegador sigue en el origen de la app, que reenvía /api/v1 a la API.
    return `/api/v1/auth/google/fake/authorize?${q.toString()}`;
  }

  /** Sobre del código: perfil + nonce + desafío PKCE. */
  issueCode(input: {
    email: string;
    name: string | null;
    emailVerified: boolean;
    nonce: string;
    challenge: string;
  }): string {
    return this.box.encrypt(JSON.stringify({ ...input, exp: Date.now() + 5 * 60_000 }));
  }

  async exchange(p: OidcExchangeParams): Promise<OidcProfile> {
    let env: {
      email: string;
      name: string | null;
      emailVerified: boolean;
      nonce: string;
      challenge: string;
      exp: number;
    };
    try {
      env = JSON.parse(this.box.decrypt(p.code));
    } catch {
      throw new Error('Código inválido');
    }
    if (env.exp < Date.now()) throw new Error('Código vencido');
    if (env.nonce !== p.nonce) throw new Error('Nonce inválido');
    // PKCE: el verificador debe corresponder al desafío con el que se emitió el código.
    const challenge = createHash('sha256').update(p.codeVerifier).digest('base64url');
    if (challenge !== env.challenge) throw new Error('PKCE inválido');
    return {
      provider: 'google',
      // «sub» estable derivado del correo: la misma persona simulada siempre es la misma identidad.
      subject: `fake-${createHash('sha256').update(env.email.toLowerCase()).digest('hex').slice(0, 24)}`,
      email: env.email,
      emailVerified: env.emailVerified,
      name: env.name,
    };
  }
}
