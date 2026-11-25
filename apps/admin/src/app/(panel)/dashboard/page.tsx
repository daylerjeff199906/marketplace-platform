import type { Metadata } from 'next';
import Link from 'next/link';
import { MERCHANT_STATUS_LABELS, MerchantStatus } from '@marketplace/contracts';
import { Alert, Card, MetricCard, PageHeader } from '@marketplace/ui';
import { requireAdmin, serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Dashboard' };

export default async function DashboardPage() {
  await requireAdmin();
  const d = await (await serverApi()).admin.dashboard();
  const attention = d.alerts.filter((a) => a.count > 0);
  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Atención operativa primero. Los datos provienen de la base de datos en tiempo real."
      />

      <section aria-labelledby="atencion" className="mb-8">
        <h2 id="atencion" className="mb-3 text-lg font-semibold">
          Requiere atención
        </h2>
        {attention.length === 0 ? (
          <Alert tone="ok" title="Sin pendientes operativos">
            No hay solicitudes, fichas u ofertas por moderar ni comercios con observaciones o
            suspendidos.
          </Alert>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {attention.map((a) => (
              <li key={a.key}>
                <Link
                  href={a.href}
                  className="block rounded-panel border border-cloud bg-snow p-5 hover:bg-subtle"
                >
                  <p className="text-[28px] font-semibold tabular-nums leading-tight">{a.count}</p>
                  <p className="text-steel">{a.label}</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="comercios" className="mb-8">
        <h2 id="comercios" className="mb-3 text-lg font-semibold">
          Comercios
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            label="Comercios registrados"
            value={d.totals.merchants}
            hint="Incluye la tienda de la plataforma."
          />
          <MetricCard label="Vendedores externos" value={d.totals.thirdParty} />
          <MetricCard label="Aprobados" value={d.merchantsByStatus.APPROVED} />
          <MetricCard label="En revisión" value={d.merchantsByStatus.IN_REVIEW} />
        </div>
        <Card className="mt-4">
          <h3 className="mb-3 font-semibold">Distribución por estado</h3>
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
            {Object.values(MerchantStatus).map((s) => (
              <div
                key={s}
                className="flex items-center justify-between border-b border-cloud py-1.5"
              >
                <dt className="text-steel">{MERCHANT_STATUS_LABELS[s]}</dt>
                <dd className="font-medium tabular-nums">{d.merchantsByStatus[s]}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </section>

      <section aria-labelledby="catalogo" className="mb-8">
        <h2 id="catalogo" className="mb-3 text-lg font-semibold">
          Catálogo
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard label="Fichas aprobadas" value={d.catalog.approvedProducts} />
          <MetricCard label="Ofertas activas" value={d.catalog.activeListings} />
          <MetricCard label="Fichas por moderar" value={d.catalog.pendingProducts} />
          <MetricCard label="Ofertas por moderar" value={d.catalog.pendingListings} />
        </div>
      </section>

      <section aria-labelledby="pendientes">
        <h2 id="pendientes" className="mb-3 text-lg font-semibold">
          Indicadores aún sin módulo
        </h2>
        <Alert tone="info" title="No se muestran cifras inventadas">
          Estas métricas aparecerán cuando existan los módulos que las alimentan:{' '}
          {d.pendingMetrics.join(', ')}.
        </Alert>
        <p className="mt-3 text-[13px] text-fog">
          Generado {new Date(d.generatedAt).toLocaleString('es-PE')} · Fuente: PostgreSQL.
        </p>
      </section>
    </>
  );
}
