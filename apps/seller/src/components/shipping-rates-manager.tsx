'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import {
  PERU_DEPARTMENTS,
  formatMinor,
  formatWeight,
  parseSolesToMinor,
  type ShippingRateDto,
} from '@marketplace/contracts';
import {
  Alert,
  Button,
  ConfirmDialog,
  DataTable,
  Dialog,
  EmptyState,
  SelectField,
  StatusBadge,
  TextField,
} from '@marketplace/ui';
import { fieldError, toApiError } from '../lib/client';

const centsToText = (minor: string) => (Number(minor) / 100).toFixed(2).replace('.', ',');
const gramsToKgText = (g: number | null) =>
  g === null ? '' : (g / 1000).toString().replace('.', ',');
/** «1,5» → 1500 g; vacío → null; inválido → undefined. */
function kgToGrams(text: string): number | null | undefined {
  const t = text.trim();
  if (t === '') return null;
  if (!/^\d{1,4}([.,]\d{1,3})?$/.test(t)) return undefined;
  const g = Math.round(Number(t.replace(',', '.')) * 1000);
  return g >= 1 && g <= 1_000_000 ? g : undefined;
}

export function ShippingRatesManager({
  rates,
  canManage,
}: {
  rates: ShippingRateDto[];
  canManage: boolean;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'seller' }).seller;
  const [editing, setEditing] = useState<ShippingRateDto | 'new' | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [removing, setRemoving] = useState<ShippingRateDto | null>(null);
  const current = editing && editing !== 'new' ? editing : null;
  const used = new Set(rates.map((r) => r.department));

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const price = parseSolesToMinor(String(d.get('price') ?? ''));
    const freeRaw = String(d.get('freeOver') ?? '').trim();
    const free = freeRaw ? parseSolesToMinor(freeRaw) : null;
    const baseWeight = kgToGrams(String(d.get('baseKg') ?? ''));
    const maxWeight = kgToGrams(String(d.get('maxKg') ?? ''));
    const extraRaw = String(d.get('extraPerKg') ?? '').trim();
    const extra = extraRaw ? parseSolesToMinor(extraRaw) : '0';
    if (baseWeight === undefined || maxWeight === undefined || !extra) {
      setError(
        new ApiError(
          400,
          'VALIDATION_FAILED',
          'Revisa los pesos (kg) y el costo por kg adicional.',
          {
            fields: { baseWeightGrams: ['Peso no válido'] },
          },
        ),
      );
      return;
    }
    if (!price || (freeRaw && !free)) {
      setError(
        new ApiError(
          400,
          'VALIDATION_FAILED',
          'Usa importes válidos en soles, por ejemplo 15,00.',
          {
            fields: { priceMinor: ['Importe no válido'] },
          },
        ),
      );
      return;
    }
    setPending(true);
    setError(null);
    try {
      await api.saveShippingRate({
        department: current?.department ?? String(d.get('department') ?? ''),
        priceMinor: price,
        freeOverMinor: free,
        baseWeightGrams: baseWeight,
        extraPerKgMinor: baseWeight === null ? '0' : extra,
        maxWeightGrams: maxWeight,
        isActive: d.get('isActive') === 'on',
      });
      setEditing(null);
      setNotice('Tarifa guardada.');
      router.refresh();
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setPending(false);
    }
  }

  async function remove(r: ShippingRateDto) {
    setPending(true);
    setNotice(null);
    try {
      await api.deleteShippingRate(r.id);
      setNotice('Tarifa eliminada: ya no despachas a ese destino.');
      router.refresh();
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {canManage ? (
        <div className="mb-4 flex justify-end">
          <Button
            onClick={() => {
              setError(null);
              setEditing('new');
            }}
          >
            Nueva tarifa
          </Button>
        </div>
      ) : null}
      <div aria-live="polite" className="space-y-3">
        {notice ? <Alert tone="ok">{notice}</Alert> : null}
        {error && editing === null ? <Alert tone="err">{error.message}</Alert> : null}
      </div>
      <DataTable<ShippingRateDto>
        caption="Tarifas de envío por departamento"
        rows={rates}
        rowKey={(r) => r.id}
        empty={
          <EmptyState
            title="Aún no despachas a ningún destino"
            description="Sin tarifa, los compradores no podrán pagar pedidos tuyos. Define al menos una (por ejemplo Lima, o «Resto del país»)."
          />
        }
        columns={[
          {
            key: 'dep',
            header: 'Destino',
            cell: (r) => <span className="font-medium">{r.departmentName}</span>,
          },
          {
            key: 'price',
            header: 'Costo de envío',
            className: 'tabular-nums',
            cell: (r) => formatMinor(r.priceMinor),
          },
          {
            key: 'w',
            header: 'Por peso',
            cell: (r) =>
              r.baseWeightGrams === null ? (
                <span className="text-fog">Tarifa plana</span>
              ) : (
                <span className="text-[13px]">
                  Hasta {formatWeight(r.baseWeightGrams)} incluidos
                  <span className="block text-fog">
                    + {formatMinor(r.extraPerKgMinor)} por kg extra
                  </span>
                </span>
              ),
          },
          {
            key: 'max',
            header: 'Peso máx.',
            className: 'tabular-nums',
            cell: (r) => (r.maxWeightGrams === null ? '—' : formatWeight(r.maxWeightGrams)),
          },
          {
            key: 'free',
            header: 'Gratis desde',
            className: 'tabular-nums',
            cell: (r) => (r.freeOverMinor ? formatMinor(r.freeOverMinor) : '—'),
          },
          {
            key: 'st',
            header: 'Estado',
            cell: (r) =>
              r.isActive ? (
                <StatusBadge tone="ok">Activa</StatusBadge>
              ) : (
                <StatusBadge tone="info">Inactiva</StatusBadge>
              ),
          },
          {
            key: 'act',
            header: 'Acciones',
            cell: (r) =>
              canManage ? (
                <span className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setError(null);
                      setEditing(r);
                    }}
                  >
                    Editar
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={pending}
                    aria-label={`Eliminar tarifa ${r.departmentName}`}
                    onClick={() => setRemoving(r)}
                  >
                    Eliminar
                  </Button>
                </span>
              ) : (
                <span className="text-[13px] text-fog">Solo lectura</span>
              ),
          },
        ]}
      />

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) void remove(removing).then(() => setRemoving(null));
        }}
        title="¿Eliminar esta tarifa?"
        description={removing ? `Dejarás de despachar a ${removing.departmentName}.` : undefined}
        confirmLabel="Sí, eliminar"
        pending={pending}
      />

      <Dialog
        open={editing !== null}
        onClose={() => !pending && setEditing(null)}
        title={current ? `Tarifa: ${current.departmentName}` : 'Nueva tarifa de envío'}
        description="El costo se cobra por pedido. El comprador lo ve antes de pagar."
      >
        <form noValidate onSubmit={save} className="space-y-4" key={current?.id ?? 'new'}>
          {error ? (
            <Alert tone="err" title="No se pudo guardar">
              {error.message}
            </Alert>
          ) : null}
          {current ? null : (
            <SelectField
              label="Destino"
              name="department"
              required
              error={fieldError(error, 'department')}
            >
              {!used.has('*') ? <option value="*">Resto del país (todos los demás)</option> : null}
              {Object.entries(PERU_DEPARTMENTS)
                .filter(([code]) => !used.has(code))
                .map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
            </SelectField>
          )}
          <TextField
            label="Costo de envío (S/)"
            name="price"
            required
            inputMode="decimal"
            defaultValue={current ? centsToText(current.priceMinor) : ''}
            placeholder="15,00"
            error={fieldError(error, 'priceMinor')}
          />
          <TextField
            label="Envío gratis desde (S/, opcional)"
            name="freeOver"
            inputMode="decimal"
            defaultValue={current?.freeOverMinor ? centsToText(current.freeOverMinor) : ''}
            hint="Si el subtotal de tu pedido llega a este monto, el envío es gratis."
            error={fieldError(error, 'freeOverMinor')}
          />
          <fieldset className="space-y-3 rounded-panel border border-cloud p-3">
            <legend className="px-1 text-[13px] font-medium">Según el peso (opcional)</legend>
            <p className="text-[13px] text-steel">
              Si lo completas, el precio base cubre ese peso y cobras un adicional por cada kg
              extra. Se usa el mayor entre el peso real y el volumétrico (largo × ancho × alto ÷ 5
              000). Déjalo vacío para una tarifa plana.
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <TextField
                label="Peso incluido (kg)"
                name="baseKg"
                inputMode="decimal"
                defaultValue={gramsToKgText(current?.baseWeightGrams ?? null)}
                placeholder="1"
                error={fieldError(error, 'baseWeightGrams')}
              />
              <TextField
                label="Adicional por kg (S/)"
                name="extraPerKg"
                inputMode="decimal"
                defaultValue={
                  current && current.extraPerKgMinor !== '0'
                    ? centsToText(current.extraPerKgMinor)
                    : ''
                }
                placeholder="4,00"
              />
              <TextField
                label="Peso máximo (kg)"
                name="maxKg"
                inputMode="decimal"
                defaultValue={gramsToKgText(current?.maxWeightGrams ?? null)}
                placeholder="30"
                hint="Más pesado: no despachas."
              />
            </div>
          </fieldset>
          <label className="flex min-h-11 items-center gap-3 text-[15px]">
            <input
              type="checkbox"
              name="isActive"
              defaultChecked={current?.isActive ?? true}
              className="size-5 accent-obsidian"
            />
            Tarifa activa
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" loading={pending}>
              Guardar
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
