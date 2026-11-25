import Link from 'next/link';
import type { CategoryNodeDto, MeDto } from '@marketplace/contracts';
import { BrandLogo } from '@marketplace/ui';
import { SELLER_URL } from '../lib/api';

function SearchBox({ id, className = '' }: { id: string; className?: string }) {
  return (
    <form action="/buscar" role="search" className={`flex min-w-0 ${className}`}>
      <label htmlFor={id} className="sr-only">
        Buscar productos
      </label>
      <input
        id={id}
        name="q"
        type="search"
        placeholder="Buscar productos, marcas o tiendas"
        className="block min-w-0 flex-1 rounded-l-input border border-r-0 border-mist bg-snow px-4 py-2.5 text-[15px] placeholder:text-fog"
      />
      <button
        type="submit"
        aria-label="Buscar"
        className="inline-flex items-center rounded-r-input bg-obsidian px-4 text-snow hover:bg-graphite"
      >
        <svg
          viewBox="0 0 20 20"
          className="size-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <circle cx="9" cy="9" r="6" />
          <path d="m14 14 4 4" strokeLinecap="round" />
        </svg>
      </button>
    </form>
  );
}

/**
 * Cabecera de tienda al estilo marketplace: fila principal (marca, buscador grande, cuenta y carrito) y debajo la
 * barra de departamentos con el menú «Todas las categorías». Todo funciona sin JavaScript.
 */
export function SiteHeader({
  appName,
  me,
  cartCount = 0,
  showCart = true,
  categories = [],
}: {
  appName: string;
  me: MeDto | null;
  cartCount?: number;
  /** false en modo vitrina: sin carrito ni «Mis compras». */
  showCart?: boolean;
  categories?: CategoryNodeDto[];
}) {
  const top = categories.filter((c) => (c.visibleProducts ?? 0) > 0).slice(0, 7);
  return (
    <header className="sticky top-0 z-30 border-b border-cloud bg-snow">
      <div className="mx-auto flex max-w-[1320px] items-center gap-3 px-4 py-3 sm:gap-5 sm:px-6">
        <Link href="/" className="shrink-0" aria-label={`${appName}, ir al inicio`}>
          <BrandLogo name={appName} className="h-8 sm:h-9" priority />
        </Link>
        <SearchBox id="q" className="hidden flex-1 md:flex" />
        <nav
          aria-label="Cuenta"
          className="ml-auto flex shrink-0 items-center gap-1 text-[15px] md:ml-0"
        >
          {me ? (
            <Link href="/cuenta" className="rounded-button px-3 py-2 text-iron hover:bg-paper">
              <span className="hidden text-[12px] text-fog sm:block">Hola,</span>
              <span className="font-medium">{me.displayName.split(' ')[0]}</span>
            </Link>
          ) : (
            <>
              <Link
                href="/ingresar"
                className="rounded-button px-3 py-2 font-medium text-iron hover:bg-paper"
              >
                Ingresar
              </Link>
              <Link
                href="/registro"
                className="hidden rounded-button px-3 py-2 text-steel hover:bg-paper sm:inline-block"
              >
                Crear cuenta
              </Link>
            </>
          )}
          {me && showCart ? (
            <Link
              href="/cuenta/pedidos"
              className="hidden rounded-button px-3 py-2 text-steel hover:bg-paper lg:inline-block"
            >
              Mis compras
            </Link>
          ) : null}
          {showCart ? (
            <Link
              href="/carrito"
              aria-label={cartCount > 0 ? `Carrito, ${cartCount} productos` : 'Carrito'}
              className="relative inline-flex items-center gap-1.5 rounded-button px-3 py-2 font-medium text-iron hover:bg-paper"
            >
              <svg
                viewBox="0 0 24 24"
                className="size-6"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                aria-hidden="true"
              >
                <path
                  d="M3 4h2.2l2.1 10.2a1 1 0 0 0 1 .8h8.4a1 1 0 0 0 1-.76L19.5 8H6.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="9.5" cy="19" r="1.3" />
                <circle cx="17" cy="19" r="1.3" />
              </svg>
              <span className="hidden sm:inline">Carrito</span>
              {cartCount > 0 ? (
                <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-5 items-center justify-center rounded-pill bg-ember px-1.5 text-[12px] font-semibold text-snow">
                  {cartCount}
                </span>
              ) : null}
            </Link>
          ) : null}
        </nav>
      </div>

      <div className="px-4 pb-3 md:hidden">
        <SearchBox id="q-mobile" />
      </div>

      {/* Barra de departamentos */}
      <div className="border-t border-cloud bg-snow">
        <div className="mx-auto flex max-w-[1320px] items-center gap-1 px-4 text-[14px] sm:px-6">
          <details className="group relative shrink-0">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-button px-3 py-2.5 font-medium text-obsidian hover:bg-paper [&::-webkit-details-marker]:hidden">
              <svg
                viewBox="0 0 20 20"
                className="size-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                aria-hidden="true"
              >
                <path d="M3 5h14M3 10h14M3 15h14" strokeLinecap="round" />
              </svg>
              Todas las categorías
            </summary>
            <div className="absolute left-0 top-full z-40 mt-px max-h-[70vh] w-[min(92vw,760px)] overflow-y-auto rounded-b-card border border-cloud bg-snow p-5">
              {categories.length === 0 ? (
                <p className="text-steel">Aún no hay categorías.</p>
              ) : (
                <ul className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
                  {categories.map((c) => (
                    <li key={c.id}>
                      <Link href={`/categoria/${c.slug}`} className="font-semibold hover:underline">
                        {c.name}
                      </Link>
                      {c.children.length > 0 ? (
                        <ul className="mt-1.5 space-y-1 text-[13.5px] text-steel">
                          {c.children.map((s) => (
                            <li key={s.id}>
                              <Link
                                href={`/categoria/${s.slug}`}
                                className="hover:text-obsidian hover:underline"
                              >
                                {s.name}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-5 border-t border-cloud pt-3 text-[13px]">
                <Link href="/categorias" className="underline underline-offset-2">
                  Ver todas las categorías
                </Link>
              </p>
            </div>
          </details>
          <nav
            aria-label="Departamentos"
            className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto whitespace-nowrap [scrollbar-width:none]"
          >
            {top.map((c) => (
              <Link
                key={c.id}
                href={`/categoria/${c.slug}`}
                className="rounded-button px-3 py-2.5 text-steel hover:bg-paper hover:text-obsidian"
              >
                {c.name}
              </Link>
            ))}
            <Link
              href="/#tiendas"
              className="rounded-button px-3 py-2.5 text-steel hover:bg-paper hover:text-obsidian"
            >
              Tiendas
            </Link>
          </nav>
          <div className="ml-auto hidden shrink-0 items-center gap-1 sm:flex">
            <Link
              href="/vender"
              className="rounded-button px-3 py-2.5 text-steel hover:bg-paper hover:text-obsidian"
            >
              Vender
            </Link>
            <a
              href={`${SELLER_URL}/ingresar`}
              className="rounded-button px-3 py-2.5 text-steel hover:bg-paper hover:text-obsidian"
            >
              Panel de vendedor
            </a>
          </div>
        </div>
      </div>
    </header>
  );
}
