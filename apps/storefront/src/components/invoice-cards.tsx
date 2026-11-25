import {
  FISCAL_DOC_LABELS,
  INVOICE_STATUS_LABELS,
  formatMinor,
  type InvoiceDto,
} from '@marketplace/contracts';
import { Card, StatusBadge } from '@marketplace/ui';

/** Comprobantes de una compra reunidos en un solo lugar (cada tienda emite el suyo con su propio RUC). */
export function InvoiceCards({ invoices }: { invoices: InvoiceDto[] }) {
  return (
    <ul className="space-y-3">
      {invoices.map((inv) => (
        <li key={inv.id}>
          <Card radius="editorial">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-medium">
                  {FISCAL_DOC_LABELS[inv.type]} {inv.number ?? '(en proceso)'}{' '}
                  <span className="text-fog">· Pedido #{inv.orderNumber}</span>
                </p>
                <p className="text-[13px] text-fog">
                  {inv.issuer
                    ? `Emitido por ${inv.issuer.legalName} · RUC ${inv.issuer.ruc}`
                    : 'Se emitirá en breve'}{' '}
                  · {formatMinor(inv.totalMinor)}
                </p>
              </div>
              <StatusBadge
                tone={inv.status === 'REJECTED' ? 'err' : inv.status === 'ACCEPTED' ? 'ok' : 'info'}
              >
                {INVOICE_STATUS_LABELS[inv.status]}
              </StatusBadge>
            </div>
            {inv.simulated ? (
              <p className="mt-2 text-[13px] text-warn-fg">
                Documento SIMULADO (modo prueba): no tiene validez tributaria.
              </p>
            ) : null}
            {inv.assets.length > 0 ? (
              <p className="mt-3 flex flex-wrap gap-3 text-[14px]">
                {inv.assets.map((a) => (
                  <a
                    key={a.kind}
                    href={`/api/v1/invoices/${inv.id}/assets/${a.kind.toLowerCase()}`}
                    className="underline underline-offset-2"
                  >
                    Descargar {a.kind}
                  </a>
                ))}
              </p>
            ) : null}
          </Card>
        </li>
      ))}
    </ul>
  );
}
