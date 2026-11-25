import Image from 'next/image';
import Link from 'next/link';
import { Alert, EmptyState, buttonClasses } from '@marketplace/ui';
import {
  formatMinor,
  type CategoryNodeDto,
  type MeDto,
  type PublicMerchantDto,
  type PublicProductCardDto,
} from '@marketplace/contracts';
import { MerchantLogo } from '../components/merchant-logo';
import { ProductCard } from '../components/product-card';
import { getConfig, getMe, SELLER_URL, serverApi } from '../lib/api';
import { mediaUrl } from '../lib/catalog';

const TRUST_CATALOG: [string, string][] = [
  ['Negocios reales', 'Cada tienda muestra sus productos y precios.'],
  ['Pide por WhatsApp', 'Escribes al negocio con el producto ya elegido.'],
  ['Sin pagos en línea', 'Coordinas el pago y la entrega directo con el negocio.'],
  ['Precios en soles', 'Los precios los publica cada negocio.'],
];
const TRUST: [string, string][] = [
  ['Un carrito, varias tiendas', 'Compras a distintos vendedores en un solo paso.'],
  ['Recojo en tienda', 'En las tiendas que lo ofrecen, sin costo de envío.'],
  ['Comprobante por pedido', 'Cada tienda emite el suyo, con su propio RUC.'],
  ['Precios en soles', 'IGV incluido y envío calculado antes de pagar.'],
];

/** Fila de productos: se desliza en el móvil y es una cuadrícula en pantallas grandes. */
function ProductRow({
  id,
  title,
  href,
  hrefLabel = 'Ver todo',
  products,
}: {
  id?: string;
  title: string;
  href: string;
  hrefLabel?: string;
  products: PublicProductCardDto[];
}) {
  if (products.length === 0) return null;
  return (
    <section
      id={id}
      className="mx-auto mt-12 max-w-[1320px] px-4 sm:px-6"
      aria-labelledby={`${id ?? title}-t`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2
          id={`${id ?? title}-t`}
          className="text-[24px] font-semibold leading-tight sm:text-[28px]"
        >
          {title}
        </h2>
        <Link
          href={href}
          className="text-[14px] text-iron underline underline-offset-2 hover:text-obsidian"
        >
          {hrefLabel}
        </Link>
      </div>
      <ul className="-mx-4 mt-5 flex snap-x gap-4 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:px-0 md:grid md:grid-cols-4 md:overflow-visible lg:grid-cols-6">
        {products.map((p) => (
          <li key={p.slug} className="w-[44%] shrink-0 snap-start sm:w-[30%] md:w-auto">
            <ProductCard product={p} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Tarjeta de categoría con cuatro miniaturas reales de sus productos (estilo Amazon/Mercado Libre). */
function CategoryShowcase({
  category,
  products,
}: {
  category: CategoryNodeDto;
  products: PublicProductCardDto[];
}) {
  return (
    <Link
      href={`/categoria/${category.slug}`}
      className="group flex flex-col rounded-card border border-cloud bg-snow p-4 hover:border-mist"
    >
      <h3 className="text-[17px] font-semibold">{category.name}</h3>
      <ul className="mt-3 grid grid-cols-2 gap-2">
        {products.slice(0, 4).map((p) => (
          <li key={p.slug} className="aspect-square overflow-hidden rounded-input bg-paper">
            {p.coverMediaId ? (
              <Image
                src={mediaUrl(p.coverMediaId)}
                alt={p.name}
                width={200}
                height={200}
                sizes="(min-width: 1024px) 140px, 40vw"
                className="size-full object-cover"
              />
            ) : null}
          </li>
        ))}
      </ul>
      <span className="mt-3 text-[14px] text-iron underline-offset-2 group-hover:underline">
        Ver {category.visibleProducts ?? products.length}{' '}
        {(category.visibleProducts ?? products.length) === 1 ? 'producto' : 'productos'}
      </span>
    </Link>
  );
}

function AccountCard({ me, catalog }: { me: MeDto | null; catalog: boolean }) {
  if (catalog)
    return (
      <div className="rounded-card border border-cloud bg-snow p-5">
        <p className="text-[17px] font-semibold">Pide directo al negocio</p>
        <p className="mt-1 text-[14px] text-steel">
          Elige un producto y escríbele por WhatsApp. No necesitas cuenta.
        </p>
        <div className="mt-4 grid gap-2">
          <Link href="/buscar" className={buttonClasses('primary', 'md', 'w-full')}>
            Explorar productos
          </Link>
          {me ? (
            <Link href="/cuenta" className={buttonClasses('secondary', 'md', 'w-full')}>
              Mi cuenta
            </Link>
          ) : (
            <Link href="/ingresar" className={buttonClasses('secondary', 'md', 'w-full')}>
              Ingresar
            </Link>
          )}
        </div>
      </div>
    );
  return me ? (
    <div className="rounded-card border border-cloud bg-snow p-5">
      <p className="text-[13px] text-fog">Hola,</p>
      <p className="text-[19px] font-semibold">{me.displayName.split(' ')[0]}</p>
      <ul className="mt-3 space-y-1.5 text-[14px]">
        <li>
          <Link href="/cuenta/pedidos" className="underline-offset-2 hover:underline">
            Mis compras
          </Link>
        </li>
        <li>
          <Link href="/cuenta/devoluciones" className="underline-offset-2 hover:underline">
            Mis devoluciones
          </Link>
        </li>
        <li>
          <Link href="/carrito" className="underline-offset-2 hover:underline">
            Ir a mi carrito
          </Link>
        </li>
      </ul>
    </div>
  ) : (
    <div className="rounded-card border border-cloud bg-snow p-5">
      <p className="text-[17px] font-semibold">Ingresa para comprar</p>
      <p className="mt-1 text-[14px] text-steel">Sigue tus pedidos y guarda tus direcciones.</p>
      <div className="mt-4 grid gap-2">
        <Link href="/ingresar" className={buttonClasses('primary', 'md', 'w-full')}>
          Ingresar
        </Link>
        <Link href="/registro" className={buttonClasses('secondary', 'md', 'w-full')}>
          Crear cuenta
        </Link>
      </div>
    </div>
  );
}

export default async function HomePage() {
  let merchants: PublicMerchantDto[] = [];
  let newest: PublicProductCardDto[] = [];
  let cheapest: PublicProductCardDto[] = [];
  let total = 0;
  let showcase: { category: CategoryNodeDto; products: PublicProductCardDto[] }[] = [];
  let failed = false;
  const [me, config] = await Promise.all([getMe().catch(() => null), getConfig()]);
  const catalog = config?.salesMode === 'catalog';
  try {
    const api = await serverApi();
    const [m, c, n, p] = await Promise.all([
      api.public.merchants(),
      api.public.categories(true),
      api.public.products({ pageSize: 12, sort: 'newest' }),
      api.public.products({ pageSize: 12, sort: 'price_asc' }),
    ]);
    merchants = m;
    newest = n.data;
    cheapest = p.data;
    total = n.meta.total;
    // Las categorías con más productos visibles, cada una con sus primeras fotos.
    const top = c
      .filter((x) => (x.visibleProducts ?? 0) > 0)
      .sort((a, b) => (b.visibleProducts ?? 0) - (a.visibleProducts ?? 0))
      .slice(0, 4);
    showcase = await Promise.all(
      top.map(async (category) => ({
        category,
        products: (await api.public.products({ category: category.slug, pageSize: 4 })).data,
      })),
    );
  } catch {
    failed = true;
  }

  const hero = newest.slice(0, 3);
  // Con poco catálogo no se repite el mismo producto en varias filas: una sola cuadrícula.
  const smallCatalog = total <= 12;

  return (
    <>
      {/* Primera pantalla: productos, no un anuncio. */}
      <section className="mx-auto grid max-w-[1320px] gap-4 px-4 pt-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="rounded-card bg-paper p-4 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="text-[24px] font-semibold leading-tight sm:text-[30px]">
              Descubre lo nuevo
            </h1>
            <Link
              href="/buscar"
              className="text-[14px] text-iron underline underline-offset-2 hover:text-obsidian"
            >
              Ver todo el catálogo
            </Link>
          </div>
          {failed ? (
            <div className="mt-4">
              <Alert tone="err" title="No pudimos cargar los productos">
                Intenta recargar la página en unos minutos.
              </Alert>
            </div>
          ) : hero.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                title="Aún no hay productos publicados"
                description="Cuando los vendedores aprobados publiquen ofertas con stock, las verás aquí."
              />
            </div>
          ) : (
            <ul className="-mx-4 mt-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0">
              {hero.map((p, i) => (
                <li key={p.slug} className="w-[62%] shrink-0 snap-start sm:w-auto">
                  <Link href={`/producto/${p.slug}`} className="group block">
                    <div className="aspect-square overflow-hidden rounded-card bg-snow">
                      {p.coverMediaId ? (
                        <Image
                          src={mediaUrl(p.coverMediaId)}
                          alt={p.name}
                          width={520}
                          height={520}
                          priority={i === 0}
                          sizes="(min-width: 1024px) 300px, (min-width: 640px) 30vw, 100vw"
                          className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      ) : null}
                    </div>
                    <p className="mt-2 line-clamp-2 font-medium group-hover:underline">{p.name}</p>
                    <p className="text-[19px] font-semibold tabular-nums">
                      {p.offersCount > 1 ? (
                        <span className="mr-1 text-[13px] font-normal text-fog">Desde</span>
                      ) : null}
                      {formatMinor(p.minPriceMinor)}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <aside
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 lg:content-start"
          aria-label="Tu cuenta y venta"
        >
          <AccountCard me={me} catalog={catalog} />
          <div className="rounded-card border border-cloud bg-snow p-5">
            <p className="text-[17px] font-semibold">¿Tienes algo para vender?</p>
            <p className="mt-1 text-[14px] text-steel">
              {catalog
                ? 'Muestra tus productos con precios y recibe pedidos en tu WhatsApp.'
                : 'Abre tu tienda, muestra tu catálogo y cobra directo en tu cuenta.'}
            </p>
            <Link href="/vender" className={`${buttonClasses('secondary', 'md', 'mt-4 w-full')}`}>
              {catalog ? 'Publicar mi negocio' : 'Empezar a vender'}
            </Link>
          </div>
        </aside>
      </section>

      {showcase.length > 0 ? (
        <section
          className="mx-auto mt-4 grid max-w-[1320px] grid-cols-2 gap-4 px-4 sm:px-6 lg:grid-cols-4"
          aria-label="Compra por categoría"
        >
          {showcase.map((s) => (
            <CategoryShowcase key={s.category.id} category={s.category} products={s.products} />
          ))}
        </section>
      ) : null}

      {smallCatalog ? (
        <ProductRow
          id="novedades"
          title="Todos los productos"
          href="/buscar"
          hrefLabel="Ver en el catálogo"
          products={newest}
        />
      ) : (
        <>
          <ProductRow
            id="novedades"
            title="Recién llegados"
            href="/buscar?sort=newest"
            products={newest}
          />
          <ProductRow
            id="economicos"
            title="Los más económicos"
            href="/buscar?sort=price_asc"
            products={cheapest}
          />
        </>
      )}

      <section
        id="tiendas"
        className="mx-auto mt-14 max-w-[1320px] px-4 sm:px-6"
        aria-labelledby="tiendas-t"
      >
        <h2 id="tiendas-t" className="text-[24px] font-semibold leading-tight sm:text-[28px]">
          Compra por tienda
        </h2>
        {merchants.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              title="Aún no hay tiendas aprobadas"
              description="Cuando un comercio sea aprobado, aparecerá en esta lista."
            />
          </div>
        ) : (
          <ul className="-mx-4 mt-5 flex gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-4">
            {merchants.map((m) => (
              <li key={m.slug} className="w-[78%] shrink-0 sm:w-auto">
                <Link
                  href={`/tiendas/${m.slug}`}
                  className="group flex h-full items-center gap-3 rounded-card border border-cloud bg-snow p-4 hover:border-mist"
                >
                  <MerchantLogo
                    name={m.name}
                    slug={m.slug}
                    logoSha256={m.logoSha256}
                    official={m.type === 'PLATFORM'}
                    size={52}
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold group-hover:underline">
                      {m.name}
                    </span>
                    <span className="block text-[13px] text-fog">
                      {m.type === 'PLATFORM'
                        ? 'Tienda oficial'
                        : m.verificationLevel === 'BUSINESS_VERIFIED'
                          ? 'Negocio verificado'
                          : m.verificationLevel === 'IDENTITY_VERIFIED'
                            ? 'Identidad verificada'
                            : 'Vendedor nuevo'}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        className="mx-auto mt-14 max-w-[1320px] px-4 sm:px-6"
        aria-label={catalog ? 'Cómo funciona' : 'Cómo compras aquí'}
      >
        <ul className="grid gap-4 rounded-card border border-cloud bg-snow p-5 sm:grid-cols-2 lg:grid-cols-4">
          {(catalog ? TRUST_CATALOG : TRUST).map(([title, text]) => (
            <li key={title}>
              <p className="font-medium">{title}</p>
              <p className="text-[13.5px] text-steel">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="mx-auto mt-6 max-w-[1320px] px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-card bg-obsidian p-6 text-snow sm:p-8">
          <div>
            <p className="text-[22px] font-semibold leading-tight">
              {catalog ? 'Muestra tu negocio aquí' : 'Vende en el marketplace'}
            </p>
            <p className="mt-1 text-[14.5px] text-mist">
              {catalog
                ? 'Publica tus productos con precios y recibe pedidos en tu WhatsApp.'
                : 'Empieza con lo básico: lo que aún no tengas, lo verificas después.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/vender"
              className="rounded-button bg-snow px-5 py-2.5 font-medium text-obsidian hover:bg-paper"
            >
              Cómo funciona
            </Link>
            <a
              href={`${SELLER_URL}/${catalog && config?.sellerSignup === 'invite' ? 'ingresar' : 'registro'}`}
              className="rounded-button border border-graphite px-5 py-2.5 font-medium text-snow hover:bg-graphite"
            >
              {catalog && config?.sellerSignup === 'invite' ? 'Ya tengo cuenta' : 'Crear mi cuenta'}
            </a>
          </div>
        </div>
      </section>
    </>
  );
}
