import type { Request } from 'express';
import type { SessionAudience } from '@marketplace/contracts';

/**
 * Una cookie de sesión por audiencia: en localhost los puertos comparten cookies, y además
 * una sesión de admin nunca debe valer como sesión de tienda o viceversa.
 */
export const COOKIE_NAMES: Record<SessionAudience, string> = {
  STOREFRONT: 'mp_sf',
  SELLER: 'mp_seller',
  ADMIN: 'mp_admin',
};

const HEADER_TO_AUDIENCE: Record<string, SessionAudience> = {
  storefront: 'STOREFRONT',
  seller: 'SELLER',
  admin: 'ADMIN',
};

/** Las rutas /admin y /seller fijan su audiencia; el resto usa X-Client-App (por defecto tienda). */
export function resolveAudience(req: Pick<Request, 'path' | 'headers'>): SessionAudience {
  if (req.path.startsWith('/api/v1/admin')) return 'ADMIN';
  if (req.path.startsWith('/api/v1/seller')) return 'SELLER';
  const header = req.headers['x-client-app'];
  const value = typeof header === 'string' ? HEADER_TO_AUDIENCE[header.toLowerCase()] : undefined;
  return value ?? 'STOREFRONT';
}

export function parseCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return undefined;
}
