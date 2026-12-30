import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError } from '@marketplace/api-client';
import { formatMinor, orderMessage, type PublicProductDetailDto } from '@marketplace/contracts';
import { Alert, EmptyState, StatusBadge } from '@marketplace/ui';
import { AddToCartButton } from '../../../components/add-to-cart';
import { ShareButtons } from '../../../components/share-buttons';
import { WhatsAppButton } from '../../../components/whatsapp-button';
import { getConfig, serverApi } from '../../../lib/api';
import { buildHref, first, mediaUrl } from '../../../lib/catalog';
import { shareMetadata } from '../../../lib/share';

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function load(slug: string): Promise<PublicProductDetailDto | null> {
  try {
    return await (await serverApi()).public.product(slug);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const product = await load(slug).catch(() => null);
  if (!product) return { title: 'Producto' };
  const appName = (await getConfig())?.appName ?? 'AquíYa';
  const photo = product.media[0];
  return shareMetadata({
    appName,
    title: product.name,
    description: product.description.trim() || `Mira ${product.name} en ${appName}.`,
    path: `/producto/${slug}`,
    image: photo ? { url: mediaUrl(photo.id) } : undefined,
  });
}

export default async function ProductPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const sp = await searchParams;
  const [product, config] = await Promise.all([load(slug), getConfig()]);
  if (!product) notFound();
  // Modo vitrina: sin carrito; el pedido se hace por WhatsApp con el negocio.
  const catalog = config?.salesMode === 'catalog';

  // Variante elegida por enlace (funciona sin JavaScript); por defecto la primera con ofertas.
  const wanted = first(sp.v);
  const selected =
    product.variants.find((v) => v.id === wanted) ??
    product.variants.find((v) => v.offers.length > 0) ??
    product.variants[0];
  // Galería de la variante elegida: primero sus fotos propias y luego las generales del producto. Las fotos de otras
  // variantes no se muestran; si no hay fotos propias ni generales, se muestran todas (nunca una galería vacía).
  const ownMedia = product.media.filter(
    (m) => m.variantId !== null && m.variantId === selected?.id,
  );
  const generalMedia = product.media.filter((m) => m.variantId === null);
  const gallery =
    ownMedia.length + generalMedia.length > 0 ? [...ownMedia, ...generalMedia] : product.media;
  const imageIndex = Math.min(
    Math.max(Number(first(sp.img)) || 0, 0),
    Math.max(gallery.length - 1, 0),
  );
  const hero = gallery[imageIndex];
  const allOffers = product.variants.flatMap((v) => v.offers);
  const lowest = allOffers.length
    ? allOffers.reduce((a, b) => (BigInt(a.priceMinor) <= BigInt(b.priceMinor) ? a : b))
    : null;

  // Configurador: una fila por atributo. Al cambiar una opción se elige la variante más cercana a la selección actual.
  const attributeKeys = [...new Set(product.variants.flatMap((v) => Object.keys(v.attributes)))];
  const firstAvailable = product.variants.find((v) => v.offers.length > 0);
  const bestVariantFor = (key: string, value: string) => {
    const candidates = product.variants.filter((v) => v.attributes[key] === value);
    const score = (v: (typeof candidates)[number]) =>
      Object.entries(selected?.attributes ?? {}).filter(
        ([k, val]) => k !== key && v.attributes[k] === val,
      ).length;
    return [...candidates].sort(
      (x, y) => Number(y.offers.length > 0) - Number(x.offers.length > 0) || score(y) - score(x),
    )[0];
  };

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: product.description,
    ...(product.brand ? { brand: { '@type': 'Brand', name: product.brand.name } } : {}),
    ...(hero ? { image: mediaUrl(hero.id) } : {}),
    ...(lowest
      ? {
          offers: {
            '@type': 'AggregateOffer',
            priceCurrency: 'PEN',
            lowPrice: (Number(lowest.priceMinor) / 100).toFixed(2),
            offerCount: allOffers.length,
            availability: 'https://schema.org/InStock',
          },
        }
      : {}),
  };

  return (
    <div className="mx-auto max-w-9xl px-4 py-10 sm:px-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
      <nav aria-label="Migas de pan" className="mb-4 text-[13px] text-fog">
        <ol className="flex flex-wrap items-center gap-1">
          {product.breadcrumb.map((c) => (
            <li key={c.slug} className="flex items-center gap-1">
              <Link href={`/categoria/${c.slug}`} className="hover:text-obsidian hover:underline">
                {c.name}
              </Link>
              <span aria-hidden="true">/</span>
            </li>
          ))}
          <li aria-current="page">{product.name}</li>
        </ol>
      </nav>

      <header className="mb-8">
        <h1 className="text-[40px] font-semibold leading-tight">{product.name}</h1>
        <p className="mt-1 text-[13px] font-medium uppercase tracking-wide text-fog">
          {product.brand ? `${product.brand.name} · ` : ''}
          {product.category.name}
        </p>
        <div className="mt-3">
          <ShareButtons title={product.name} />
        </div>
      </header>

      <div className="grid gap-10 lg:grid-cols-[1.05fr_0.95fr]">
        <div>
          <div className="aspect-square overflow-hidden rounded-card bg-paper">
            {hero ? (
              <Image
                src={mediaUrl(hero.id)}
                alt={hero.altText ?? product.name}
                width={720}
                height={720}
                priority
                sizes="(min-width: 1024px) 600px, 100vw"
                className="size-full object-cover"
              />
            ) : null}
          </div>
          {gallery.length > 1 ? (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label="Imágenes del producto">
              {gallery.map((m, i) => (
                <li key={m.id}>
                  <Link
                    href={buildHref(`/producto/${slug}`, { v: selected?.id, img: i })}
                    aria-label={`Ver imagen ${i + 1}`}
                    aria-current={i === imageIndex ? 'true' : undefined}
                    scroll={false}
                    className={`block overflow-hidden rounded-input border ${i === imageIndex ? 'border-obsidian' : 'border-cloud'}`}
                  >
                    <Image
                      src={mediaUrl(m.id)}
                      alt={m.altText ?? ''}
                      width={72}
                      height={72}
                      sizes="72px"
                      className="size-[72px] object-cover"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div>
          <h2 className="text-[28px] font-semibold leading-tight">Personaliza tu {product.name}</h2>
          {lowest ? (
            <p className="mt-3 text-[24px] font-semibold tabular-nums">
              {allOffers.length > 1 ? (
                <span className="mr-2 text-[15px] font-normal text-fog">Desde</span>
              ) : null}
              {formatMinor(lowest.priceMinor)}
            </p>
          ) : null}

          {attributeKeys.length > 0 ? (
            <div
              className="mt-4 border-t border-cloud"
              role="group"
              aria-label="Opciones del producto"
            >
              {attributeKeys.map((key) => {
                const values = [
                  ...new Set(product.variants.map((v) => v.attributes[key]).filter(Boolean)),
                ] as string[];
                const current = selected?.attributes[key];
                return (
                  <details key={key} className="group border-b border-cloud py-4">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 [&::-webkit-details-marker]:hidden">
                      <span className="font-semibold capitalize">{key}</span>
                      <span className="flex items-center gap-2 text-right text-iron">
                        {current ?? 'Elige una opción'}
                        <svg
                          viewBox="0 0 16 16"
                          className="size-4 transition-transform group-open:rotate-180"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          aria-hidden="true"
                        >
                          <path d="M3 6l5 5 5-5" />
                        </svg>
                      </span>
                    </summary>
                    <ul className="mt-4 space-y-3">
                      {values.map((value) => {
                        const target = bestVariantFor(key, value);
                        const available = Boolean(target && target.offers.length > 0);
                        const active = value === current;
                        if (!available) {
                          return (
                            <li
                              key={value}
                              className="rounded-input border border-dashed border-ash bg-subtle p-4"
                            >
                              <p className="font-medium">{value}</p>
                              <p className="text-[13px] text-fog">No disponible</p>
                              {firstAvailable ? (
                                <Link
                                  href={buildHref(`/producto/${slug}`, {
                                    v: firstAvailable.id,
                                    img: imageIndex || undefined,
                                  })}
                                  scroll={false}
                                  className="mt-3 block border-t border-cloud pt-3 text-[14px] underline underline-offset-2"
                                >
                                  Cambiar mi selección a una opción disponible
                                </Link>
                              ) : null}
                            </li>
                          );
                        }
                        return (
                          <li key={value}>
                            <Link
                              href={buildHref(`/producto/${slug}`, {
                                v: target!.id,
                                img: imageIndex || undefined,
                              })}
                              aria-current={active ? 'true' : undefined}
                              scroll={false}
                              className={`block rounded-input border-2 px-4 py-3.5 font-medium ${active ? 'border-obsidian' : 'border-cloud hover:border-mist'}`}
                            >
                              {value}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                );
              })}
            </div>
          ) : null}

          <section aria-labelledby="ofertas" className="mt-8">
            <h2 id="ofertas" className="text-xl font-semibold">
              {catalog ? 'Pídelo aquí' : 'Ofertas disponibles'}
            </h2>
            {!selected || selected.offers.length === 0 ? (
              <div className="mt-3">
                <EmptyState
                  title={
                    catalog
                      ? 'Sin precio publicado para esta variante'
                      : 'Sin ofertas con stock para esta variante'
                  }
                  description={
                    allOffers.length > 0
                      ? 'Prueba con otra variante: hay ofertas disponibles.'
                      : catalog
                        ? 'Ningún negocio publicó este producto por ahora.'
                        : 'Ningún vendedor tiene unidades disponibles por ahora.'
                  }
                />
              </div>
            ) : (
              <ul className="mt-3 space-y-3">
                {selected.offers.map((o) => (
                  <li key={o.listingId} className="rounded-panel border border-cloud bg-snow p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-lg font-semibold tabular-nums">
                          {formatMinor(o.priceMinor)}
                        </p>
                        <p className="text-[14px] text-steel">
                          Vendido por{' '}
                          <Link
                            href={`/tiendas/${o.merchant.slug}`}
                            className="underline underline-offset-2"
                          >
                            {o.merchant.name}
                          </Link>{' '}
                          ·{' '}
                          {o.merchant.type === 'PLATFORM'
                            ? 'Tienda oficial'
                            : o.merchant.verificationLevel === 'UNVERIFIED'
                              ? 'Vendedor nuevo (sin verificar)'
                              : o.merchant.verificationLevel === 'BUSINESS_VERIFIED'
                                ? 'Negocio verificado'
                                : 'Identidad verificada'}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-2">
                        {catalog ? (
                          o.merchant.whatsapp ? (
                            <WhatsAppButton
                              number={o.merchant.whatsapp}
                              merchantSlug={o.merchant.slug}
                              productSlug={product.slug}
                              message={orderMessage({
                                merchantName: o.merchant.name,
                                productName: product.name,
                                variant:
                                  Object.values(selected?.attributes ?? {}).join(' / ') || null,
                                price: formatMinor(o.priceMinor),
                                url: '{url}',
                              })}
                            />
                          ) : (
                            <Link
                              href={`/tiendas/${o.merchant.slug}`}
                              className="text-[14px] underline underline-offset-2"
                            >
                              Ver la tienda
                            </Link>
                          )
                        ) : !o.purchasable ? (
                          <>
                            <StatusBadge tone="info">Catálogo · aún sin ventas</StatusBadge>
                            <p className="max-w-[240px] text-right text-[13px] text-steel">
                              Esta tienda todavía no habilita compras. Puedes ver su catálogo.
                            </p>
                          </>
                        ) : (
                          <>
                            {o.availability === 'LOW_STOCK' ? (
                              <StatusBadge tone="warn">
                                ¡Últimas {o.availableQty} unidades!
                              </StatusBadge>
                            ) : (
                              <StatusBadge tone="ok">Disponible</StatusBadge>
                            )}
                            <AddToCartButton
                              listingId={o.listingId}
                              maxQuantity={o.availableQty ?? 10}
                            />
                          </>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {catalog ? (
              <Alert tone="info" className="mt-4">
                El precio, la disponibilidad y la entrega se confirman directamente con el negocio
                por WhatsApp. Al pulsar el botón se abre un mensaje con este producto ya escrito.
              </Alert>
            ) : (
              <Alert tone="info" className="mt-4">
                El envío se calcula por vendedor según tu <strong>departamento de destino</strong> y
                el peso del pedido; si la tienda ofrece recojo, puedes retirar sin costo de envío.
                Por eso no se compara solo por precio base. La disponibilidad se confirma al
                reservar el stock.
              </Alert>
            )}
          </section>

          <section aria-labelledby="descripcion" className="mt-8">
            <h2 id="descripcion" className="text-xl font-semibold">
              Descripción
            </h2>
            <p className="mt-2 whitespace-pre-line text-steel">{product.description}</p>
          </section>
        </div>
      </div>
    </div>
  );
}
