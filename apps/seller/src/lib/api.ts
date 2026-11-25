import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ApiError, createApiClient } from '@marketplace/api-client';
import type { MeDto, PublicConfig, SellerMerchantDto } from '@marketplace/contracts';

const API_INTERNAL_URL = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4410';
// `||` y no `??`: un ARG de Docker sin valor llega como cadena vacía.
export const STOREFRONT_URL = process.env.NEXT_PUBLIC_STOREFRONT_URL || 'http://127.0.0.1:3410';

export async function serverApi() {
  const jar = await cookies();
  const cookie = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  return createApiClient({
    app: 'seller',
    baseUrl: `${API_INTERNAL_URL}/api/v1`,
    headers: cookie ? { cookie } : {},
  });
}

export async function getConfig(): Promise<PublicConfig | null> {
  try {
    return await (await serverApi()).public.config();
  } catch {
    return null;
  }
}

/** Sesión de vendedor obligatoria; si no existe, redirige al acceso. */
export async function requireSession(): Promise<MeDto> {
  try {
    return await (await serverApi()).me.get();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) redirect('/ingresar');
    throw e;
  }
}

/** Resuelve el comercio activo (derivado en servidor de la membresía). */
export async function requireMerchant(): Promise<{ me: MeDto; merchant: SellerMerchantDto }> {
  const me = await requireSession();
  if (me.memberships.length === 0) redirect('/onboarding');
  try {
    const merchant = await (await serverApi()).seller.current();
    return { me, merchant };
  } catch (e) {
    if (e instanceof ApiError && e.code === 'MERCHANT_CONTEXT_REQUIRED')
      redirect('/seleccionar-comercio');
    throw e;
  }
}
