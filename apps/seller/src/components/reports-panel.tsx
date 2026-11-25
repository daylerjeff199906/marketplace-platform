'use client';

import { useState } from 'react';
import { MerchantPermission } from '@marketplace/contracts';
import { buttonClasses } from '@marketplace/ui';

const REPORTS = [
  {
    file: 'sales',
    title: 'Ventas',
    permission: MerchantPermission.ORDERS_READ,
    text: 'Un pedido por fila: fechas (hora de Lima), estado, unidades, importes, comisión y reembolsos. El neto es una estimación, no una liquidación.',
  },
  {
    file: 'commissions',
    title: 'Comisiones',
    permission: MerchantPermission.COMMISSIONS_READ,
    text: 'Comisión de la plataforma por pedido: base, tasa, fijo, revertida y neta.',
  },
  {
    file: 'returns',
    title: 'Devoluciones',
    permission: MerchantPermission.RETURNS_MANAGE,
    text: 'Devoluciones con su estado, motivo, unidades y lo reembolsado.',
  },
] as const;

const inputClasses = 'block rounded-input border border-mist bg-snow px-3.5 py-2.5';

/** Reportes CSV del comercio. Sin datos personales del comprador; cada descarga queda registrada. */
export function ReportsPanel({ permissions }: { permissions: string[] }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const qs = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) }).toString();
  return (
    <div className="space-y-4">
      <form
        className="flex flex-wrap items-end gap-3 rounded-panel border border-cloud bg-snow p-4"
        onSubmit={(e) => e.preventDefault()}
      >
        <div>
          <label htmlFor="from" className="mb-1 block text-sm font-medium">
            Desde
          </label>
          <input
            id="from"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className={inputClasses}
          />
        </div>
        <div>
          <label htmlFor="to" className="mb-1 block text-sm font-medium">
            Hasta
          </label>
          <input
            id="to"
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className={inputClasses}
          />
        </div>
        <p className="pb-2.5 text-[13px] text-fog">
          Sin fechas se incluye todo el historial (hasta 20 000 filas).
        </p>
      </form>
      <ul className="grid gap-3 md:grid-cols-3">
        {REPORTS.map((r) => {
          const allowed = permissions.includes(r.permission);
          return (
            <li
              key={r.file}
              className="flex flex-col rounded-panel border border-cloud bg-snow p-5"
            >
              <h2 className="text-lg font-semibold">{r.title}</h2>
              <p className="mt-1 flex-1 text-[14px] text-steel">{r.text}</p>
              {allowed ? (
                <a
                  className={`${buttonClasses('secondary', 'md')} mt-4`}
                  href={`/api/v1/seller/reports/${r.file}.csv${qs ? `?${qs}` : ''}`}
                >
                  Descargar CSV
                </a>
              ) : (
                <p className="mt-4 text-[13px] text-fog">Tu rol no tiene acceso a este reporte.</p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
