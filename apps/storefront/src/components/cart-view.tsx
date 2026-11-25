'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { describeAttributes, formatMinor, type CartDto } from '@marketplace/contracts';
import { Alert, Button, EmptyState, StatusBadge, buttonClasses } from '@marketplace/ui';
import { mediaUrl } from '../lib/catalog';

export function CartView({ cart }: { cart: CartDto }) {
  const router = useRouter();
  const api = createApiClient({ app: 'storefront' }).buyer;
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(id: string, action: () => Promise<unknown>) {
    setPending(id);
    setError(null);
    try {
      await action();
      router.refresh();
    } catch (e) {
      setError(
        e instanceof ApiError ? e.message : 'No pudimos actualizar el carrito. Intenta de nuevo.',
      );
    } finally {
      setPending(null);
    }
  }

  if (cart.groups.length === 0) {
    return (
      <EmptyState
        title="Tu carrito está vacío"
        description="Explora el catálogo y agrega productos de uno o varios vendedores."
        action={
          <Link href="/buscar" className={buttonClasses('primary')}>
            Explorar productos
          </Link>
        }
      />
    );
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
      <div className="space-y-5">
        <div aria-live="polite">{error ? <Alert tone="err">{error}</Alert> : null}</div>
        {cart.hasUnavailable ? (
          <Alert tone="warn" title="Algunos productos ya no se pueden comprar">
            Quítalos o ajusta la cantidad para continuar. No se suman al total.
          </Alert>
        ) : null}
        {cart.groups.map((g) => (
          <section
            key={g.merchant.id}
            aria-labelledby={`m-${g.merchant.id}`}
            className="rounded-[12px] border border-cloud bg-snow p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id={`m-${g.merchant.id}`} className="text-lg font-semibold">
                <Link href={`/tiendas/${g.merchant.slug}`} className="hover:underline">
                  {g.merchant.name}
                </Link>
              </h2>
              <p className="text-[13px] text-fog">
                {g.merchant.type === 'PLATFORM' ? 'Tienda oficial' : 'Vendedor independiente'} ·
                pedido y envío por separado
              </p>
            </div>
            <ul className="mt-4 divide-y divide-cloud">
              {g.lines.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center gap-4 py-4">
                  <div className="size-20 shrink-0 overflow-hidden rounded-input border border-cloud bg-paper">
                    {l.coverMediaId ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={mediaUrl(l.coverMediaId)}
                        alt=""
                        width={80}
                        height={80}
                        loading="lazy"
                        className="size-full object-cover"
                      />
                    ) : null}
                  </div>
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/producto/${l.productSlug}`}
                      className="font-medium hover:underline"
                    >
                      {l.productName}
                    </Link>
                    <p className="text-[13px] text-fog">
                      {describeAttributes(l.variantAttributes)}
                    </p>
                    <p className="mt-1 text-[14px] tabular-nums">
                      {formatMinor(l.unitPriceMinor)} c/u
                    </p>
                    {l.unavailableReason ? (
                      <p className="mt-1">
                        <StatusBadge tone="err">{l.unavailableReason}</StatusBadge>
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor={`q-${l.id}`} className="sr-only">
                      Cantidad de {l.productName}
                    </label>
                    <input
                      id={`q-${l.id}`}
                      type="number"
                      min={1}
                      max={Math.max(1, Math.min(20, l.available))}
                      defaultValue={l.quantity}
                      disabled={pending === l.id}
                      onBlur={(e) => {
                        const q = Number(e.target.value);
                        if (Number.isInteger(q) && q >= 1 && q !== l.quantity) {
                          void run(l.id, () => api.setCartQuantity(l.id, q));
                        }
                      }}
                      className="w-16 rounded-input border border-mist bg-snow px-2 py-2.5 text-center text-[15px]"
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending === l.id}
                      aria-label={`Quitar ${l.productName}`}
                      onClick={() => void run(l.id, () => api.removeFromCart(l.id))}
                    >
                      Quitar
                    </Button>
                  </div>
                  <p className="w-28 text-right font-medium tabular-nums">
                    {formatMinor(l.lineTotalMinor)}
                  </p>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-right text-[14px] text-steel">
              Subtotal {g.merchant.name}:{' '}
              <span className="font-medium tabular-nums">{formatMinor(g.subtotalMinor)}</span>
            </p>
          </section>
        ))}
      </div>

      <aside
        className="h-fit space-y-4 rounded-[12px] border border-cloud bg-snow p-6"
        aria-label="Resumen"
      >
        <h2 className="text-lg font-semibold">Resumen</h2>
        <dl className="space-y-2 text-[15px]">
          <div className="flex justify-between">
            <dt className="text-steel">Productos ({cart.itemCount})</dt>
            <dd className="tabular-nums">{formatMinor(cart.subtotalMinor)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-steel">Envío</dt>
            <dd className="text-right text-fog">Según tu destino y el peso</dd>
          </div>
        </dl>
        <p className="text-[13px] text-fog">
          Cada vendedor cobra y despacha su propio pedido; verás el desglose por vendedor antes de
          confirmar.
        </p>
        {cart.itemCount > 0 ? (
          <Link href="/checkout" className={buttonClasses('primary', 'md', 'w-full')}>
            Continuar al checkout
          </Link>
        ) : (
          <span className={buttonClasses('primary', 'md', 'w-full')} aria-disabled="true">
            Continuar al checkout
          </span>
        )}
      </aside>
    </div>
  );
}
