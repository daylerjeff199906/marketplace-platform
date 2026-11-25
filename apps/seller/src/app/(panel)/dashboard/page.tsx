import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Alert,
  Card,
  MerchantStatusBadge,
  MetricCard,
  PageHeader,
  StatusBadge,
  buttonClasses,
} from '@marketplace/ui';
import { formatMinor } from '@marketplace/contracts';
import { getConfig, serverApi, STOREFRONT_URL } from '../../../lib/api';

export const metadata: Metadata = { title: 'Dashboard' };

export default async function DashboardPage() {
  const [dash, config] = await Promise.all([(await serverApi()).seller.dashboard(), getConfig()]);
  const catalog = config?.salesMode === 'catalog';
  const generated = new Date(dash.generatedAt).toLocaleString('es-PE');
  return (
    <>
      <PageHeader
        title={dash.merchant.name}
        description={
          catalog
            ? 'Estado de tu negocio y próximos pasos para mostrar tus productos.'
            : 'Estado de tu comercio y próximos pasos para empezar a vender.'
        }
        actions={<MerchantStatusBadge status={dash.merchant.status} />}
      />

      {dash.merchant.status === 'SUSPENDED' ? (
        <Alert tone="err" title="Tu comercio está suspendido" className="mb-6">
          {dash.merchant.statusReason ?? 'Contacta a soporte para más información.'} No recibirás
          nuevas compras; tu historial se conserva.
        </Alert>
      ) : null}

      {!catalog && dash.merchant.status === 'APPROVED' && !dash.merchant.canSell ? (
        <Alert
          tone="warn"
          title="Tu catálogo se muestra, pero aún no puedes recibir pedidos"
          className="mb-6"
          action={
            <Link href="/settings/verification" className={buttonClasses('primary', 'sm')}>
              Verificar identidad
            </Link>
          }
        >
          Los compradores ven tus productos, pero la compra se habilita cuando verifiquemos tu
          identidad. Es un paso manual de la plataforma.
        </Alert>
      ) : null}

      <section aria-labelledby="pasos" className="mb-8">
        <h2 id="pasos" className="mb-3 text-lg font-semibold">
          Primeros pasos
        </h2>
        <Card>
          <ol className="divide-y divide-cloud">
            {dash.checklist.map((item, i) => (
              <li
                key={item.key}
                className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
              >
                <span className="flex items-center gap-3">
                  <span className="flex size-6 items-center justify-center rounded-pill border border-mist text-xs">
                    {i + 1}
                  </span>
                  <span className={item.done ? 'text-steel line-through' : ''}>{item.label}</span>
                </span>
                {item.key === 'identity' && !item.done ? (
                  <Link
                    href="/settings/verification"
                    className="text-[14px] underline underline-offset-2"
                  >
                    Verificar
                  </Link>
                ) : item.done ? (
                  <StatusBadge tone="ok">Listo</StatusBadge>
                ) : item.pending ? (
                  <StatusBadge tone="info">Próximamente</StatusBadge>
                ) : (
                  <StatusBadge tone="warn">Pendiente</StatusBadge>
                )}
              </li>
            ))}
          </ol>
        </Card>
      </section>

      {catalog ? null : (
        <section aria-labelledby="ventas" className="mb-8">
          <h2 id="ventas" className="mb-1 text-lg font-semibold">
            Ventas de los últimos {dash.sales.periodDays} días
          </h2>
          <p className="mb-3 text-[13px] text-fog">
            Pedidos pagados por fecha de pago (hora de Lima). El importe esperado es una estimación:
            no es saldo disponible ni una transferencia confirmada.
          </p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              label="Pedidos pagados"
              value={dash.sales.paidOrders}
              hint="Confirmados por el proveedor de pagos."
            />
            <MetricCard
              label="Ventas brutas"
              value={formatMinor(dash.sales.grossMinor)}
              hint="Total de los pedidos pagados (con envío e IGV)."
            />
            <MetricCard
              label="Comisión de la plataforma"
              value={formatMinor(dash.sales.commissionMinor)}
              hint="Devengada, neta de reversiones."
            />
            <MetricCard
              label="Importe esperado"
              value={formatMinor(dash.sales.expectedNetMinor)}
              hint={`Bruto − comisión − reembolsos (${formatMinor(dash.sales.refundedMinor)}), antes de costos del proveedor.`}
            />
          </div>
          <Card className="mt-4">
            <h3 className="mb-3 font-semibold">Ventas diarias (últimos 14 días)</h3>
            <ol className="flex h-36 items-end gap-1.5" aria-label="Ventas brutas por día">
              {dash.sales.daily.map((d) => {
                const max = Math.max(...dash.sales.daily.map((x) => Number(x.grossMinor)), 1);
                const pct = Math.round((Number(d.grossMinor) / max) * 100);
                return (
                  <li
                    key={d.date}
                    className="flex h-full flex-1 flex-col justify-end"
                    title={`${d.date}: ${d.orders} pedido(s), ${formatMinor(d.grossMinor)}`}
                  >
                    <span
                      className="block w-full rounded-[3px] bg-obsidian"
                      style={{
                        height: `${Math.max(pct, d.orders > 0 ? 4 : 1)}%`,
                        opacity: d.orders > 0 ? 1 : 0.15,
                      }}
                    />
                    <span className="mt-1 text-center text-[10px] text-fog">{d.date.slice(8)}</span>
                  </li>
                );
              })}
            </ol>
          </Card>
        </section>
      )}

      {catalog ? null : dash.tasks.pendingPaymentOrders +
          dash.tasks.invoicesAttention +
          dash.tasks.invoicesOnHold +
          dash.tasks.openReturns >
          0 || !dash.tasks.paymentsConnected ? (
        <section aria-labelledby="tareas" className="mb-8">
          <h2 id="tareas" className="mb-3 text-lg font-semibold">
            Requiere tu atención
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {!dash.tasks.paymentsConnected ? (
              <li>
                <Link
                  href="/settings/payments"
                  className="block rounded-panel border border-cloud bg-snow p-4 hover:bg-subtle"
                >
                  <p className="font-semibold">Cuenta de cobro sin conectar</p>
                  <p className="text-[14px] text-steel">Sin ella no puedes recibir pagos.</p>
                </Link>
              </li>
            ) : null}
            {dash.metrics.ordersToFulfill > 0 ? (
              <li>
                <Link
                  href="/orders"
                  className="block rounded-panel border border-cloud bg-snow p-4 hover:bg-subtle"
                >
                  <p className="text-[24px] font-semibold tabular-nums">
                    {dash.metrics.ordersToFulfill}
                  </p>
                  <p className="text-[14px] text-steel">Pedidos por preparar o despachar</p>
                </Link>
              </li>
            ) : null}
            {dash.tasks.openReturns > 0 ? (
              <li>
                <Link
                  href="/returns?status=REQUESTED"
                  className="block rounded-panel border border-cloud bg-snow p-4 hover:bg-subtle"
                >
                  <p className="text-[24px] font-semibold tabular-nums">{dash.tasks.openReturns}</p>
                  <p className="text-[14px] text-steel">Devoluciones por atender</p>
                </Link>
              </li>
            ) : null}
            {dash.tasks.pendingPaymentOrders > 0 ? (
              <li>
                <Link
                  href="/orders?status=PENDING_PAYMENT"
                  className="block rounded-panel border border-cloud bg-snow p-4 hover:bg-subtle"
                >
                  <p className="text-[24px] font-semibold tabular-nums">
                    {dash.tasks.pendingPaymentOrders}
                  </p>
                  <p className="text-[14px] text-steel">Pedidos esperando el pago del comprador</p>
                </Link>
              </li>
            ) : null}
            {dash.tasks.invoicesAttention > 0 ? (
              <li>
                <Link
                  href="/billing"
                  className="block rounded-panel border border-cloud bg-snow p-4 hover:bg-subtle"
                >
                  <p className="text-[24px] font-semibold tabular-nums">
                    {dash.tasks.invoicesAttention}
                  </p>
                  <p className="text-[14px] text-steel">Comprobantes rechazados o con error</p>
                </Link>
              </li>
            ) : null}
            {dash.tasks.invoicesOnHold > 0 ? (
              <li>
                <Link
                  href="/settings/tax"
                  className="block rounded-panel border border-cloud bg-snow p-4 hover:bg-subtle"
                >
                  <p className="text-[24px] font-semibold tabular-nums">
                    {dash.tasks.invoicesOnHold}
                  </p>
                  <p className="text-[14px] text-steel">
                    Comprobantes en espera de tu emisor verificado
                  </p>
                </Link>
              </li>
            ) : null}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="metricas">
        <h2 id="metricas" className="mb-3 text-lg font-semibold">
          Resumen comercial
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {catalog ? null : (
            <>
              <MetricCard
                label="Pedidos pagados"
                value={dash.metrics.paidOrders ?? 0}
                hint="Pedidos con pago confirmado por el proveedor."
              />
              <MetricCard
                label="Por preparar o despachar"
                value={dash.metrics.ordersToFulfill}
                hint="Pedidos pagados que esperan tu atención."
              />
            </>
          )}
          <MetricCard
            label="Publicaciones activas"
            value={dash.metrics.activeListings ?? 0}
            hint={
              catalog
                ? 'Productos publicados y visibles en tu vitrina.'
                : 'Ofertas aprobadas y no pausadas (visibles si tienen stock).'
            }
          />
          {catalog ? null : (
            <>
              <MetricCard
                label="Stock crítico"
                value={dash.metrics.criticalStock ?? 0}
                hint="Ofertas activas o pausadas con 5 unidades disponibles o menos."
              />
              <MetricCard
                label="En moderación"
                value={dash.metrics.pendingModeration}
                hint="Ofertas esperando revisión de la plataforma."
              />
            </>
          )}
          <MetricCard
            label="Borradores y rechazadas"
            value={dash.metrics.draftListings}
            hint="Ofertas que aún no se enviaron o requieren cambios."
          />
        </div>
        <p className="mt-3 text-[13px]">
          <Link href="/products" className="underline underline-offset-2">
            Ir a mis publicaciones
          </Link>{' '}
          {catalog ? null : (
            <>
              {' '}
              ·{' '}
              <Link href="/inventory" className="underline underline-offset-2">
                Ir al inventario
              </Link>
            </>
          )}
        </p>
        <p className="mt-3 text-[13px] text-fog">
          Actualizado {generated}. Las métricas se muestran solo cuando existen datos reales; no se
          estiman montos ni saldos.
        </p>
      </section>

      {dash.merchant.status === 'APPROVED' ? (
        <p className="mt-8 text-sm text-steel">
          Tu tienda pública:{' '}
          <a
            className="underline underline-offset-2"
            href={`${STOREFRONT_URL}/tiendas/${dash.merchant.slug}`}
          >
            ver en la tienda
          </a>
        </p>
      ) : null}
    </>
  );
}
