import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError } from '@marketplace/api-client';
import { MERCHANT_STATUS_LABELS, PlatformPermission } from '@marketplace/contracts';
import { Alert, Card, MerchantStatusBadge, PageHeader, VerificationBadge } from '@marketplace/ui';
import { IdentityReview } from '../../../../components/identity-review';
import { AdminTeamPanel, DocumentReview } from '../../../../components/merchant-admin-panels';
import { MerchantActions } from '../../../../components/merchant-actions';
import { SetupLinkPanel } from '../../../../components/setup-link-panel';
import { can, requireAdmin, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Detalle de comercio' };

const TABS = [
  ['resumen', 'Resumen'],
  ['contacto', 'Contacto'],
  ['miembros', 'Miembros'],
  ['identidad', 'Identidad'],
  ['documentos', 'Documentos'],
  ['historial', 'Historial'],
] as const;

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> };

export default async function MerchantDetailPage({ params, searchParams }: Props) {
  const me = await requireAdmin();
  const { id } = await params;
  const requestedTab = (await searchParams).tab;
  const tab = TABS.some(([k]) => k === requestedTab) ? (requestedTab as string) : 'resumen';

  let m;
  try {
    m = await (await serverApi()).admin.merchant(id);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }

  return (
    <>
      <PageHeader
        title={m.name}
        description={`/${m.slug} · ${m.type === 'PLATFORM' ? 'Tienda de la plataforma' : 'Vendedor externo'}`}
        breadcrumb={[{ label: 'Comercios', href: '/merchants' }, { label: m.name }]}
        actions={
          <span className="flex flex-wrap items-center gap-2">
            <VerificationBadge level={m.verificationLevel} />
            <MerchantStatusBadge status={m.status} />
          </span>
        }
      />

      {m.statusReason ? (
        <Alert
          tone="warn"
          title={`Motivo del estado "${MERCHANT_STATUS_LABELS[m.status]}"`}
          className="mb-4"
        >
          {m.statusReason}
        </Alert>
      ) : null}

      <Card className="mb-4">
        <h2 className="mb-3 text-lg font-semibold">Acciones</h2>
        <MerchantActions id={m.id} actions={m.availableActions} />
        {m.ownerActivated === false &&
        m.type === 'THIRD_PARTY' &&
        can(me, PlatformPermission.MERCHANTS_REVIEW) ? (
          <div className="mt-5 border-t border-cloud pt-5">
            <SetupLinkPanel
              merchantId={m.id}
              merchantName={m.name}
              ownerName={m.ownerName ?? 'titular'}
              ownerEmail={m.ownerEmail ?? ''}
              phone={m.contactPhone}
            />
          </div>
        ) : null}
      </Card>

      <nav
        aria-label="Secciones del comercio"
        className="mb-4 flex flex-wrap gap-1 border-b border-cloud"
      >
        {TABS.map(([key, label]) => (
          <Link
            key={key}
            href={`/merchants/${m.id}?tab=${key}`}
            aria-current={tab === key ? 'page' : undefined}
            className={`-mb-px border-b-2 px-4 py-2.5 text-[14px] ${tab === key ? 'border-obsidian font-medium text-obsidian' : 'border-transparent text-steel hover:text-obsidian'}`}
          >
            {label}
          </Link>
        ))}
      </nav>

      {tab === 'resumen' ? (
        <Card>
          <dl className="grid gap-4 sm:grid-cols-2">
            <Item
              label="Propietario"
              value={m.ownerName ? `${m.ownerName} (${m.ownerEmail})` : '—'}
            />
            <Item label="Alta" value={new Date(m.createdAt).toLocaleString('es-PE')} />
            <Item
              label="Enviado a revisión"
              value={m.submittedAt ? new Date(m.submittedAt).toLocaleString('es-PE') : '—'}
            />
            <Item label="Descripción" value={m.description ?? '—'} />
            <Item
              label="RUC"
              value={m.ruc ?? (m.rucMasked ? `${m.rucMasked} (enmascarado)` : '—')}
            />
            <Item
              label="Razón social"
              value={m.legalName ?? (m.rucMasked ? 'Visible con permiso' : '—')}
            />
            <Item
              label="Verificación tributaria"
              value={
                m.taxStatus === 'VERIFIED'
                  ? 'Verificado por la plataforma'
                  : m.taxStatus
                    ? 'Pendiente: solo se validó el formato del RUC'
                    : '—'
              }
            />
          </dl>
        </Card>
      ) : null}

      {tab === 'contacto' ? (
        <Card>
          <dl className="grid gap-4 sm:grid-cols-2">
            <Item label="Correo de contacto" value={m.contactEmail} />
            <Item label="Teléfono" value={m.contactPhone} />
            <Item
              label="Dirección"
              value={
                m.address
                  ? `${m.address.addressLine} (ubigeo ${m.address.ubigeo})${m.address.reference ? ` · ${m.address.reference}` : ''}`
                  : 'Visible con permiso o aún no registrada'
              }
            />
          </dl>
        </Card>
      ) : null}

      {tab === 'miembros' ? (
        <TeamTab id={m.id} canManage={can(me, PlatformPermission.MERCHANTS_REVIEW)} />
      ) : null}

      {tab === 'identidad' ? (
        <IdentityReview merchant={m} canReview={can(me, PlatformPermission.MERCHANTS_REVIEW)} />
      ) : null}

      {tab === 'documentos' ? (
        <DocumentsTab id={m.id} canReview={can(me, PlatformPermission.MERCHANTS_REVIEW)} />
      ) : null}

      {tab === 'historial' ? (
        <Card>
          <ol className="space-y-4">
            {m.timeline.map((e) => (
              <li key={e.id} className="border-l-2 border-cloud pl-4">
                <p className="font-medium">
                  {e.fromStatus ? `${MERCHANT_STATUS_LABELS[e.fromStatus]} → ` : ''}
                  {MERCHANT_STATUS_LABELS[e.toStatus]}
                </p>
                {e.reason ? <p className="text-steel">Motivo: {e.reason}</p> : null}
                <p className="text-[13px] text-fog">
                  {e.actorName ?? 'Sistema'} · {new Date(e.createdAt).toLocaleString('es-PE')}
                </p>
              </li>
            ))}
          </ol>
        </Card>
      ) : null}
    </>
  );
}

async function TeamTab({ id, canManage }: { id: string; canManage: boolean }) {
  let data;
  try {
    data = await (await serverApi()).admin.merchantTeam(id);
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) {
      return (
        <Alert tone="warn" title="Sin permiso">
          Tu rol no puede ver el equipo de los comercios.
        </Alert>
      );
    }
    throw e;
  }
  return (
    <AdminTeamPanel
      merchantId={id}
      members={data.members}
      invitations={data.invitations}
      canManage={canManage}
    />
  );
}

async function DocumentsTab({ id, canReview }: { id: string; canReview: boolean }) {
  let data;
  try {
    data = await (await serverApi()).admin.merchantDocuments(id);
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) {
      return (
        <Alert tone="warn" title="Sin permiso">
          Tu rol no puede ver los documentos de los comercios.
        </Alert>
      );
    }
    throw e;
  }
  return <DocumentReview merchantId={id} data={data} canReview={canReview} />;
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[13px] text-fog">{label}</dt>
      <dd className="mt-0.5 break-words">{value}</dd>
    </div>
  );
}
