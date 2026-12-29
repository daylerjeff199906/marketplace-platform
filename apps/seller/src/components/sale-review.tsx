'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import { createApiClient, type ApiError } from '@marketplace/api-client';
import {
  SALE_PAYMENT_METHOD_LABELS,
  describeAttributes,
  formatMinor,
  type WarehouseDto,
} from '@marketplace/contracts';
import { Alert, Button, buttonClasses } from '@marketplace/ui';
import { toApiError } from '../lib/client';
import { LineImage, useSaleDraft } from './sale-draft';

/** Resumen de la venta antes de guardarla. Recién al confirmar se registra y se descuenta el stock. */
export function SaleReview({ warehouses, today }: { warehouses: WarehouseDto[]; today: string }) {
  const router = useRouter();
  const draft = useSaleDraft();
  const { lines, customer, notes, paymentMethod } = draft;
  const { parsed, lineTotals, subtotal, discountMinor, discountValue, total } = draft.totals;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const incomplete = draft.problem() !== null;
  const soldOn = draft.soldOn || today;

  // Al recargar o entrar directo no hay venta en preparación: se vuelve a armarla.
  useEffect(() => {
    if (incomplete) router.replace('/sales/new');
  }, [incomplete, router]);

  if (incomplete || discountMinor === null) return null;

  async function register() {
    setPending(true);
    setError(null);
    try {
      const created = await createApiClient({ app: 'seller' }).seller.createSale(
        {
          customerId: customer?.id ?? null,
          soldOn,
          paymentMethod,
          discountMinor: discountMinor!,
          notes: notes.trim(),
          items: lines.map((l, i) => ({
            listingId: l.listing.id,
            warehouseId: l.warehouseId,
            quantity: parsed[i]!.qty,
            unitPriceMinor: parsed[i]!.price!,
          })),
        },
        draft.idempotencyKey,
      );
      // `replace`: «atrás» desde el detalle no vuelve a una confirmación ya enviada.
      router.replace(`/sales/${created.id}`);
      router.refresh();
    } catch (e) {
      setError(toApiError(e));
      setPending(false);
    }
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <section
        aria-labelledby="productos"
        className="min-w-0 rounded-panel border border-cloud bg-snow"
      >
        <h2 id="productos" className="border-b border-cloud px-5 py-4 text-lg font-semibold">
          Productos
        </h2>
        <ul>
          {lines.map((l, i) => (
            <li
              key={l.key}
              className="flex items-center gap-3 border-b border-cloud px-5 py-3 last:border-0 even:bg-stripe"
            >
              <LineImage mediaId={l.listing.coverMediaId} />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{l.listing.product.name}</p>
                <p className="truncate text-[13px] text-fog">
                  {describeAttributes(l.listing.variantAttributes)} · {l.listing.sellerSku}
                  {warehouses.length > 1
                    ? ` · Sale de ${warehouses.find((w) => w.id === l.warehouseId)?.name ?? ''}`
                    : ''}
                </p>
                <p className="text-[13px] tabular-nums text-steel">
                  {parsed[i]!.qty} × {formatMinor(BigInt(parsed[i]!.price!))}
                </p>
              </div>
              <p className="text-right font-semibold tabular-nums">{formatMinor(lineTotals[i]!)}</p>
            </li>
          ))}
        </ul>
      </section>

      <aside className="min-w-0 space-y-4 rounded-panel border border-cloud bg-snow p-5">
        <h2 className="text-lg font-semibold">Resumen</h2>
        <dl className="space-y-3 text-[14px]">
          <div>
            <dt className="text-[13px] text-fog">Cliente</dt>
            <dd>{customer?.name ?? 'Sin cliente'}</dd>
          </div>
          <div>
            <dt className="text-[13px] text-fog">Medio de pago</dt>
            <dd>{SALE_PAYMENT_METHOD_LABELS[paymentMethod]}</dd>
          </div>
          <div>
            <dt className="text-[13px] text-fog">Fecha</dt>
            <dd>
              {new Date(`${soldOn}T00:00:00`).toLocaleDateString('es-PE', { dateStyle: 'long' })}
            </dd>
          </div>
          {notes.trim() ? (
            <div>
              <dt className="text-[13px] text-fog">Notas</dt>
              <dd className="whitespace-pre-line">{notes.trim()}</dd>
            </div>
          ) : null}
        </dl>

        <dl className="space-y-1 rounded-input bg-paper p-3">
          <div className="flex justify-between">
            <dt className="text-steel">Subtotal</dt>
            <dd className="tabular-nums">{formatMinor(subtotal)}</dd>
          </div>
          {discountValue > 0n ? (
            <div className="flex justify-between">
              <dt className="text-steel">Descuento</dt>
              <dd className="tabular-nums">- {formatMinor(discountValue)}</dd>
            </div>
          ) : null}
          <div className="flex justify-between border-t border-cloud pt-2 text-xl font-semibold">
            <dt>Total a cobrar</dt>
            <dd className="tabular-nums">{formatMinor(total)}</dd>
          </div>
        </dl>

        {error ? (
          <Alert tone="err" title="No se pudo registrar la venta">
            {error.message}
          </Alert>
        ) : null}
        <Button className="w-full" loading={pending} onClick={() => void register()}>
          <Check className="size-4" aria-hidden="true" />
          Confirmar venta
        </Button>
        <Link href="/sales/new" className={buttonClasses('secondary', 'md', 'w-full')}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          Volver a editar
        </Link>
      </aside>
    </div>
  );
}
