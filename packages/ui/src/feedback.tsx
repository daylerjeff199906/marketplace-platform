import clsx from 'clsx';
import {
  CHECKOUT_STATUS_LABELS,
  COMMISSION_STATUS_LABELS,
  CONNECTION_STATUS_LABELS,
  IDENTITY_DOC_STATUS_LABELS,
  VERIFICATION_LEVEL_LABELS,
  PAYMENT_STATUS_LABELS,
  LISTING_STATUS_LABELS,
  MERCHANT_STATUS_LABELS,
  PRODUCT_STATUS_LABELS,
  SELLER_ORDER_STATUS_LABELS,
  type CheckoutStatus,
  type CommissionStatus,
  type ConnectionStatus,
  type IdentityDocStatus,
  type VerificationLevel,
  type PaymentIntentStatus,
  type ListingStatus,
  type MerchantStatus,
  type ProductStatus,
  type SellerOrderStatus,
} from '@marketplace/contracts';
import type { HTMLAttributes, ReactNode } from 'react';

type Tone = 'ok' | 'warn' | 'err' | 'info';

const toneClasses: Record<Tone, string> = {
  ok: 'border-ok-fg/20 bg-ok-bg text-ok-fg',
  warn: 'border-warn-fg/20 bg-warn-bg text-warn-fg',
  err: 'border-err-fg/20 bg-err-bg text-err-fg',
  info: 'border-cloud bg-info-bg text-info-fg',
};

/** El color nunca comunica estado por sí solo: siempre acompaña ícono + texto. */
function ToneIcon({ tone }: { tone: Tone }) {
  const common = {
    className: 'size-4 shrink-0',
    viewBox: '0 0 16 16',
    fill: 'currentColor',
    'aria-hidden': true,
  } as const;
  if (tone === 'ok')
    return (
      <svg {...common}>
        <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm3.2 5.2-3.9 4a.75.75 0 0 1-1.06 0L4.8 8.8a.75.75 0 1 1 1.06-1.06l.9.9 3.4-3.5a.75.75 0 1 1 1.04 1.06Z" />
      </svg>
    );
  if (tone === 'err')
    return (
      <svg {...common}>
        <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm2.8 8.7a.75.75 0 1 1-1.06 1.06L8 9.06l-1.74 1.7a.75.75 0 1 1-1.06-1.06L6.94 8 5.2 6.3a.75.75 0 1 1 1.06-1.06L8 6.94l1.74-1.7a.75.75 0 1 1 1.06 1.06L9.06 8l1.74 1.7Z" />
      </svg>
    );
  if (tone === 'warn')
    return (
      <svg {...common}>
        <path d="M8.9 2.2a1 1 0 0 0-1.8 0l-6 11A1 1 0 0 0 2 14.7h12a1 1 0 0 0 .9-1.5l-6-11ZM7.25 6h1.5v4h-1.5V6ZM8 12.9a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8Z" />
      </svg>
    );
  return (
    <svg {...common}>
      <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm-.75 3.1a.9.9 0 1 1 1.5 0 .9.9 0 0 1-1.5 0Zm.05 2.4h1.4v5H7.3v-5Z" />
    </svg>
  );
}

export function Badge({ className, ...rest }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-badge border border-cloud bg-snow px-2.5 py-1 text-[13px] text-iron',
        className,
      )}
      {...rest}
    />
  );
}

export function StatusBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-badge border px-2.5 py-1 text-[13px] font-medium',
        toneClasses[tone],
      )}
    >
      <ToneIcon tone={tone} />
      {children}
    </span>
  );
}

const MERCHANT_TONES: Record<MerchantStatus, Tone> = {
  DRAFT: 'info',
  IN_REVIEW: 'warn',
  NEEDS_INFO: 'warn',
  APPROVED: 'ok',
  SUSPENDED: 'err',
  REJECTED: 'err',
};

export function MerchantStatusBadge({ status }: { status: MerchantStatus }) {
  return <StatusBadge tone={MERCHANT_TONES[status]}>{MERCHANT_STATUS_LABELS[status]}</StatusBadge>;
}

const VERIFICATION_TONES: Record<VerificationLevel, Tone> = {
  UNVERIFIED: 'info',
  IDENTITY_VERIFIED: 'ok',
  BUSINESS_VERIFIED: 'ok',
};

/** Nivel de verificación del comercio. «Sin verificar» es neutro: no es una falta, es el punto de partida. */
export function VerificationBadge({ level }: { level: VerificationLevel }) {
  return (
    <StatusBadge tone={VERIFICATION_TONES[level]}>{VERIFICATION_LEVEL_LABELS[level]}</StatusBadge>
  );
}

const IDENTITY_TONES: Record<IdentityDocStatus, Tone> = {
  NOT_PROVIDED: 'info',
  PENDING: 'warn',
  VERIFIED: 'ok',
  REJECTED: 'err',
};

/** Estado del documento de identidad: «Por verificar» hasta que un administrador lo confirme. */
export function IdentityStatusBadge({ status }: { status: IdentityDocStatus }) {
  return (
    <StatusBadge tone={IDENTITY_TONES[status]}>{IDENTITY_DOC_STATUS_LABELS[status]}</StatusBadge>
  );
}

const PRODUCT_TONES: Record<ProductStatus, Tone> = {
  DRAFT: 'info',
  PENDING_REVIEW: 'warn',
  APPROVED: 'ok',
  REJECTED: 'err',
  ARCHIVED: 'info',
};

export function ProductStatusBadge({ status }: { status: ProductStatus }) {
  return <StatusBadge tone={PRODUCT_TONES[status]}>{PRODUCT_STATUS_LABELS[status]}</StatusBadge>;
}

const LISTING_TONES: Record<ListingStatus, Tone> = {
  DRAFT: 'info',
  PENDING_REVIEW: 'warn',
  ACTIVE: 'ok',
  PAUSED: 'info',
  REJECTED: 'err',
};

export function ListingStatusBadge({ status }: { status: ListingStatus }) {
  return <StatusBadge tone={LISTING_TONES[status]}>{LISTING_STATUS_LABELS[status]}</StatusBadge>;
}

const ORDER_TONES: Record<SellerOrderStatus, Tone> = {
  PENDING_PAYMENT: 'warn',
  PAID: 'ok',
  PREPARING: 'info',
  SHIPPED: 'info',
  DELIVERED: 'ok',
  CANCELED: 'err',
  EXPIRED: 'err',
};

export function OrderStatusBadge({ status }: { status: SellerOrderStatus }) {
  return <StatusBadge tone={ORDER_TONES[status]}>{SELLER_ORDER_STATUS_LABELS[status]}</StatusBadge>;
}

const CHECKOUT_TONES: Record<CheckoutStatus, Tone> = {
  PAYMENT_PENDING: 'warn',
  PARTIALLY_PAID: 'warn',
  PAID: 'ok',
  CANCELED: 'err',
  EXPIRED: 'err',
};

export function CheckoutStatusBadge({ status }: { status: CheckoutStatus }) {
  return <StatusBadge tone={CHECKOUT_TONES[status]}>{CHECKOUT_STATUS_LABELS[status]}</StatusBadge>;
}

const PAYMENT_TONES: Record<PaymentIntentStatus, Tone> = {
  CREATED: 'info',
  PENDING: 'warn',
  APPROVED: 'ok',
  FAILED: 'err',
  CANCELED: 'err',
  PARTIALLY_REFUNDED: 'info',
  REFUNDED: 'info',
  CHARGEBACK: 'err',
};
export function PaymentStatusBadge({ status }: { status: PaymentIntentStatus }) {
  return <StatusBadge tone={PAYMENT_TONES[status]}>{PAYMENT_STATUS_LABELS[status]}</StatusBadge>;
}

const COMMISSION_TONES: Record<CommissionStatus, Tone> = {
  PENDING: 'info',
  ACCRUED: 'ok',
  PARTIALLY_REVERSED: 'warn',
  REVERSED: 'info',
};
export function CommissionStatusBadge({ status }: { status: CommissionStatus }) {
  return (
    <StatusBadge tone={COMMISSION_TONES[status]}>{COMMISSION_STATUS_LABELS[status]}</StatusBadge>
  );
}

export function ConnectionStatusBadge({ status }: { status: ConnectionStatus | 'NOT_CONNECTED' }) {
  if (status === 'NOT_CONNECTED') return <StatusBadge tone="warn">Sin conectar</StatusBadge>;
  const tone: Tone = status === 'CONNECTED' ? 'ok' : 'err';
  return <StatusBadge tone={tone}>{CONNECTION_STATUS_LABELS[status]}</StatusBadge>;
}

/** Existencias con texto + ícono (el color nunca es el único canal). */
export function StockBadge({ available, low = 5 }: { available: number; low?: number }) {
  if (available <= 0) return <StatusBadge tone="err">Sin stock</StatusBadge>;
  if (available <= low) return <StatusBadge tone="warn">{available} disp. (bajo)</StatusBadge>;
  return <StatusBadge tone="ok">{available} disponibles</StatusBadge>;
}

export function Alert({
  tone = 'info',
  title,
  children,
  className,
  action,
}: {
  tone?: Tone;
  title?: string;
  children?: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  return (
    <div
      role={tone === 'err' ? 'alert' : 'status'}
      className={clsx(
        'flex items-start gap-3 rounded-panel border p-4 text-[15px]',
        toneClasses[tone],
        className,
      )}
    >
      <ToneIcon tone={tone} />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-medium">{title}</p> : null}
        {children ? <div className={clsx(title && 'mt-0.5', 'text-[14px]')}>{children}</div> : null}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-panel border border-dashed border-mist bg-snow px-6 py-12 text-center">
      <p className="text-lg font-semibold text-obsidian">{title}</p>
      {description ? <p className="mx-auto mt-1 max-w-md text-steel">{description}</p> : null}
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={clsx(
        'animate-[mp-pulse_1.4s_ease-in-out_infinite] rounded-input bg-cloud',
        className,
      )}
    />
  );
}

/** Banner obligatorio mientras se usen adaptadores fake (docs/08_PAYMENTS.md: MODO PRUEBA). */
export function TestModeBanner({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <div
      role="note"
      className="border-b border-warn-fg/30 bg-warn-bg px-4 py-2 text-center text-[13px] text-iron"
    >
      <span className="mr-2 rounded-badge border border-warn-fg px-2 py-0.5 font-medium text-warn-fg">
        MODO PRUEBA
      </span>
      Pagos y facturación simulados. No se mueve dinero real ni se emiten comprobantes.
    </div>
  );
}
