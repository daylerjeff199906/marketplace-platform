import type { Metadata } from 'next';
import Link from 'next/link';
import { Alert, Card, EmptyState, PageHeader, StatusBadge } from '@marketplace/ui';
import { MarkSeen } from '../../../components/mark-seen';
import { serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Notificaciones' };

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

export default async function NotificationsPage() {
  const feed = await (await serverApi()).seller.notifications();
  return (
    <>
      <PageHeader
        title="Notificaciones"
        description="Lo último que pasó en tu comercio (últimos 14 días): pedidos pagados, devoluciones, comprobantes y documentos."
      />
      <MarkSeen hasUnread={feed.unreadCount > 0} />
      {feed.criticalStock > 0 ? (
        <Alert tone="warn" title="Stock crítico" className="mb-4">
          Tienes {feed.criticalStock} oferta{feed.criticalStock === 1 ? '' : 's'} con stock por
          debajo de tu umbral.{' '}
          <Link href="/inventory" className="underline underline-offset-2">
            Ir al inventario
          </Link>
        </Alert>
      ) : null}
      {feed.items.length === 0 ? (
        <EmptyState
          title="Sin novedades"
          description="Cuando haya pedidos, devoluciones u otros avisos, aparecerán aquí."
        />
      ) : (
        <ul className="space-y-3">
          {feed.items.map((n) => {
            const unread = !feed.seenAt || n.at > feed.seenAt;
            return (
              <li key={n.id}>
                <Link
                  href={n.href}
                  className="block rounded-panel border border-cloud bg-snow p-4 hover:bg-subtle"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">
                      {n.title}
                      {unread ? <StatusBadge tone="info">Nuevo</StatusBadge> : null}
                    </p>
                    <p className="text-[13px] text-fog">{fmt(n.at)}</p>
                  </div>
                  <p className="mt-0.5 text-[14px] text-steel">{n.body}</p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <Card className="mt-6">
        <p className="text-[13px] text-fog">
          Los avisos se arman con datos reales de tu comercio; no se guardan aparte. El correo sigue
          llegando a los propietarios.
        </p>
      </Card>
    </>
  );
}
