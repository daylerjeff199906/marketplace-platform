import clsx from 'clsx';
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';

export const cx = clsx;

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'md' | 'sm';

/** Clases de botón reutilizables también para enlaces (<a>/<Link>). Sin sombras; primario en lima con texto grafito. */
export function buttonClasses(
  variant: Variant = 'primary',
  size: Size = 'md',
  extra?: string,
): string {
  return clsx(
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-button border text-[15px] font-medium transition-colors duration-150',
    'disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
    size === 'md' ? 'px-4 py-3' : 'min-h-9 px-3 py-2 text-sm',
    variant === 'primary' &&
      'border-lime bg-lime font-semibold text-obsidian hover:border-lime-hover hover:bg-lime-hover',
    variant === 'secondary' && 'border-cloud bg-snow text-obsidian hover:bg-paper',
    variant === 'ghost' && 'border-transparent bg-transparent text-iron hover:bg-paper',
    variant === 'danger' && 'border-err-fg bg-snow text-err-fg hover:bg-err-bg',
    extra,
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

export function Button({
  variant,
  size,
  loading,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClasses(variant, size, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Spinner /> : null}
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg
      className={clsx('size-4 animate-spin', className)}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" opacity="0.25" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** 'editorial' = radio 36px (tienda); 'panel' = 20px (admin/seller). */
  radius?: 'editorial' | 'panel';
  padded?: boolean;
}

export function Card({ radius = 'panel', padded = true, className, ...rest }: CardProps) {
  return (
    <div
      className={clsx(
        'border border-cloud bg-snow',
        radius === 'editorial' ? 'rounded-card' : 'rounded-panel',
        padded && (radius === 'editorial' ? 'p-8' : 'p-5'),
        className,
      )}
      {...rest}
    />
  );
}

export function PageHeader({
  title,
  description,
  actions,
  breadcrumb,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  breadcrumb?: { label: string; href?: string }[];
}) {
  return (
    <header className="mb-6">
      {breadcrumb?.length ? (
        <nav aria-label="Migas de pan" className="mb-1 text-[13px] text-fog">
          <ol className="flex flex-wrap items-center gap-1">
            {breadcrumb.map((b, i) => (
              <li key={`${b.label}-${i}`} className="flex items-center gap-1">
                {i > 0 ? <span aria-hidden="true">/</span> : null}
                {b.href ? (
                  <a href={b.href} className="hover:text-obsidian hover:underline">
                    {b.label}
                  </a>
                ) : (
                  <span aria-current="page">{b.label}</span>
                )}
              </li>
            ))}
          </ol>
        </nav>
      ) : null}
      {/* Título y acciones en la misma fila: las acciones quedan en el extremo derecho, a la altura del título. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="min-w-0 text-[28px] font-semibold leading-tight text-obsidian">{title}</h1>
        {actions ? (
          <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>
        ) : null}
      </div>
      {description ? <p className="mt-1 max-w-2xl text-steel">{description}</p> : null}
    </header>
  );
}

/** Encabezado de sección con ícono: título y una descripción que explica qué se pide y por qué. */
export function SectionHeading({
  icon,
  title,
  description,
  id,
  as: Tag = 'h2',
}: {
  icon: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  id?: string;
  as?: 'h2' | 'h3';
}) {
  return (
    <div className="flex items-start gap-3">
      <span
        aria-hidden="true"
        className="flex size-10 shrink-0 items-center justify-center rounded-button bg-lime-wash text-forest [&>svg]:size-5"
      >
        {icon}
      </span>
      <div className="min-w-0">
        <Tag id={id} className="text-xl font-semibold leading-tight">
          {title}
        </Tag>
        {description ? <p className="mt-1 max-w-2xl text-steel">{description}</p> : null}
      </div>
    </div>
  );
}

export function MetricCard({
  label,
  value,
  hint,
  pending,
}: {
  label: string;
  value?: ReactNode;
  hint?: string;
  /** El módulo que alimenta la métrica aún no existe: se declara, no se inventa un número. */
  pending?: boolean;
}) {
  return (
    <Card>
      <p className="text-[13px] text-fog">{label}</p>
      {pending ? (
        <p className="mt-2 text-base font-medium text-fog">Sin datos (módulo pendiente)</p>
      ) : (
        <p className="mt-1 text-[28px] font-semibold leading-tight tabular-nums">{value}</p>
      )}
      {hint ? <p className="mt-1 text-[13px] text-fog">{hint}</p> : null}
    </Card>
  );
}
