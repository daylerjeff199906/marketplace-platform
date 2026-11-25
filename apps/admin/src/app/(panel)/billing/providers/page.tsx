import type { Metadata } from 'next';
import { Alert, Card, PageHeader, StatusBadge } from '@marketplace/ui';
import { requireAdmin, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Proveedores fiscales' };

export default async function ProvidersPage() {
  await requireAdmin();
  const p = await (await serverApi()).admin.fiscalProvider();
  return (
    <>
      <PageHeader
        title="Proveedores fiscales"
        description="Proveedor de emisión configurado en el servidor. Las credenciales nunca se muestran aquí."
        breadcrumb={[{ label: 'Tributación' }, { label: 'Proveedores' }]}
      />
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-lg font-semibold">
              {p.provider === 'fake' ? 'Proveedor simulado (FakeFiscalProvider)' : 'PSE (API)'}
            </p>
            <p className="mt-1 text-[14px] text-steel">{p.note}</p>
          </div>
          <StatusBadge tone={p.configured ? (p.simulated ? 'warn' : 'ok') : 'err'}>
            {p.configured ? (p.simulated ? 'Simulado' : 'Configurado') : 'No configurado'}
          </StatusBadge>
        </div>
      </Card>
      <Alert tone="info" title="Antes de producción" className="mt-4">
        Se requiere convenio con un PSE o solución SEE, credenciales por emisor, pruebas de
        interoperabilidad y validación de tipos de comprobante, IGV y notas por un contador peruano
        (docs/09). El proveedor simulado nunca marca un comprobante como aceptado por SUNAT.
      </Alert>
    </>
  );
}
