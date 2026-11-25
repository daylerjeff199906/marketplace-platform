'use client';

import { useState, type ChangeEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import type { BulkImportResultDto, WarehouseDto } from '@marketplace/contracts';
import { Alert, Button, DataTable, SelectField, StatusBadge, buttonClasses } from '@marketplace/ui';
import { downloadCsv } from './bulk-products';

const TONE = { OK: 'ok', UNCHANGED: 'info', ERROR: 'err' } as const;
const LABEL = { OK: 'Cambia', UNCHANGED: 'Sin cambios', ERROR: 'Error' } as const;

/** Carga masiva: primero se SIMULA (nada cambia) y recién después se aplica. Las filas con error no frenan al resto. */
export function BulkListings({
  warehouses,
  canWrite,
}: {
  warehouses: WarehouseDto[];
  canWrite: boolean;
}) {
  const api = createApiClient({ app: 'seller' }).seller;
  const [csv, setCsv] = useState('');
  const [name, setName] = useState('');
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? '');
  const [result, setResult] = useState<BulkImportResultDto | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 200_000) {
      setError('El archivo supera los 200 KB.');
      return;
    }
    const text = await file.text();
    setName(file.name);
    setCsv(text);
    setResult(null);
    setApplied(false);
    setError(null);
    await run(true, text); // previsualización automática: no cambia nada
  }

  async function run(dryRun: boolean, text = csv) {
    setPending(true);
    setError(null);
    try {
      const res = await api.bulkImport({
        csv: text,
        dryRun,
        ...(warehouseId ? { warehouseId } : {}),
      });
      setResult(res);
      setApplied(!dryRun);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Ocurrió un error inesperado.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-panel border border-cloud bg-snow p-5" aria-labelledby="paso1">
        <h2 id="paso1" className="text-lg font-semibold">
          1. Descarga tu lista
        </h2>
        <p className="mt-1 text-[14px] text-steel">
          Edita las columnas <strong>precio</strong> (en soles, p. ej. 19.90) y{' '}
          <strong>stock</strong> (unidades físicas del almacén elegido). No cambies el{' '}
          <strong>sku</strong>. Puedes borrar las columnas que no uses.
        </p>
        <a
          className={`${buttonClasses('secondary', 'md')} mt-3`}
          href={`/api/v1/seller/reports/listings.csv${warehouseId ? `?warehouseId=${warehouseId}` : ''}`}
        >
          Descargar mis ofertas (CSV)
        </a>{' '}
        <Button
          variant="ghost"
          className="mt-3"
          onClick={() =>
            downloadCsv('plantilla-precio-stock.csv', [
              ['sku', 'precio', 'stock'],
              ['SKU-001', '19.90', '10'],
              ['SKU-002', '35.00', '4'],
            ])
          }
        >
          Descargar plantilla vacía
        </Button>
      </section>

      <section className="rounded-panel border border-cloud bg-snow p-5" aria-labelledby="paso2">
        <h2 id="paso2" className="text-lg font-semibold">
          2. Sube el archivo
        </h2>
        <div className="mt-3 flex flex-wrap items-end gap-4">
          {warehouses.length > 0 ? (
            <SelectField
              label="Almacén del stock"
              value={warehouseId}
              onChange={(e) => setWarehouseId(e.target.value)}
            >
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </SelectField>
          ) : null}
          <div>
            <label htmlFor="csv" className="mb-1 block text-sm font-medium">
              Archivo CSV (máx. 500 filas)
            </label>
            <input
              id="csv"
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => void onFile(e)}
              className="block text-sm"
            />
          </div>
        </div>
        {name ? <p className="mt-2 text-[13px] text-steel">Archivo: {name}</p> : null}
        <div className="mt-4 flex flex-wrap gap-3">
          <Button onClick={() => void run(true)} loading={pending} disabled={!csv}>
            Volver a validar
          </Button>
        </div>
      </section>

      {error ? <Alert tone="err">{error}</Alert> : null}

      {result ? (
        <section aria-labelledby="paso3" className="space-y-3">
          <h2 id="paso3" className="text-lg font-semibold">
            3. {applied ? 'Resultado' : 'Previsualización: esto es lo que cambiará'}
          </h2>
          <Alert tone={result.errors > 0 ? 'warn' : 'ok'}>
            {result.total} filas: {result.ok} {applied ? 'aplicadas' : 'se aplicarían'},{' '}
            {result.unchanged} sin cambios, {result.errors} con error.
            {!applied && result.errors > 0
              ? ' Las filas con error no se aplican; el resto sí.'
              : ''}
          </Alert>
          <DataTable
            caption="Resultado por fila"
            rows={result.rows}
            rowKey={(r) => String(r.line)}
            empty={null}
            columns={[
              { key: 'l', header: 'Línea', className: 'tabular-nums', cell: (r) => r.line },
              { key: 's', header: 'SKU', cell: (r) => r.sku || '—' },
              {
                key: 'st',
                header: 'Estado',
                cell: (r) => <StatusBadge tone={TONE[r.status]}>{LABEL[r.status]}</StatusBadge>,
              },
              {
                key: 'p',
                header: 'Precio (S/)',
                cell: (r) => (r.price ? `${r.price.from} → ${r.price.to}` : '—'),
              },
              {
                key: 'k',
                header: 'Stock',
                cell: (r) => (r.stock ? `${r.stock.from} → ${r.stock.to}` : '—'),
              },
              { key: 'e', header: 'Detalle', cell: (r) => r.error ?? '' },
            ]}
          />
          {!applied && canWrite && result.ok > 0 ? (
            <Button onClick={() => void run(false)} loading={pending}>
              Aplicar {result.ok} cambio(s)
            </Button>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
