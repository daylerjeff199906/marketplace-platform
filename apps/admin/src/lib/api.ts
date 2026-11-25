import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ApiError, createApiClient } from '@marketplace/api-client';
import {
  platformRoleHas,
  type MeDto,
  type PlatformPermission,
  type PublicConfig,
} from '@marketplace/contracts';

const API_INTERNAL_URL = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4410';

export async function serverApi() {
  const jar = await cookies();
  const cookie = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  return createApiClient({
    app: 'admin',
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

/** Sesión de backoffice obligatoria con rol de plataforma. La autorización real vive en la API. */
export async function requireAdmin(): Promise<MeDto> {
  let me: MeDto;
  try {
    me = await (await serverApi()).me.get();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) redirect('/ingresar');
    throw e;
  }
  if (!me.platformRole) redirect('/ingresar');
  // Sin segundo factor superado (o sin configurar, si la política lo exige) no se opera el panel.
  if (me.mfaState !== 'ok') redirect('/verificacion');
  return me;
}

/** Sesión de backoffice para la pantalla de verificación: acepta una sesión con el segundo factor pendiente. */
export async function requirePendingAdmin(): Promise<MeDto> {
  let me: MeDto;
  try {
    me = await (await serverApi()).me.get();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) redirect('/ingresar');
    throw e;
  }
  if (!me.platformRole) redirect('/ingresar');
  if (me.mfaState === 'ok') redirect('/dashboard');
  return me;
}

export const can = (me: MeDto, permission: PlatformPermission): boolean =>
  platformRoleHas(me.platformRole, permission);

/** Construye una URL con query params, omitiendo valores vacíos (filtros persistentes en la URL). */
export function buildHref(
  path: string,
  params: Record<string, string | number | undefined | null>,
): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  return qs.size ? `${path}?${qs}` : path;
}
