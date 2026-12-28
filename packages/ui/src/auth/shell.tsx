import type { ReactNode } from 'react';
import { BrandLogo } from '../brand';

export type AuthAudience = 'buyer' | 'seller' | 'admin';

const COPY: Record<
  AuthAudience,
  { eyebrow: string; headline: string; points: [string, string][] }
> = {
  buyer: {
    eyebrow: 'Para compradores',
    headline: 'Encuentra lo que buscas y pídelo directo por WhatsApp.',
    points: [
      ['Negocios reales', 'Tiendas locales con sus productos y precios a la vista.'],
      ['Sin vueltas', 'Escribes al negocio con el producto ya elegido.'],
      ['Tu cuenta, a tu manera', 'Ingresa con tu correo o con Google.'],
    ],
  },
  seller: {
    eyebrow: 'Panel de negocios',
    headline: 'Muestra tus productos y recibe pedidos en tu WhatsApp.',
    points: [
      ['Publica en minutos', 'Sube tus productos con sus precios y se muestran al instante.'],
      ['Tu vitrina propia', 'Una página con tu logo, tu horario y tu catálogo.'],
      ['Pedidos directos', 'Tus clientes te escriben con el producto ya elegido.'],
    ],
  },
  admin: {
    eyebrow: 'Administración',
    headline: 'Gestiona negocios, catálogo y cuentas de la plataforma.',
    points: [
      ['Acceso restringido', 'Solo para el personal autorizado de la plataforma.'],
      ['Todo queda registrado', 'Cada acción sensible se audita.'],
      ['Sesión protegida', 'Tu sesión vence sola y se cierra al salir.'],
    ],
  },
};

/**
 * Marco de las pantallas de acceso (ingresar, registro, recuperar contraseña, activar cuenta): panel de marca a la
 * izquierda en pantallas grandes y formulario a la derecha; en el móvil, una cabecera compacta y el formulario.
 * `embedded` lo muestra como tarjeta dentro de una página con cabecera propia (la tienda).
 */
export function AuthShell({
  appName,
  audience,
  title,
  subtitle,
  children,
  footer,
  embedded = false,
}: {
  appName: string;
  audience: AuthAudience;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  embedded?: boolean;
}) {
  const copy = COPY[audience];
  const Root = embedded ? 'div' : 'main';
  return (
    <Root
      {...(embedded ? {} : { id: 'contenido' })}
      className={
        embedded
          ? 'mx-auto w-full max-w-[1040px] px-4 py-8 sm:py-14'
          : 'flex min-h-dvh items-stretch bg-paper lg:p-6'
      }
    >
      <div
        className={`mx-auto grid w-full overflow-hidden bg-snow lg:grid-cols-[0.95fr_1fr] ${embedded ? 'rounded-card border border-cloud' : 'max-w-[1120px] lg:rounded-card lg:border lg:border-cloud'}`}
      >
        <aside
          aria-label={`Acerca de ${appName}`}
          className="hidden flex-col justify-between bg-forest p-10 text-snow lg:flex"
        >
          <BrandLogo variant="invertido" name={appName} className="h-10" />
          <div>
            <p className="text-[13px] font-medium uppercase tracking-wide text-sun">
              {copy.eyebrow}
            </p>
            <h2 className="mt-3 text-[30px] font-semibold leading-[1.15]">{copy.headline}</h2>
            <ul className="mt-8 space-y-5">
              {copy.points.map(([t, d]) => (
                <li key={t} className="flex gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-[7px] size-2 shrink-0 rounded-pill bg-lime"
                  />
                  <span>
                    <span className="block font-medium">{t}</span>
                    <span className="block text-[14px] text-snow/80">{d}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <p className="text-[12px] text-snow/70">© {appName}</p>
        </aside>
        <section className="flex flex-col justify-center px-6 py-10 sm:px-12 sm:py-14">
          <div className="mb-8 lg:hidden">
            <BrandLogo name={appName} className="h-9" />
          </div>
          <div className="mx-auto w-full max-w-[400px]">
            <h1 className="text-[28px] font-semibold leading-tight sm:text-[32px]">{title}</h1>
            {subtitle ? <p className="mt-2 text-steel">{subtitle}</p> : null}
            <div className="mt-7">{children}</div>
            {footer ? (
              <div className="mt-8 border-t border-cloud pt-5 text-[14px] text-steel">{footer}</div>
            ) : null}
          </div>
        </section>
      </div>
    </Root>
  );
}
