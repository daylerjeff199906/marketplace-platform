import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createApiClient } from '@marketplace/api-client';
import type { MeDto, PublicConfig } from '@marketplace/contracts';

const API_INTERNAL_URL = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4410';
// `||` y no `??`: en Docker un ARG sin valor llega como cadena vacía y dejaría los enlaces apuntando a esta misma app.
export const SELLER_URL = process.env.NEXT_PUBLIC_SELLER_URL || 'http://127.0.0.1:3411';
/** URL pública de la tienda (metadatos, imagen para redes y manifiesto). */
export const STOREFRONT_URL = process.env.NEXT_PUBLIC_STOREFRONT_URL || 'http://127.0.0.1:3410';

/** Cliente para Server Components: reenvía la cookie de sesión del navegador a la API. */
export async function serverApi() {
  const jar = await cookies();
  const cookie = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  return createApiClient({
    app: 'storefront',
    baseUrl: `${API_INTERNAL_URL}/api/v1`,
    headers: cookie ? { cookie } : {},
  });
}

/** Devuelve null si no hay sesión (401) o la API no responde: la tienda sigue siendo navegable. */
export async function getMe(): Promise<MeDto | null> {
  try {
    return await (await serverApi()).me.get();
  } catch {
    return null;
  }
}

export async function getConfig(): Promise<PublicConfig | null> {
  try {
    return await (await serverApi()).public.config();
  } catch {
    return null;
  }
}

/** Modo vitrina: no hay carrito ni compra en línea; esas rutas vuelven a la portada. */
export async function requireOnlineSales(): Promise<void> {
  const config = await getConfig();
  if (config?.salesMode === 'catalog') redirect('/');
}

/** Unidades en el carrito del comprador (0 si no hay sesión o la API no responde). */
export async function getCartCount(): Promise<number> {
  try {
    return (await (await serverApi()).buyer.cartSummary()).itemCount;
  } catch {
    return 0;
  }
}

/** Sesión obligatoria: si no hay, redirige al acceso y vuelve a `next` tras ingresar. */
export async function requireBuyer(next: string): Promise<MeDto> {
  const me = await getMe();
  if (!me) redirect(`/ingresar?next=${encodeURIComponent(next)}`);
  return me;
}
