import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  MERCHANT_STATUS_LABELS,
  MerchantPermission,
  merchantRoleHas,
} from '@marketplace/contracts';
import { Alert, Card, MerchantStatusBadge, StatusBadge, buttonClasses } from '@marketplace/ui';
import { VerificationPanel } from '../../../../components/verification-panel';
import { requireMerchant, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Estado de la solicitud' };

export default async function StatusPage() {
  const { merchant } = await requireMerchant();
  if (merchant.status === 'DRAFT') redirect('/onboarding');
  const api = await serverApi();
  const [timeline, capabilities] = await Promise.all([
    api.seller.timeline(),
    api.seller.capabilities(),
  ]);
  const since = merchant.submittedAt
    ? new Date(merchant.submittedAt).toLocaleString('es-PE')
    : null;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-semibold leading-tight">{merchant.name}</h1>
          <p className="mt-1 text-steel">Estado de tu solicitud de comercio.</p>
        </div>
        <MerchantStatusBadge status={merchant.status} />
      </div>

      <div className="mt-6 space-y-4">
        {merchant.status === 'IN_REVIEW' ? (
          <Alert tone="warn" title="Tu solicitud está en revisión">
            {since ? `Enviada el ${since}. ` : ''}El equipo de la plataforma revisará tus datos. Te
            avisaremos por correo cuando haya novedades.
          </Alert>
        ) : null}
        {merchant.status === 'NEEDS_INFO' ? (
          <Alert
            tone="warn"
            title="Necesitamos más información"
            action={
              <Link href="/onboarding" className={buttonClasses('primary', 'sm')}>
                Corregir y reenviar
              </Link>
            }
          >
            {merchant.statusReason}
          </Alert>
        ) : null}
        {merchant.status === 'REJECTED' ? (
          <Alert tone="err" title="Tu solicitud no fue aprobada">
            {merchant.statusReason} Si crees que es un error, contacta a soporte.
          </Alert>
        ) : null}
        {merchant.status === 'APPROVED' ? (
          <Alert
            tone="ok"
            title="Tu comercio fue aprobado"
            action={
              <Link href="/dashboard" className={buttonClasses('primary', 'sm')}>
                Ir al panel
              </Link>
            }
          />
        ) : null}

        {merchant.status === 'IN_REVIEW' ? (
          <section aria-labelledby="mientras">
            <h2 id="mientras" className="mb-1 text-lg font-semibold">
              Mientras esperas
            </h2>
            <p className="mb-4 text-[14px] text-steel">
              Puedes informar tu documento de identidad ahora: queda por verificar y agiliza tu
              habilitación para vender. Cuando tu tienda sea aprobada podrás cargar tu catálogo y
              stock.
            </p>
            <VerificationPanel
              merchant={merchant}
              canEdit={merchantRoleHas(merchant.myRole, MerchantPermission.MERCHANT_UPDATE)}
            />
          </section>
        ) : null}

        <Card>
          <h2 className="mb-3 text-lg font-semibold">Requisitos</h2>
          <ul className="divide-y divide-cloud">
            {capabilities.submitChecklist.map((c) => (
              <li
                key={c.key}
                className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
              >
                <span>{c.label}</span>
                {c.done ? (
                  <StatusBadge tone="ok">Completo</StatusBadge>
                ) : (
                  <StatusBadge tone="warn">Pendiente</StatusBadge>
                )}
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <h2 className="mb-3 text-lg font-semibold">Historial</h2>
          <ol className="space-y-4">
            {timeline.map((e) => (
              <li key={e.id} className="border-l-2 border-cloud pl-4">
                <p className="font-medium">
                  {e.fromStatus ? `${MERCHANT_STATUS_LABELS[e.fromStatus]} → ` : ''}
                  {MERCHANT_STATUS_LABELS[e.toStatus]}
                </p>
                {e.reason ? <p className="text-steel">Motivo: {e.reason}</p> : null}
                <p className="text-[13px] text-fog">
                  {new Date(e.createdAt).toLocaleString('es-PE')}
                </p>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </>
  );
}
