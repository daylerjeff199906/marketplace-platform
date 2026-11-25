/** Perfil mínimo que se acepta de un proveedor OpenID Connect. Nunca se guardan los tokens del proveedor. */
export interface OidcProfile {
  provider: 'google';
  subject: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
}

export interface OidcAuthorizeParams {
  state: string;
  nonce: string;
  codeChallenge: string;
  redirectUri: string;
}

export interface OidcExchangeParams {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  nonce: string;
}

/** Puerto del proveedor de identidad: Google real o un simulado SOLO para desarrollo/pruebas. */
export interface OidcProvider {
  readonly name: 'google' | 'fake';
  /** URL a la que se redirige al usuario (puede ser relativa para el simulado). */
  authorizeUrl(params: OidcAuthorizeParams): string;
  /** Canjea el código en el servidor y devuelve un perfil ya validado (firma, emisor, audiencia, nonce, expiración). */
  exchange(params: OidcExchangeParams): Promise<OidcProfile>;
}

export const OIDC_PROVIDER = Symbol('OIDC_PROVIDER');
