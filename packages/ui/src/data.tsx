import clsx from 'clsx';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { buttonClasses } from './primitives';

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
  /** Celda con botones o enlaces propios: no se envuelve con el enlace de la fila. */
  interactive?: boolean;
}

/** Tabla accesible: filas en cebra con resaltado al pasar el cursor, caption, encabezados con scope, scroll horizontal con foco para móvil. */
export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  empty,
  rowHref,
}: {
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  empty: ReactNode;
  /** Si devuelve una ruta, toda la fila (salvo las columnas `interactive`) navega a ella al hacer clic. */
  rowHref?: (row: T) => string | null | undefined;
}) {
  if (rows.length === 0) return <>{empty}</>;
  return (
    <div
      role="region"
      aria-label={caption}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      className="overflow-x-auto rounded-panel border border-cloud bg-snow"
    >
      <table className="w-full min-w-[640px] border-collapse text-left text-[14px]">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-subtle text-[13px] text-fog">
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={clsx('border-b border-cloud px-4 py-3 font-medium', c.className)}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const href = rowHref?.(row) ?? null;
            return (
              <tr
                key={rowKey(row)}
                className="border-b border-cloud transition-colors last:border-0 even:bg-stripe hover:bg-row-hover"
              >
                {columns.map((c, i) =>
                  href && !c.interactive ? (
                    <td key={c.key} className={clsx('h-14 p-0 align-middle', c.className)}>
                      {/* Un solo tab-stop por fila: las demás celdas son clicables pero no enfocables. */}
                      <Link
                        href={href}
                        tabIndex={i === 0 ? undefined : -1}
                        aria-hidden={i === 0 ? undefined : true}
                        className="flex min-h-14 items-center px-4 py-2"
                      >
                        {c.cell(row)}
                      </Link>
                    </td>
                  ) : (
                    <td key={c.key} className={clsx('h-14 px-4 align-middle', c.className)}>
                      {c.cell(row)}
                    </td>
                  ),
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Paginación server-side basada en enlaces (filtros persistentes en query params). */
export function Pagination({
  page,
  totalPages,
  total,
  hrefFor,
}: {
  page: number;
  totalPages: number;
  total: number;
  hrefFor: (page: number) => string;
}) {
  return (
    <nav
      aria-label="Paginación"
      className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[14px] text-steel"
    >
      <p aria-live="polite">
        {total} {total === 1 ? 'resultado' : 'resultados'} · página {page} de {totalPages}
      </p>
      <div className="flex gap-2">
        {page > 1 ? (
          <a className={buttonClasses('secondary', 'sm')} href={hrefFor(page - 1)} rel="prev">
            Anterior
          </a>
        ) : (
          <span className={buttonClasses('secondary', 'sm')} aria-disabled="true">
            Anterior
          </span>
        )}
        {page < totalPages ? (
          <a className={buttonClasses('secondary', 'sm')} href={hrefFor(page + 1)} rel="next">
            Siguiente
          </a>
        ) : (
          <span className={buttonClasses('secondary', 'sm')} aria-disabled="true">
            Siguiente
          </span>
        )}
      </div>
    </nav>
  );
}
