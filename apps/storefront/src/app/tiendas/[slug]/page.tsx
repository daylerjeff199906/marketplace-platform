import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ApiError } from '@marketplace/api-client';
import { Alert } from '@marketplace/ui';
import { CatalogListing } from '../../../components/catalog-listing';
import { MerchantLogo } from '../../../components/merchant-logo';
import { WhatsAppButton } from '../../../components/whatsapp-button';
import { getConfig, serverApi } from '../../../lib/api';
import { formatMinor, formatWeight, storeMessage } from '@marketplace/contracts';
import { listingParams } from '../../../lib/catalog';
import { shareMetadata } from '../../../lib/share';

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function load(slug: string) {
  try {
    return await (await serverApi()).public.merchant(slug);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const merchant = await load(slug).catch(() => null);
  if (!merchant) return { title: 'Tienda' };
  const appName = (await getConfig())?.appName ?? 'AquíYa';
  return shareMetadata({
    appName,
    title: merchant.name,
    description: merchant.description?.trim() || `Productos de ${merchant.name} en ${appName}.`,
    path: `/tiendas/${slug}`,
    // El logo es cuadrado y pequeño: tarjeta compacta. Sin logo se usa la imagen de la marca.
    ...(merchant.logoSha256
      ? {
          image: {
            url: `/api/v1/merchants/${slug}/logo?v=${merchant.logoSha256.slice(0, 12)}`,
          },
          card: 'summary' as const,
        }
      : {}),
  });
}

export default async function MerchantPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const [merchant, config] = await Promise.all([load(slug), getConfig()]);
  if (!merchant) notFound();
  const catalog = config?.salesMode === 'catalog';
  const listing = listingParams(await searchParams);
  const shipping = catalog
    ? null
    : await (await serverApi()).public.merchantShipping(slug).catch(() => null);
  return (
    <div className="mx-auto max-w-9xl px-4 py-12 sm:px-6">
      <div className="flex flex-col gap-5 rounded-card border border-cloud bg-snow p-6 sm:flex-row sm:items-center sm:p-8">
        <MerchantLogo
          name={merchant.name}
          slug={merchant.slug}
          logoSha256={merchant.logoSha256}
          official={merchant.type === 'PLATFORM'}
          size={88}
        />
        <div className="min-w-0">
          <p className="inline-flex rounded-badge border border-cloud px-2.5 py-1 text-[13px] text-iron">
            {merchant.type === 'PLATFORM'
              ? 'Tienda oficial'
              : merchant.verificationLevel === 'BUSINESS_VERIFIED'
                ? 'Negocio verificado'
                : merchant.verificationLevel === 'IDENTITY_VERIFIED'
                  ? 'Identidad verificada'
                  : 'Vendedor nuevo · sin verificar'}
          </p>
          <h1 className="mt-2 text-[36px] font-semibold leading-tight">{merchant.name}</h1>
          <p className="mt-1 max-w-2xl text-steel">
            {merchant.description ?? 'Esta tienda aún no agregó una descripción.'}
          </p>
          {catalog && merchant.whatsapp ? (
            <WhatsAppButton
              number={merchant.whatsapp}
              merchantSlug={merchant.slug}
              message={storeMessage(merchant.name, '{url}')}
              label="Escribir por WhatsApp"
              className="mt-4"
            />
          ) : null}
        </div>
      </div>
      {!catalog && !merchant.acceptsOrders ? (
        <Alert tone="info" title="Catálogo en preparación" className="mt-4">
          Esta tienda muestra sus productos, pero todavía no habilita compras. Vuelve pronto.
        </Alert>
      ) : null}
      {merchant.businessHours || merchant.shippingPolicy || merchant.returnPolicy ? (
        <dl className="mt-4 grid gap-4 rounded-card border border-cloud bg-snow p-6 text-[14px] sm:grid-cols-3">
          {merchant.businessHours ? (
            <div>
              <dt className="font-semibold">Horario de atención</dt>
              <dd className="mt-1 whitespace-pre-line text-steel">{merchant.businessHours}</dd>
            </div>
          ) : null}
          {merchant.shippingPolicy ? (
            <div>
              <dt className="font-semibold">Envíos</dt>
              <dd className="mt-1 whitespace-pre-line text-steel">{merchant.shippingPolicy}</dd>
            </div>
          ) : null}
          {merchant.returnPolicy ? (
            <div>
              <dt className="font-semibold">Cambios y devoluciones</dt>
              <dd className="mt-1 whitespace-pre-line text-steel">{merchant.returnPolicy}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      <h2 className="mt-12 mb-6 text-[32px] font-semibold leading-tight">
        {catalog ? 'Productos' : 'Ofertas'}
      </h2>
      {shipping && (shipping.rates.length > 0 || shipping.pickup) ? (
        <section
          aria-labelledby="envios"
          className="mt-4 rounded-card border border-cloud bg-snow p-6 text-[14px]"
        >
          <h2 id="envios" className="text-[18px] font-semibold">
            Envíos
          </h2>
          <p className="mt-1 text-steel">
            El costo depende del <strong>departamento de destino</strong>
            {shipping.rates.some((r) => r.baseWeightGrams !== null) ? ' y del peso del pedido' : ''}
            . Lo verás calculado antes de pagar.
          </p>
          {shipping.rates.length > 0 ? (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[420px] text-left">
                <caption className="sr-only">Costos de envío por destino</caption>
                <thead>
                  <tr className="border-b border-cloud text-[13px] text-fog">
                    <th className="py-2 pr-4 font-medium">Destino</th>
                    <th className="py-2 pr-4 font-medium">Costo</th>
                    <th className="py-2 pr-4 font-medium">Detalle</th>
                  </tr>
                </thead>
                <tbody>
                  {shipping.rates.map((r) => (
                    <tr key={r.department} className="border-b border-cloud last:border-0">
                      <td className="py-2 pr-4 font-medium">{r.departmentName}</td>
                      <td className="py-2 pr-4 tabular-nums">{formatMinor(r.priceMinor)}</td>
                      <td className="py-2 pr-4 text-steel">
                        {[
                          r.baseWeightGrams !== null
                            ? `incluye hasta ${formatWeight(r.baseWeightGrams)}${BigInt(r.extraPerKgMinor) > 0n ? `, +${formatMinor(r.extraPerKgMinor)} por kg extra` : ''}`
                            : null,
                          r.freeOverMinor ? `gratis desde ${formatMinor(r.freeOverMinor)}` : null,
                          r.maxWeightGrams !== null
                            ? `hasta ${formatWeight(r.maxWeightGrams)}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'tarifa plana'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {shipping.pickup ? (
            <p className="mt-3">
              <strong>Recojo en tienda</strong> disponible, sin costo de envío
              {shipping.pickupHours ? ` · Horario: ${shipping.pickupHours}` : ''}. Elígelo en el
              checkout.
            </p>
          ) : null}
        </section>
      ) : null}
      <CatalogListing
        basePath={`/tiendas/${slug}`}
        params={listing}
        fixed={{ merchant: slug }}
        showQuery
      />
    </div>
  );
}
