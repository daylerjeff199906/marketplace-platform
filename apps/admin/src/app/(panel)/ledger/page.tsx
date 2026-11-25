import type { Metadata } from 'next';
import {
  LEDGER_ACCOUNT_LABELS,
  PlatformPermission,
  formatMinor,
  type LedgerAccountKind,
  type LedgerJournalDto,
} from '@marketplace/contracts';
import { Alert, Card, DataTable, EmptyState, PageHeader, Pagination } from '@marketplace/ui';
import { buildHref, can, requireAdmin, serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Libro contable' };

type SearchParams = Promise<{ page?: string }>;
const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

const SOURCE_LABELS: Record<string, string> = {
  PAYMENT_APPROVED: 'Pago aprobado',
  REFUND: 'Reembolso',
};

export default async function LedgerPage({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireAdmin();
  if (!can(me, PlatformPermission.PAYMENTS_READ)) {
    return (
      <Alert tone="warn" title="Sin permiso">
        Tu rol no puede consultar el libro contable.
      </Alert>
    );
  }
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const api = await serverApi();
  const [journals, totals] = await Promise.all([
    api.admin.ledger({ page, pageSize: 15 }),
    api.admin.ledgerTotals(),
  ]);
  const balanced =
    totals.reduce((s, t) => s + BigInt(t.debitMinor), 0n) ===
    totals.reduce((s, t) => s + BigInt(t.creditMinor), 0n);

  return (
    <>
      <PageHeader
        title="Libro contable"
        description="Asientos de doble partida de pagos y reembolsos. Es de solo lectura y no se borra ni se edita: los errores se corrigen con asientos nuevos."
        breadcrumb={[{ label: 'Finanzas' }, { label: 'Libro contable' }]}
      />
      <Alert
        tone={balanced ? 'ok' : 'err'}
        title={balanced ? 'El libro cuadra' : 'El libro NO cuadra'}
        className="mb-4"
      >
        {balanced
          ? 'Total de débitos igual al total de créditos.'
          : 'Hay una diferencia entre débitos y créditos: avisa a ingeniería de inmediato.'}
      </Alert>
      <Alert tone="info" className="mb-6">
        «Importe esperado para el comercio» es lo que el proveedor debería acreditarle menos nuestra
        comisión. NO es un saldo retirable ni una transferencia confirmada: la plataforma no
        custodia fondos.
      </Alert>

      <section aria-labelledby="saldos" className="mb-8">
        <h2 id="saldos" className="mb-3 text-lg font-semibold">
          Saldos por tipo de cuenta
        </h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {totals.map((t) => {
            // Saldo por su lado natural: el activo (por liquidar) es deudor; el resto son obligaciones/ingresos (acreedores).
            const debitNormal = t.kind === 'PROVIDER_RECEIVABLE';
            const net = debitNormal
              ? BigInt(t.debitMinor) - BigInt(t.creditMinor)
              : BigInt(t.creditMinor) - BigInt(t.debitMinor);
            return (
              <Card key={t.kind}>
                <p className="text-[13px] text-fog">
                  {LEDGER_ACCOUNT_LABELS[t.kind as LedgerAccountKind] ?? t.kind}
                </p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">
                  {net < 0n ? '−' : ''}
                  {formatMinor((net < 0n ? -net : net).toString())}
                </p>
                <p className="mt-1 text-[12px] text-fog">
                  Débitos {formatMinor(t.debitMinor)} · Créditos {formatMinor(t.creditMinor)}
                </p>
              </Card>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="asientos">
        <h2 id="asientos" className="mb-3 text-lg font-semibold">
          Asientos
        </h2>
        <DataTable<LedgerJournalDto>
          caption="Asientos contables"
          rows={journals.data}
          rowKey={(j) => j.id}
          empty={
            <EmptyState
              title="Sin asientos"
              description="Se crean cuando se aprueba un pago o se reembolsa."
            />
          }
          columns={[
            { key: 'd', header: 'Fecha', cell: (j) => fmt(j.createdAt) },
            {
              key: 't',
              header: 'Origen',
              cell: (j) => SOURCE_LABELS[j.sourceType] ?? j.sourceType,
            },
            { key: 'x', header: 'Descripción', cell: (j) => j.description },
            {
              key: 'e',
              header: 'Movimientos',
              cell: (j) => (
                <ul className="space-y-0.5 text-[13px]">
                  {j.entries.map((e, i) => (
                    <li key={`${j.id}-${i}`} className="flex justify-between gap-4">
                      <span>
                        {e.side === 'DEBIT' ? 'Debe' : 'Haber'} · {LEDGER_ACCOUNT_LABELS[e.account]}
                        {e.accountOwner ? ` (${e.accountOwner})` : ''}
                      </span>
                      <span className="tabular-nums">{formatMinor(e.amountMinor)}</span>
                    </li>
                  ))}
                </ul>
              ),
            },
          ]}
        />
        <Pagination
          page={journals.meta.page}
          totalPages={journals.meta.totalPages}
          total={journals.meta.total}
          hrefFor={(p) => buildHref('/ledger', { page: p })}
        />
      </section>
    </>
  );
}
