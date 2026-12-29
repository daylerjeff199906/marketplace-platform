'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Minus, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import {
  SALE_PAYMENT_METHODS,
  SALE_PAYMENT_METHOD_LABELS,
  describeAttributes,
  formatMinor,
  type ListingDto,
  type SalePaymentMethodValue,
  type WarehouseDto,
} from '@marketplace/contracts';
import { Alert, Button, ConfirmDialog, TextField, TextareaField } from '@marketplace/ui';
import { CustomerPicker } from './customer-picker';
import { SaleCatalog } from './sale-catalog';
import { LineImage, useSaleDraft, type SaleLine } from './sale-draft';

const stepButton =
  'inline-flex size-9 shrink-0 items-center justify-center rounded-button border border-cloud bg-snow text-iron hover:bg-paper disabled:cursor-not-allowed disabled:opacity-40';

export function SaleForm({
  warehouses,
  today,
}: {
  warehouses: WarehouseDto[];
  /** Fecha de hoy (AAAA-MM-DD) calculada en el servidor: evita diferencias de zona horaria al hidratar. */
  today: string;
}) {
  const router = useRouter();
  const active = warehouses.filter((w) => w.isActive);
  const defaultWarehouse = active[0]?.id ?? '';
  const draft = useSaleDraft();
  const { lines, setLines, customer, setCustomer, discount, setDiscount } = draft;
  const { parsed, lineTotals, subtotal, units, discountValue, total } = draft.totals;
  const [error, setError] = useState<string | null>(null);
  /** Línea que se va a quitar, o `all` para vaciar la venta. */
  const [removing, setRemoving] = useState<SaleLine | 'all' | null>(null);
  const inSale = new Map(lines.map((l, i) => [l.listing.id, parsed[i]!.qty || 0]));
  const patch = draft.patch;

  function add(listing: ListingDto) {
    setError(null);
    draft.add(listing, defaultWarehouse);
  }

  /** Nada se guarda aquí: con los datos completos se pasa a la página de confirmación. */
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const problem = draft.problem();
    setError(problem);
    if (!problem) router.push('/sales/new/confirmar');
  }

  if (active.length === 0) {
    return (
      <Alert tone="warn" title="Primero crea un almacén">
        Las ventas descuentan del inventario de un almacén. Créalo en Catálogo → Almacenes y vuelve
        aquí.
      </Alert>
    );
  }

  return (
    <div className="grid items-start gap-6 pb-20 lg:grid-cols-[minmax(0,1fr)_360px] lg:pb-0 xl:grid-cols-[minmax(0,1fr)_400px]">
      <SaleCatalog inSale={inSale} onAdd={add} />

      <form
        id="venta"
        noValidate
        onSubmit={submit}
        aria-label="Detalle de la venta"
        className="min-w-0 space-y-4 rounded-panel border border-cloud bg-snow p-4 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">
            Detalle de la venta
            {units > 0 ? <span className="ml-2 text-[13px] text-fog">{units} u.</span> : null}
          </h2>
          {lines.length > 0 ? (
            <Button size="sm" variant="ghost" onClick={() => setRemoving('all')}>
              <Trash2 className="size-4" aria-hidden="true" />
              Vaciar
            </Button>
          ) : null}
        </div>

        {lines.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-input border border-dashed border-mist px-4 py-8 text-center">
            <ShoppingCart className="size-7 text-fog" aria-hidden="true" />
            <p className="text-steel">Toca un producto para agregarlo a la venta.</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {lines.map((l, i) => {
              const name = l.listing.product.name;
              const qty = parsed[i]!.qty;
              const available = l.listing.stock.available;
              return (
                <li key={l.key} className="space-y-2 rounded-input border border-cloud p-3">
                  <div className="flex gap-3">
                    <LineImage mediaId={l.listing.coverMediaId} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium" title={name}>
                        {name}
                      </p>
                      <p className="truncate text-[13px] text-fog">
                        {describeAttributes(l.listing.variantAttributes)} · {l.listing.sellerSku}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRemoving(l)}
                      title="Quitar"
                      aria-label={`Quitar ${name}`}
                      className={`${stepButton} hover:border-err-fg hover:text-err-fg`}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        className={stepButton}
                        disabled={!(qty > 1)}
                        onClick={() => patch(l.key, { quantity: String(qty - 1) })}
                        aria-label={`Una unidad menos de ${name}`}
                      >
                        <Minus className="size-4" aria-hidden="true" />
                      </button>
                      <input
                        inputMode="numeric"
                        value={l.quantity}
                        onChange={(e) => patch(l.key, { quantity: e.target.value })}
                        aria-label={`Cantidad de ${name}`}
                        className="h-9 w-12 rounded-input border border-mist bg-snow text-center tabular-nums"
                      />
                      <button
                        type="button"
                        className={stepButton}
                        onClick={() => patch(l.key, { quantity: String((qty || 0) + 1) })}
                        aria-label={`Una unidad más de ${name}`}
                      >
                        <Plus className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                    <label className="flex items-center gap-1 text-[13px] text-fog">
                      S/
                      <input
                        inputMode="decimal"
                        value={l.price}
                        onChange={(e) => patch(l.key, { price: e.target.value })}
                        aria-label={`Precio unitario de ${name}`}
                        className="h-9 w-20 rounded-input border border-mist bg-snow px-2 text-right text-[14px] text-obsidian tabular-nums"
                      />
                    </label>
                    <p className="ml-auto font-semibold tabular-nums">
                      {formatMinor(lineTotals[i]!)}
                    </p>
                  </div>

                  {active.length > 1 ? (
                    <select
                      value={l.warehouseId}
                      onChange={(e) => patch(l.key, { warehouseId: e.target.value })}
                      aria-label={`Almacén de ${name}`}
                      className="block h-9 w-full rounded-input border border-mist bg-snow px-2 text-[13px]"
                    >
                      {active.map((w) => (
                        <option key={w.id} value={w.id}>
                          Sale de: {w.name}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  {qty > available ? (
                    <p className="text-[13px] text-err-fg">Solo hay {available} u. disponibles.</p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}

        <div>
          <span className="mb-1 block text-sm font-medium">Cliente (opcional)</span>
          <CustomerPicker value={customer} onPick={setCustomer} />
        </div>

        <fieldset>
          <legend className="mb-1 text-sm font-medium">Medio de pago</legend>
          <div className="flex flex-wrap gap-2">
            {SALE_PAYMENT_METHODS.map((m) => (
              <label
                key={m}
                className="inline-flex min-h-9 cursor-pointer items-center rounded-button border border-cloud px-3 text-[14px] hover:bg-paper has-[:checked]:border-forest has-[:checked]:bg-lime-wash has-[:checked]:font-medium has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-forest"
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  value={m}
                  checked={draft.paymentMethod === m}
                  onChange={() => draft.setPaymentMethod(m as SalePaymentMethodValue)}
                  className="sr-only"
                />
                {SALE_PAYMENT_METHOD_LABELS[m]}
              </label>
            ))}
          </div>
          <p className="mt-1 text-[13px] text-fog">
            Solo informativo: tu negocio cobra por su cuenta.
          </p>
        </fieldset>

        <div className="grid grid-cols-2 gap-3">
          <TextField
            label="Fecha"
            type="date"
            required
            value={draft.soldOn || today}
            onChange={(e) => draft.setSoldOn(e.target.value)}
            max={today}
          />
          <TextField
            label="Descuento (S/)"
            inputMode="decimal"
            placeholder="0,00"
            value={discount}
            onChange={(e) => setDiscount(e.target.value)}
            error={discountValue > subtotal ? 'Es mayor que el subtotal' : undefined}
          />
        </div>

        <details open={draft.notes !== '' || undefined}>
          <summary className="cursor-pointer text-sm font-medium">Agregar una nota</summary>
          <TextareaField
            label="Notas"
            value={draft.notes}
            onChange={(e) => draft.setNotes(e.target.value)}
            maxLength={1000}
            className="mt-2 min-h-20"
          />
        </details>

        {/* Total y botón siempre a la vista aunque el detalle tenga scroll propio. */}
        <div className="space-y-3 bg-snow lg:sticky lg:-bottom-4 lg:-mx-4 lg:-mb-4 lg:border-t lg:border-cloud lg:p-4">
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
            <div className="flex justify-between border-t border-cloud pt-2 text-lg font-semibold">
              <dt>Total</dt>
              <dd className="tabular-nums">{formatMinor(total)}</dd>
            </div>
          </dl>

          {error ? (
            <Alert tone="err" title="Falta algo para continuar">
              {error}
            </Alert>
          ) : null}
          <Button className="w-full" onClick={(e) => e.currentTarget.form?.requestSubmit()}>
            Continuar y revisar
          </Button>
        </div>
      </form>

      {lines.length > 0 ? (
        <a
          href="#venta"
          className="fixed inset-x-4 bottom-4 z-10 flex min-h-12 items-center justify-between gap-3 rounded-button border border-lime bg-lime px-4 font-semibold text-obsidian lg:hidden"
        >
          <span>Ver venta · {units} u.</span>
          <span className="tabular-nums">{formatMinor(total)}</span>
        </a>
      ) : null}

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (removing === 'all') setLines([]);
          else if (removing) setLines((ls) => ls.filter((l) => l.key !== removing.key));
          setRemoving(null);
        }}
        title={removing === 'all' ? '¿Vaciar la venta?' : '¿Quitar este producto?'}
        description={
          removing === 'all'
            ? 'Se quitarán todos los productos de la venta.'
            : removing
              ? `Se quitará «${removing.listing.product.name}» de la venta.`
              : undefined
        }
        confirmLabel={removing === 'all' ? 'Sí, vaciar' : 'Sí, quitar'}
      />
    </div>
  );
}
