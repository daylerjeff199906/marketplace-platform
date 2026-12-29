'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import {
  formatMinor,
  parseSolesToMinor,
  type SupplierDto,
  type WarehouseDto,
} from '@marketplace/contracts';
import {
  Alert,
  Button,
  ConfirmDialog,
  SelectField,
  TextField,
  TextareaField,
} from '@marketplace/ui';
import { fieldError, toApiError } from '../lib/client';
import { ListingPicker, listingLabel } from './listing-picker';

interface Line {
  key: number;
  listing: { id: string; label: string } | null;
  warehouseId: string;
  quantity: string;
  cost: string;
}

export function PurchaseForm({
  suppliers,
  warehouses,
  today,
  initialSupplierId,
}: {
  suppliers: SupplierDto[];
  warehouses: WarehouseDto[];
  /** Fecha de hoy (AAAA-MM-DD) calculada en el servidor: evita diferencias de zona horaria al hidratar. */
  today: string;
  initialSupplierId?: string;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'seller' }).seller;
  const defaultWarehouse = warehouses.find((w) => w.isActive)?.id ?? '';
  const [lines, setLines] = useState<Line[]>([
    { key: 1, listing: null, warehouseId: defaultWarehouse, quantity: '1', cost: '' },
  ]);
  const [removing, setRemoving] = useState<number | null>(null);
  const [nextKey, setNextKey] = useState(2);
  // Una clave por formulario: si se reenvía (doble clic, red lenta) el servidor no duplica el stock.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const patch = (key: number, change: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...change } : l)));

  const parsed = lines.map((l) => ({
    qty: Number.parseInt(l.quantity, 10),
    cost: parseSolesToMinor(l.cost),
  }));
  const total = lines.reduce((sum, _l, i) => {
    const p = parsed[i]!;
    return p.cost !== null && Number.isInteger(p.qty) && p.qty > 0
      ? sum + BigInt(p.qty) * BigInt(p.cost)
      : sum;
  }, 0n);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const text = (k: string) => String(d.get(k) ?? '').trim();
    for (const [i, l] of lines.entries()) {
      const p = parsed[i]!;
      const bad =
        !l.listing || !l.warehouseId || !Number.isInteger(p.qty) || p.qty < 1 || p.cost === null;
      if (bad) {
        setError(
          new ApiError(
            400,
            'VALIDATION_FAILED',
            `Revisa la línea ${i + 1}: elige el producto, el almacén, una cantidad entera y el costo unitario (puede ser 0,00).`,
          ),
        );
        return;
      }
    }
    setPending(true);
    setError(null);
    try {
      const created = await api.createPurchase(
        {
          supplierId: text('supplierId') || null,
          reference: text('reference'),
          purchasedOn: text('purchasedOn'),
          notes: text('notes'),
          items: lines.map((l, i) => ({
            listingId: l.listing!.id,
            warehouseId: l.warehouseId,
            quantity: parsed[i]!.qty,
            unitCostMinor: parsed[i]!.cost!,
          })),
        },
        idempotencyKey,
      );
      router.push(`/purchases/${created.id}`);
      router.refresh();
    } catch (err) {
      setError(toApiError(err));
      setPending(false);
    }
  }

  if (warehouses.filter((w) => w.isActive).length === 0) {
    return (
      <Alert tone="warn" title="Primero crea un almacén">
        La mercadería recibida se guarda en un almacén. Créalo en Catálogo → Almacenes y vuelve
        aquí.
      </Alert>
    );
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="space-y-6">
      {error ? (
        <Alert tone="err" title="No se pudo registrar la compra">
          {error.message}
        </Alert>
      ) : null}
      <section className="grid gap-4 rounded-panel border border-cloud bg-snow p-5 md:grid-cols-2">
        <SelectField
          label="Proveedor"
          name="supplierId"
          defaultValue={initialSupplierId ?? ''}
          hint="Opcional: déjalo vacío para una compra sin proveedor registrado."
          error={fieldError(error, 'supplierId')}
        >
          <option value="">Sin proveedor</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Fecha de la compra"
          name="purchasedOn"
          type="date"
          required
          defaultValue={today}
          max={today}
          error={fieldError(error, 'purchasedOn')}
        />
        <TextField
          label="N.° de factura o guía"
          name="reference"
          maxLength={60}
          placeholder="F001-000123"
          error={fieldError(error, 'reference')}
        />
        <TextareaField
          label="Notas"
          name="notes"
          maxLength={1000}
          className="min-h-20"
          error={fieldError(error, 'notes')}
        />
      </section>

      <section aria-labelledby="lineas" className="space-y-3">
        <h2 id="lineas" className="text-lg font-semibold">
          Mercadería recibida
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
                  patch(l.key, {
                    listing: listing ? { id: listing.id, label: listingLabel(listing) } : null,
                  })
                }
              />
            </div>
            <SelectField
              label="Almacén"
              value={l.warehouseId}
              onChange={(e) => patch(l.key, { warehouseId: e.target.value })}
            >
              {warehouses
                .filter((w) => w.isActive)
                .map((w) => (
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
              label="Costo unitario (S/)"
              inputMode="decimal"
              placeholder="0,00"
              value={l.cost}
              onChange={(e) => patch(l.key, { cost: e.target.value })}
            />
            <Button
              variant="ghost"
              size="sm"
              disabled={lines.length === 1}
              onClick={() => setRemoving(l.key)}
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
                cost: '',
              },
            ]);
            setNextKey((n) => n + 1);
          }}
          disabled={lines.length >= 100}
        >
          Agregar otra línea
        </Button>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-cloud bg-snow p-5">
        <p className="text-lg">
          Total de la compra: <strong className="tabular-nums">{formatMinor(total)}</strong>
        </p>
        <Button type="submit" loading={pending}>
          Registrar compra y recibir stock
        </Button>
      </div>
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          setLines((ls) => ls.filter((x) => x.key !== removing));
          setRemoving(null);
        }}
        title="¿Quitar esta línea?"
        description="Se quitará de la compra junto con su cantidad y costo."
        confirmLabel="Sí, quitar"
      />
    </form>
  );
}
