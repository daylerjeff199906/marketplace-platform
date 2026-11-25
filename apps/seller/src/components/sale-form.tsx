'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import {
  SALE_PAYMENT_METHODS,
  SALE_PAYMENT_METHOD_LABELS,
  formatMinor,
  parseSolesToMinor,
  type SalePaymentMethodValue,
  type WarehouseDto,
} from '@marketplace/contracts';
import { Alert, Button, SelectField, TextField, TextareaField } from '@marketplace/ui';
import { fieldError, toApiError } from '../lib/client';
import { CustomerPicker, type PickedCustomer } from './customer-picker';
import { ListingPicker, listingLabel } from './listing-picker';

interface Line {
  key: number;
  listing: { id: string; label: string; available: number } | null;
  warehouseId: string;
  quantity: string;
  price: string;
}

/** 1250 → «12,50»: el precio de la oferta como texto editable. */
const soles = (minor: string) => (Number(minor) / 100).toFixed(2).replace('.', ',');

export function SaleForm({
  warehouses,
  today,
}: {
  warehouses: WarehouseDto[];
  /** Fecha de hoy (AAAA-MM-DD) calculada en el servidor: evita diferencias de zona horaria al hidratar. */
  today: string;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'seller' }).seller;
  const active = warehouses.filter((w) => w.isActive);
  const defaultWarehouse = active[0]?.id ?? '';
  const [lines, setLines] = useState<Line[]>([
    { key: 1, listing: null, warehouseId: defaultWarehouse, quantity: '1', price: '' },
  ]);
  const [nextKey, setNextKey] = useState(2);
  const [customer, setCustomer] = useState<PickedCustomer | null>(null);
  const [discount, setDiscount] = useState('');
  // Una clave por formulario: si se reenvía (doble clic, red lenta) el servidor no descuenta dos veces.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const patch = (key: number, change: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...change } : l)));

  const parsed = lines.map((l) => ({
    qty: Number.parseInt(l.quantity, 10),
    price: parseSolesToMinor(l.price),
  }));
  const subtotal = lines.reduce((sum, _l, i) => {
    const p = parsed[i]!;
    return p.price !== null && Number.isInteger(p.qty) && p.qty > 0
      ? sum + BigInt(p.qty) * BigInt(p.price)
      : sum;
  }, 0n);
  const discountMinor = discount.trim() === '' ? '0' : parseSolesToMinor(discount);
  const discountValue = discountMinor === null ? 0n : BigInt(discountMinor);
  const total = subtotal > discountValue ? subtotal - discountValue : 0n;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const text = (k: string) => String(d.get(k) ?? '').trim();
    for (const [i, l] of lines.entries()) {
      const p = parsed[i]!;
      if (
        !l.listing ||
        !l.warehouseId ||
        !Number.isInteger(p.qty) ||
        p.qty < 1 ||
        p.price === null
      ) {
        setError(
          new ApiError(
            400,
            'VALIDATION_FAILED',
            `Revisa la línea ${i + 1}: elige el producto, el almacén, una cantidad entera y el precio (puede ser 0,00).`,
          ),
        );
        return;
      }
    }
    if (discountMinor === null) {
      setError(new ApiError(400, 'VALIDATION_FAILED', 'El descuento no es un importe válido.'));
      return;
    }
    setPending(true);
    setError(null);
    try {
      const created = await api.createSale(
        {
          customerId: customer?.id ?? null,
          soldOn: text('soldOn'),
          paymentMethod: text('paymentMethod') as SalePaymentMethodValue,
          discountMinor,
          notes: text('notes'),
          items: lines.map((l, i) => ({
            listingId: l.listing!.id,
            warehouseId: l.warehouseId,
            quantity: parsed[i]!.qty,
            unitPriceMinor: parsed[i]!.price!,
          })),
        },
        idempotencyKey,
      );
      router.push(`/sales/${created.id}`);
      router.refresh();
    } catch (err) {
      setError(toApiError(err));
      setPending(false);
    }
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
    <form noValidate onSubmit={(e) => void submit(e)} className="space-y-6">
      {error ? (
        <Alert tone="err" title="No se pudo registrar la venta">
          {error.message}
        </Alert>
      ) : null}

      <section aria-labelledby="lineas" className="space-y-3">
        <h2 id="lineas" className="text-lg font-semibold">
          Productos vendidos
        </h2>
        {lines.map((l, i) => (
          <div
            key={l.key}
            className="grid items-end gap-3 rounded-panel border border-cloud bg-snow p-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_90px_120px_auto]"
          >
            <div>
              <span className="mb-1 block text-sm font-medium">Producto</span>
              <ListingPicker
                value={l.listing?.label ?? null}
                onPick={(listing) =>
                  patch(
                    l.key,
                    listing
                      ? {
                          listing: {
                            id: listing.id,
                            label: listingLabel(listing),
                            available: listing.stock.available,
                          },
                          price: soles(listing.priceMinor),
                        }
                      : { listing: null, price: '' },
                  )
                }
              />
              {l.listing ? (
                <span className="mt-1 block text-[13px] text-fog">
                  Disponible: {l.listing.available} u. en total
                </span>
              ) : null}
            </div>
            <SelectField
              label="Almacén"
              value={l.warehouseId}
              onChange={(e) => patch(l.key, { warehouseId: e.target.value })}
            >
              {active.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </SelectField>
            <TextField
              label="Cantidad"
              inputMode="numeric"
              value={l.quantity}
              onChange={(e) => patch(l.key, { quantity: e.target.value })}
            />
            <TextField
              label="Precio unitario (S/)"
              inputMode="decimal"
              placeholder="0,00"
              value={l.price}
              onChange={(e) => patch(l.key, { price: e.target.value })}
            />
            <Button
              variant="ghost"
              size="sm"
              disabled={lines.length === 1}
              onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
              aria-label={`Quitar la línea ${i + 1}`}
            >
              Quitar
            </Button>
          </div>
        ))}
        <Button
          variant="secondary"
          onClick={() => {
            setLines((ls) => [
              ...ls,
              {
                key: nextKey,
                listing: null,
                warehouseId: defaultWarehouse,
                quantity: '1',
                price: '',
              },
            ]);
            setNextKey((n) => n + 1);
          }}
          disabled={lines.length >= 100}
        >
          Agregar otra línea
        </Button>
      </section>

      <section className="grid gap-4 rounded-panel border border-cloud bg-snow p-5 md:grid-cols-2">
        <div>
          <span className="mb-1 block text-sm font-medium">Cliente</span>
          <CustomerPicker value={customer} onPick={setCustomer} />
          <span className="mt-1 block text-[13px] text-fog">
            Opcional: así queda en su historial.
          </span>
        </div>
        <TextField
          label="Fecha de la venta"
          name="soldOn"
          type="date"
          required
          defaultValue={today}
          max={today}
          error={fieldError(error, 'soldOn')}
        />
        <SelectField
          label="Medio de pago"
          name="paymentMethod"
          defaultValue="CASH"
          hint="Solo informativo: tu negocio cobra por su cuenta."
          error={fieldError(error, 'paymentMethod')}
        >
          {SALE_PAYMENT_METHODS.map((m) => (
            <option key={m} value={m}>
              {SALE_PAYMENT_METHOD_LABELS[m]}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Descuento total (S/)"
          inputMode="decimal"
          placeholder="0,00"
          value={discount}
          onChange={(e) => setDiscount(e.target.value)}
          error={
            fieldError(error, 'discountMinor') ??
            (discountValue > subtotal ? 'Es mayor que el subtotal' : undefined)
          }
        />
        <TextareaField
          label="Notas"
          name="notes"
          maxLength={1000}
          className="min-h-20 md:col-span-2"
          error={fieldError(error, 'notes')}
        />
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-cloud bg-snow p-5">
        <dl className="text-[15px]">
          <div className="flex gap-3">
            <dt className="text-steel">Subtotal</dt>
            <dd className="tabular-nums">{formatMinor(subtotal)}</dd>
          </div>
          {discountValue > 0n ? (
            <div className="flex gap-3">
              <dt className="text-steel">Descuento</dt>
              <dd className="tabular-nums">- {formatMinor(discountValue)}</dd>
            </div>
          ) : null}
          <div className="flex gap-3 text-lg">
            <dt>Total</dt>
            <dd className="font-semibold tabular-nums">{formatMinor(total)}</dd>
          </div>
        </dl>
        <Button type="submit" loading={pending}>
          Registrar venta y descontar stock
        </Button>
      </div>
    </form>
  );
}
