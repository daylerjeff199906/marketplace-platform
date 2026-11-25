'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { ApiError, createApiClient, newIdempotencyKey } from '@marketplace/api-client';
import type { InventoryRowDto, WarehouseDto } from '@marketplace/contracts';
import {
  Alert,
  Button,
  DataTable,
  Dialog,
  EmptyState,
  SelectField,
  StockBadge,
  TextField,
  buttonClasses,
} from '@marketplace/ui';
import { fieldError, toApiError } from '../lib/client';

export interface ListingOption {
  id: string;
  label: string;
}

type Operation = 'RECEIPT' | 'ADJUSTMENT' | 'TRANSFER';
interface Target {
  listingId: string | null;
  warehouseId: string | null;
  operation: Operation;
}

const OPERATION_LABELS: Record<Operation, string> = {
  RECEIPT: 'Ingreso de mercadería',
  ADJUSTMENT: 'Ajuste (conteo, merma, corrección)',
  TRANSFER: 'Transferencia entre almacenes',
};

export function InventoryManager({
  rows,
  warehouses,
  listings,
  canWrite,
}: {
  rows: InventoryRowDto[];
  warehouses: WarehouseDto[];
  listings: ListingOption[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'seller' });
  const [target, setTarget] = useState<Target | null>(null);
  const [operation, setOperation] = useState<Operation>('RECEIPT');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // La misma clave en reintentos del mismo diálogo: la API no duplica el movimiento.
  const idempotencyKey = useRef(newIdempotencyKey());
  const active = warehouses.filter((w) => w.isActive);

  function open(t: Target) {
    idempotencyKey.current = newIdempotencyKey();
    setError(null);
    setNotice(null);
    setOperation(t.operation);
    setTarget(t);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!target) return;
    const d = new FormData(e.currentTarget);
    const listingId = String(d.get('listingId') ?? target.listingId ?? '');
    const warehouseId = String(d.get('warehouseId') ?? '');
    const raw = Number(d.get('quantity'));
    const reason = String(d.get('reason') ?? '').trim();
    if (!Number.isInteger(raw) || raw === 0) {
      setError(
        new ApiError(400, 'VALIDATION_FAILED', 'Ingresa una cantidad entera distinta de cero.', {
          fields: { quantity: ['Entero distinto de cero'] },
        }),
      );
      return;
    }
    setPending(true);
    setError(null);
    try {
      if (operation === 'TRANSFER') {
        await api.seller.transferStock(
          {
            listingId,
            fromWarehouseId: warehouseId,
            toWarehouseId: String(d.get('toWarehouseId') ?? ''),
            quantity: Math.abs(raw),
            ...(reason ? { reason } : {}),
          },
          idempotencyKey.current,
        );
      } else {
        await api.seller.adjustStock(
          {
            listingId,
            warehouseId,
            type: operation,
            quantity: operation === 'RECEIPT' ? Math.abs(raw) : raw,
            ...(reason ? { reason } : {}),
          },
          idempotencyKey.current,
        );
      }
      setTarget(null);
      setNotice('Movimiento registrado.');
      router.refresh();
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setPending(false);
    }
  }

  if (active.length === 0) {
    return (
      <EmptyState
        title="Primero crea un almacén"
        description="El stock se lleva por oferta y almacén. Crea tu primer almacén para empezar a cargar existencias."
        action={
          <Link href="/warehouses" className={buttonClasses('primary')}>
            Ir a almacenes
          </Link>
        }
      />
    );
  }

  return (
    <>
      {canWrite ? (
        <div className="mb-4 flex justify-end">
          <Button
            onClick={() => open({ listingId: null, warehouseId: null, operation: 'RECEIPT' })}
          >
            Ingresar stock
          </Button>
        </div>
      ) : null}
      <div aria-live="polite">
        {notice ? (
          <Alert tone="ok" className="mb-3">
            {notice}
          </Alert>
        ) : null}
      </div>

      <DataTable<InventoryRowDto>
        caption="Existencias por oferta y almacén"
        rows={rows}
        rowKey={(r) => `${r.listingId}:${r.warehouseId}`}
        empty={
          <EmptyState
            title="Sin existencias registradas"
            description="Cuando cargues stock de una oferta aparecerá aquí por almacén."
          />
        }
        columns={[
          {
            key: 'sku',
            header: 'Oferta',
            cell: (r) => (
              <span>
                <span className="block font-medium">{r.productName}</span>
                <span className="block text-[13px] text-fog">
                  SKU {r.sellerSku}
                  {Object.keys(r.variantAttributes).length
                    ? ` · ${Object.values(r.variantAttributes).join(' / ')}`
                    : ''}
                </span>
              </span>
            ),
          },
          { key: 'wh', header: 'Almacén', cell: (r) => r.warehouseName },
          { key: 'onhand', header: 'Físico', className: 'tabular-nums', cell: (r) => r.onHand },
          { key: 'res', header: 'Reservado', className: 'tabular-nums', cell: (r) => r.reserved },
          { key: 'av', header: 'Disponible', cell: (r) => <StockBadge available={r.available} /> },
          {
            key: 'actions',
            header: 'Acciones',
            cell: (r) =>
              canWrite ? (
                <span className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      open({
                        listingId: r.listingId,
                        warehouseId: r.warehouseId,
                        operation: 'ADJUSTMENT',
                      })
                    }
                  >
                    Ajustar
                  </Button>
                  {active.length > 1 ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        open({
                          listingId: r.listingId,
                          warehouseId: r.warehouseId,
                          operation: 'TRANSFER',
                        })
                      }
                    >
                      Transferir
                    </Button>
                  ) : null}
                </span>
              ) : (
                <span className="text-[13px] text-fog">Solo lectura</span>
              ),
          },
        ]}
      />

      <Dialog
        open={target !== null}
        onClose={() => !pending && setTarget(null)}
        title={OPERATION_LABELS[operation]}
        description="Cada movimiento queda registrado de forma permanente; para corregir, se registra otro movimiento."
      >
        <form
          noValidate
          onSubmit={submit}
          className="space-y-4"
          key={`${target?.listingId}-${target?.warehouseId}-${target?.operation}`}
        >
          {error ? (
            <Alert
              tone="err"
              title={
                error.status === 409 ? 'Stock insuficiente o conflicto' : 'No se pudo registrar'
              }
            >
              {error.message}
            </Alert>
          ) : null}
          <SelectField
            label="Tipo de movimiento"
            value={operation}
            onChange={(e) => setOperation(e.target.value as Operation)}
          >
            {(Object.keys(OPERATION_LABELS) as Operation[])
              .filter((o) => o !== 'TRANSFER' || active.length > 1)
              .map((o) => (
                <option key={o} value={o}>
                  {OPERATION_LABELS[o]}
                </option>
              ))}
          </SelectField>
          {target?.listingId ? (
            <input type="hidden" name="listingId" value={target.listingId} />
          ) : (
            <SelectField
              label="Oferta"
              name="listingId"
              required
              error={fieldError(error, 'listingId')}
            >
              <option value="">Selecciona una oferta</option>
              {listings.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </SelectField>
          )}
          <SelectField
            label={operation === 'TRANSFER' ? 'Almacén de origen' : 'Almacén'}
            name="warehouseId"
            required
            defaultValue={target?.warehouseId ?? active[0]?.id}
            error={fieldError(error, 'warehouseId')}
          >
            {active.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </SelectField>
          {operation === 'TRANSFER' ? (
            <SelectField label="Almacén de destino" name="toWarehouseId" required>
              {active.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </SelectField>
          ) : null}
          <TextField
            label={operation === 'ADJUSTMENT' ? 'Cantidad (usa negativo para restar)' : 'Cantidad'}
            name="quantity"
            type="number"
            step={1}
            required
            error={fieldError(error, 'quantity')}
          />
          <TextField
            label={operation === 'ADJUSTMENT' ? 'Motivo (obligatorio)' : 'Motivo (opcional)'}
            name="reason"
            maxLength={200}
            required={operation === 'ADJUSTMENT'}
            error={fieldError(error, 'reason')}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setTarget(null)} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" loading={pending}>
              Registrar
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
