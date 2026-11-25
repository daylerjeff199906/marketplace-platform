'use client';

import { useState, type ChangeEvent } from 'react';
import Link from 'next/link';
import { ApiError, createApiClient } from '@marketplace/api-client';
import type { BulkProductsResultDto, WarehouseDto } from '@marketplace/contracts';
import { Alert, Button, DataTable, SelectField, StatusBadge } from '@marketplace/ui';

/** Descarga un texto como archivo CSV de Excel (UTF-8 con BOM, separador «;»). */
export function downloadCsv(filename: string, lines: string[][]) {
  const cell = (v: string) => (/[";\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const text = `﻿${lines.map((l) => l.map(cell).join(';')).join('\r\n')}\r\n`;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const HEADER = [
  'nombre',
  'categoria',
  'marca',
  'descripcion',
  'sku',
  'precio',
  'variante',
  'stock',
];

/**
 * Carga masiva de productos NUEVOS: descargar la plantilla, subir el archivo y revisar la previsualización (se valida
 * al elegir el archivo, sin crear nada) antes de confirmar. Los productos quedan en borrador hasta que tengan imagen.
 */
export function BulkProducts({
  warehouses,
  categories,
  canWrite,
}: {
  warehouses: WarehouseDto[];
  categories: string[];
  canWrite: boolean;
}) {
  const api = createApiClient({ app: 'seller' }).seller;
  const [csv, setCsv] = useState('');
  const [name, setName] = useState('');
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? '');
  const [result, setResult] = useState<BulkProductsResultDto | null>(null);
  const [pending, setPending] = useState<'check' | 'apply' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);

  async function run(text: string, dryRun: boolean, wh = warehouseId) {
    setPending(dryRun ? 'check' : 'apply');
    setError(null);
    try {
      const res = await api.bulkImportProducts({
        csv: text,
        dryRun,
        ...(wh ? { warehouseId: wh } : {}),
      });
      setResult(res);
      setApplied(!dryRun);
    } catch (e) {
      setResult(null);
      setError(e instanceof ApiError ? e.message : 'Ocurrió un error inesperado.');
    } finally {
      setPending(null);
    }
  }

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
    await run(text, true); // previsualización automática: no crea nada
  }

  function reset() {
    setCsv('');
    setName('');
    setResult(null);
    setApplied(false);
    setError(null);
  }

  const example = categories[0] ?? 'Moda';
  function template() {
    downloadCsv('plantilla-productos.csv', [
      HEADER,
      [
        'Polera de algodón',
        example,
        '',
        'Polera 100% algodón, corte regular',
        'POL-001-S',
        '59.90',
        'Talla: S',
        '10',
      ],
      [
        'Polera de algodón',
        example,
        '',
        'Polera 100% algodón, corte regular',
        'POL-001-M',
        '59.90',
        'Talla: M',
        '8',
      ],
      [
        'Gorro de alpaca',
        example,
        '',
        'Gorro tejido a mano en alpaca natural',
        'GOR-001',
        '35.00',
        '',
        '',
      ],
    ]);
  }

  return (
    <div className="space-y-6">
      <section className="rounded-panel border border-cloud bg-snow p-5" aria-labelledby="bp1">
        <h2 id="bp1" className="text-lg font-semibold">
          1. Descarga la plantilla
        </h2>
        <p className="mt-1 text-[14px] text-steel">
          Cada fila es una <strong>variante</strong> con su SKU y su precio. Las filas con el mismo
          nombre forman un solo producto con varias variantes (columna <em>variante</em>, p. ej.{' '}
          <em>Talla: M</em>). Obligatorias: nombre, categoria, descripcion, sku y precio.
        </p>
        <div className="mt-3 flex flex-wrap gap-3">
          <Button variant="secondary" onClick={template}>
            Descargar plantilla (CSV)
          </Button>
          <Button
            variant="secondary"
            onClick={() => window.location.assign('/api/v1/seller/reports/categories.csv')}
          >
            Descargar categorías válidas
          </Button>
        </div>
        {categories.length > 0 ? (
          <details className="mt-3 text-[14px]">
            <summary className="cursor-pointer text-steel underline underline-offset-2">
              Ver categorías válidas ({categories.length})
            </summary>
            <p className="mt-2 text-steel">{categories.join(' · ')}</p>
          </details>
        ) : null}
        <p className="mt-3 text-[13px] text-fog">
          Las imágenes se suben después, desde cada producto: los productos creados quedan en
          borrador hasta que tengan al menos una foto.
        </p>
      </section>

      <section className="rounded-panel border border-cloud bg-snow p-5" aria-labelledby="bp2">
        <h2 id="bp2" className="text-lg font-semibold">
          2. Sube el archivo y revisa
        </h2>
        <div className="mt-3 flex flex-wrap items-end gap-4">
          {warehouses.length > 1 ? (
            <SelectField
              label="Almacén del stock"
              value={warehouseId}
              onChange={(e) => {
                setWarehouseId(e.target.value);
                if (csv) void run(csv, true, e.target.value);
              }}
            >
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </SelectField>
          ) : null}
          <div>
            <label htmlFor="csv-products" className="mb-1 block text-sm font-medium">
              Archivo CSV (máx. 500 filas)
            </label>
            <input
              id="csv-products"
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => void onFile(e)}
              className="block text-sm"
              disabled={pending !== null}
            />
          </div>
        </div>
        {name ? (
          <p className="mt-2 text-[13px] text-steel">
            Archivo: {name}{' '}
            <button type="button" className="underline underline-offset-2" onClick={reset}>
              Quitar
            </button>
          </p>
        ) : null}
        {pending === 'check' ? <p className="mt-3 text-[14px] text-steel">Validando…</p> : null}
      </section>

      {error ? <Alert tone="err">{error}</Alert> : null}

      {result ? (
        <section aria-labelledby="bp3" className="space-y-3">
          <h2 id="bp3" className="text-lg font-semibold">
            3. {applied ? 'Resultado' : 'Previsualización: esto es lo que se creará'}
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-panel border border-cloud bg-snow p-4">
              <p className="text-[24px] font-semibold tabular-nums">{result.products}</p>
              <p className="text-[14px] text-steel">
                producto(s) {applied ? 'creados' : 'se crearán'}
              </p>
            </div>
            <div className="rounded-panel border border-cloud bg-snow p-4">
              <p className="text-[24px] font-semibold tabular-nums">{result.ok}</p>
              <p className="text-[14px] text-steel">
                variante(s) con precio {applied ? 'cargadas' : 'listas'}
              </p>
            </div>
            <div className="rounded-panel border border-cloud bg-snow p-4">
              <p className="text-[24px] font-semibold tabular-nums">{result.errors}</p>
              <p className="text-[14px] text-steel">fila(s) con error (no se cargan)</p>
            </div>
          </div>
          {result.errors > 0 ? (
            <Alert tone="warn">
              Corrige las filas con error en tu archivo y vuelve a subirlo, o aplica solo las
              válidas. Un producto con varias filas solo se crea si todas sus filas son válidas.
            </Alert>
          ) : null}
          <DataTable
            caption="Previsualización por fila"
            rows={result.rows}
            rowKey={(r) => String(r.line)}
            empty={null}
            columns={[
              { key: 'l', header: 'Línea', className: 'tabular-nums', cell: (r) => r.line },
              { key: 'p', header: 'Producto', cell: (r) => r.product || '—' },
              { key: 'v', header: 'Variante', cell: (r) => r.variant ?? '—' },
              { key: 's', header: 'SKU', cell: (r) => r.sku || '—' },
              {
                key: 'pr',
                header: 'Precio (S/)',
                className: 'tabular-nums',
                cell: (r) => r.price ?? '—',
              },
              {
                key: 'st',
                header: 'Stock',
                className: 'tabular-nums',
                cell: (r) => r.stock ?? '—',
              },
              {
                key: 'e',
                header: 'Estado',
                cell: (r) =>
                  r.status === 'OK' ? (
                    <StatusBadge tone="ok">{applied ? 'Creado' : 'Listo'}</StatusBadge>
                  ) : (
                    <span>
                      <StatusBadge tone="err">Error</StatusBadge>{' '}
                      <span className="text-[13px] text-steel">{r.error}</span>
                    </span>
                  ),
              },
            ]}
          />
          {!applied && canWrite && result.products > 0 ? (
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => void run(csv, false)} loading={pending === 'apply'}>
                Crear {result.products} producto(s)
              </Button>
              <Button variant="ghost" onClick={reset} disabled={pending !== null}>
                Cancelar
              </Button>
            </div>
          ) : null}
          {!applied && !canWrite ? (
            <Alert tone="info">
              Solo propietarios y gerentes de una tienda aprobada pueden crear productos.
            </Alert>
          ) : null}
          {applied ? (
            <Alert tone="ok" title="Productos creados en borrador">
              Agrega al menos una imagen a cada producto y publícalo desde{' '}
              <Link href="/products" className="underline underline-offset-2">
                Publicaciones
              </Link>
              .
            </Alert>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
