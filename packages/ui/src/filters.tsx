import clsx from 'clsx';
import { ChevronDown, Search, SlidersHorizontal, X } from 'lucide-react';
import Link from 'next/link';
import type { InputHTMLAttributes, ReactNode } from 'react';

/**
 * Filtros compactos para listados (formulario GET: funciona sin JavaScript y deja los filtros en la URL).
 * Ocupan una sola fila de 40 px: sin etiquetas apiladas. El nombre de cada control es su texto de ayuda
 * (placeholder o primera opción) y además va en `aria-label`, así los lectores de pantalla lo anuncian.
 */

const control =
  'h-10 rounded-input border border-mist bg-snow text-[14px] text-obsidian placeholder:text-fog';

export function FilterBar({
  children,
  clearHref,
  hidden,
  after,
  label = 'Filtros',
  className,
}: {
  children: ReactNode;
  /** Si existe, aparece «Limpiar» (solo cuando hay filtros activos). */
  clearHref?: string | undefined;
  /** Valores que viajan siempre (por ejemplo la vista activa); se omiten los vacíos. */
  hidden?: Record<string, string | null | undefined>;
  /** Acciones extra al final de la fila (por ejemplo un enlace a otra vista). */
  after?: ReactNode;
  label?: string;
  className?: string;
}) {
  return (
    <form
      method="get"
      role="search"
      aria-label={label}
      className={clsx('mb-4 flex flex-wrap items-center gap-2', className)}
    >
      {Object.entries(hidden ?? {}).map(([name, value]) =>
        value ? <input key={name} type="hidden" name={name} value={value} /> : null,
      )}
      {children}
      <FilterSubmit />
      {clearHref ? <FilterClear href={clearHref} /> : null}
      {after}
    </form>
  );
}

export function FilterSubmit({
  label = 'Filtrar',
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <button
      type="submit"
      className={clsx(
        'inline-flex h-10 items-center justify-center gap-1.5 rounded-button border border-lime bg-lime px-3.5 text-[14px] font-semibold text-obsidian transition-colors hover:border-lime-hover hover:bg-lime-hover',
        className,
      )}
    >
      <SlidersHorizontal className="size-4" aria-hidden="true" />
      {label}
    </button>
  );
}

export function FilterClear({ href, className }: { href: string; className?: string }) {
  return (
    <Link
      href={href}
      className={clsx(
        'inline-flex h-10 items-center gap-1 rounded-button px-3 text-[14px] text-steel hover:bg-paper hover:text-obsidian',
        className,
      )}
    >
      <X className="size-4" aria-hidden="true" />
      Limpiar
    </Link>
  );
}

export function FilterSearch({
  name = 'q',
  label = 'Buscar',
  placeholder,
  defaultValue,
  className,
  ...rest
}: {
  name?: string;
  /** Reemplaza el ancho por omisión del contenedor (por ejemplo `w-full` en un panel lateral). */
  className?: string;
  /** Nombre accesible; por omisión también es el placeholder. */
  label?: string;
  placeholder?: string;
  defaultValue?: string | undefined;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'name' | 'defaultValue' | 'placeholder'>) {
  return (
    <div className={clsx('relative', className ?? 'min-w-[200px] flex-1 sm:max-w-md')}>
      <Search
        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fog"
        aria-hidden="true"
      />
      <input
        type="search"
        name={name}
        aria-label={label}
        placeholder={placeholder ?? label}
        defaultValue={defaultValue ?? ''}
        className={clsx(control, 'w-full pl-9 pr-3')}
        {...rest}
      />
    </div>
  );
}

export interface FilterOption {
  value: string;
  label: string;
}

/** Convierte un diccionario `{ CLAVE: 'Etiqueta' }` en opciones. */
export const optionsFrom = (labels: Record<string, string>): FilterOption[] =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

export function FilterSelect({
  name,
  label,
  options,
  defaultValue,
  emptyValue = '',
  hideEmpty = false,
  className,
}: {
  name: string;
  /** Nombre del filtro: es lo que se ve cuando no hay nada elegido («Estado», «Tipo»…). */
  label: string;
  options: FilterOption[];
  defaultValue?: string | undefined;
  /** Valor de la opción «sin filtro» (por defecto vacío). */
  emptyValue?: string;
  /** Sin opción «sin filtro»: para selectores que siempre tienen un valor (por ejemplo el orden). */
  hideEmpty?: boolean;
  /** Reemplaza el ancho por omisión del contenedor (por ejemplo `w-full` para ocupar todo el ancho). */
  className?: string;
}) {
  return (
    <div className={clsx('relative', className ?? 'max-w-[14rem]')}>
      <select
        name={name}
        aria-label={label}
        defaultValue={defaultValue ?? emptyValue}
        className={clsx(control, 'w-full appearance-none pl-3 pr-9')}
      >
        {hideEmpty ? null : <option value={emptyValue}>{label}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-fog"
        aria-hidden="true"
      />
    </div>
  );
}

/** Campo corto (fecha, importe, texto). `prefix` es una mini-etiqueta dentro del borde («Desde», «S/»). */
export function FilterInput({
  name,
  label,
  prefix,
  defaultValue,
  className,
  ...rest
}: {
  name: string;
  label: string;
  prefix?: string;
  defaultValue?: string | undefined;
  className?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'name' | 'defaultValue'>) {
  return (
    <label className="flex h-10 items-center gap-2 rounded-input border border-mist bg-snow pl-3 pr-2 text-[14px] text-obsidian focus-within:outline-[3px] focus-within:outline-offset-2 focus-within:outline-forest">
      {prefix ? <span className="shrink-0 text-[13px] text-fog">{prefix}</span> : null}
      <input
        name={name}
        aria-label={label}
        defaultValue={defaultValue ?? ''}
        className={clsx(
          'h-full min-w-0 bg-transparent text-[14px] outline-none placeholder:text-fog focus-visible:outline-none',
          className ?? 'w-28',
        )}
        {...rest}
      />
    </label>
  );
}

/** Casilla en forma de «chip»: se resalta al marcarla. */
export function FilterCheck({
  name,
  label,
  defaultChecked,
  value = 'true',
}: {
  name: string;
  label: string;
  defaultChecked?: boolean;
  value?: string;
}) {
  return (
    <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-input border border-mist bg-snow px-3 text-[14px] text-iron has-[:checked]:border-forest has-[:checked]:bg-lime-wash has-[:checked]:text-obsidian">
      <input
        type="checkbox"
        name={name}
        value={value}
        defaultChecked={defaultChecked ?? false}
        className="size-4 accent-forest"
      />
      {label}
    </label>
  );
}
