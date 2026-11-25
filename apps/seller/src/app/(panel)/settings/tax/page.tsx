import type { Metadata } from 'next';
import Link from 'next/link';
import { FISCAL_DOC_LABELS } from '@marketplace/contracts';
import { Alert, Card, DataTable, PageHeader, StatusBadge } from '@marketplace/ui';
import { serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Datos fiscales' };

const STATUS = {
  PENDING_VERIFICATION: { tone: 'warn', label: 'Pendiente de verificación' },
  VERIFIED: { tone: 'ok', label: 'Verificado' },
  REJECTED: { tone: 'err', label: 'Rechazado' },
  SUPERSEDED: { tone: 'info', label: 'Reemplazado por un cambio de RUC' },
} as const;

export default async function TaxSettingsPage() {
  const { issuers, provider } = await (await serverApi()).seller.issuer();
  return (
    <>
      <PageHeader
        title="Datos fiscales"
        description="Emisor de tus comprobantes: RUC, estado de verificación y series propias."
        breadcrumb={[{ label: 'Configuración' }, { label: 'Datos fiscales' }]}
      />
      <Alert tone="info" className="mb-4">
        ¿Cambió tu RUC o la razón social? Los datos de un comercio aprobado no se editan
        directamente:{' '}
        <Link href="/settings/changes" className="underline underline-offset-2">
          pide el cambio aquí
        </Link>
        .
      </Alert>
      <Alert
        tone={provider.simulated ? 'warn' : 'info'}
        title={provider.simulated ? 'Modo prueba' : 'Proveedor fiscal'}
        className="mb-4"
      >
        {provider.note}
      </Alert>
      {issuers.length === 0 ? (
        <Alert tone="warn" title="Sin perfil tributario">
          Completa tus datos fiscales en el alta de tu comercio para poder emitir comprobantes.
        </Alert>
      ) : (
        <div className="space-y-4">
          {issuers.map((i) => (
            <Card key={i.taxProfileId}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-semibold">{i.legalName}</p>
                  <p className="text-[14px] text-steel">
                    RUC {i.ruc} · {i.fiscalAddress}
                  </p>
                </div>
                <StatusBadge tone={STATUS[i.status].tone}>{STATUS[i.status].label}</StatusBadge>
              </div>
              <p className="mt-3 text-[13px] text-fog">
                La verificación la realiza la plataforma con evidencia. El formato del RUC no
                implica habilitación ante SUNAT: cada comprobante se emite con este RUC, nunca con
                el de otro comercio.
              </p>
              <p className="mt-3 text-[14px]">
                Conexión con el proveedor:{' '}
                {i.connection
                  ? `${i.connection.provider === 'fake' ? 'simulada' : i.connection.provider} (${i.connection.status === 'CONNECTED' ? 'activa' : 'inactiva'})`
                  : 'sin conexión'}
              </p>
              {i.series.length > 0 ? (
                <div className="mt-4">
                  <DataTable
                    caption="Series de este emisor"
                    rows={i.series}
                    rowKey={(s) => `${s.documentType}-${s.series}`}
                    empty={<p>Sin series</p>}
                    columns={[
                      {
                        key: 't',
                        header: 'Documento',
                        cell: (s) => FISCAL_DOC_LABELS[s.documentType],
                      },
                      { key: 's', header: 'Serie', cell: (s) => s.series },
                      {
                        key: 'n',
                        header: 'Próximo correlativo',
                        className: 'tabular-nums',
                        cell: (s) => String(s.nextCorrelative).padStart(8, '0'),
                      },
                    ]}
                  />
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
