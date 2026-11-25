import type { JsonWebKey } from 'node:crypto';
import { IdTokenError, verifyIdToken } from './id-token.js';
import type {
  OidcAuthorizeParams,
  OidcExchangeParams,
  OidcProfile,
  OidcProvider,
} from './oidc.types.js';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const TIMEOUT_MS = 10_000;
const JWKS_TTL_MS = 60 * 60_000;

type Jwks = { keys: (JsonWebKey & { kid?: string })[] };

/** Google (OpenID Connect, flujo de código con PKCE). Requiere un cliente OAuth creado en Google Cloud. */
export class GoogleOidcProvider implements OidcProvider {
  readonly name = 'google' as const;
  private jwks: { value: Jwks; at: number } | null = null;

  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  authorizeUrl(p: OidcAuthorizeParams): string {
    const q = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: p.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state: p.state,
      nonce: p.nonce,
      code_challenge: p.codeChallenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    return `${AUTH_URL}?${q.toString()}`;
  }

  private async keys(force = false): Promise<Jwks> {
    if (!force && this.jwks && Date.now() - this.jwks.at < JWKS_TTL_MS) return this.jwks.value;
    const res = await this.fetchImpl(JWKS_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new IdTokenError('No se pudieron obtener las claves de Google');
    const value = (await res.json()) as Jwks;
    this.jwks = { value, at: Date.now() };
    return value;
  }

  async exchange(p: OidcExchangeParams): Promise<OidcProfile> {
    const res = await this.fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: p.code,
        client_id: this.clientId,
        client_secret: this.clientSecret,
        redirect_uri: p.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: p.codeVerifier,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new IdTokenError('Google rechazó el código de autorización');
    const body = (await res.json()) as { id_token?: string };
    if (!body.id_token) throw new IdTokenError('Google no devolvió identidad');
    const expected = { audience: this.clientId, nonce: p.nonce };
    let claims;
    try {
      claims = verifyIdToken(body.id_token, await this.keys(), expected);
    } catch (e) {
      // Rotación de claves: se reintenta una vez con las claves frescas.
      if (e instanceof IdTokenError && e.message === 'Clave de firma desconocida') {
        claims = verifyIdToken(body.id_token, await this.keys(true), expected);
      } else throw e;
    }
    return {
      provider: 'google',
      subject: claims.sub,
      email: claims.email,
      emailVerified: claims.emailVerified,
      name: claims.name,
    };
  }
}
