'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import type { PaymentConnectionDto } from '@marketplace/contracts';
import { Alert, Button, ConnectionStatusBadge, Dialog } from '@marketplace/ui';

/** Conexión de la cuenta de cobro del comercio. Los tokens del proveedor nunca llegan al navegador. */
export function PaymentConnection({
  connection,
  canManage,
  flash,
}: {
  connection: PaymentConnectionDto;
  canManage: boolean;
  flash?: 'connected' | 'error' | undefined;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'seller' }).seller;
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connected = connection.status === 'CONNECTED';

  async function connect() {
    setPending(true);
    setError(null);
    try {
      const res = await api.connectPayments();
      if (res.authorizationUrl) {
        window.location.assign(res.authorizationUrl); // OAuth real: autoriza en el sitio del proveedor
        return;
      }
      router.refresh();
    } catch (e) {
      setError(
        e instanceof ApiError ? e.message : 'No pudimos conectar la cuenta. Intenta de nuevo.',
      );
    } finally {
      setPending(false);
    }
  }

  async function disconnect() {
    setPending(true);
    setError(null);
    try {
      await api.disconnectPayments();
      setConfirm(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No pudimos desconectar. Intenta de nuevo.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-4">
      {flash === 'connected' ? <Alert tone="ok">Cuenta de cobro conectada.</Alert> : null}
      {flash === 'error' ? (
        <Alert tone="err">No pudimos completar la autorización. Inicia la conexión de nuevo.</Alert>
      ) : null}
      {error ? <Alert tone="err">{error}</Alert> : null}
      {connection.simulated ? (
        <Alert tone="warn" title="Modo prueba">
          Esta cuenta de cobro es simulada (solo desarrollo): no existe en ningún proveedor real y
          no se mueve dinero.
        </Alert>
      ) : null}

      <section
        className="rounded-panel border border-cloud bg-snow p-5"
        aria-label="Estado de la cuenta de cobro"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[13px] text-fog">Proveedor</p>
            <p className="font-medium">
              {connection.provider === 'mercadopago' ? 'Mercado Pago' : 'Pasarela simulada'}
            </p>
          </div>
          <ConnectionStatusBadge status={connection.status} />
        </div>
        <dl className="mt-4 grid gap-3 text-[14px] sm:grid-cols-2">
          <div>
            <dt className="text-fog">Cuenta</dt>
            <dd className="break-all font-mono text-[13px]">
              {connection.externalAccountId ?? '—'}
            </dd>
          </div>
          <div>
            <dt className="text-fog">Conectada</dt>
            <dd>
              {connection.connectedAt
                ? new Date(connection.connectedAt).toLocaleString('es-PE', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })
                : '—'}
            </dd>
          </div>
        </dl>
        <p className="mt-4 text-[13px] text-steel">
          El cobro de cada venta se acredita en TU cuenta del proveedor; la plataforma solo retiene
          su comisión. Sin una conexión vigente, tus productos no se pueden comprar.
        </p>
        {canManage ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {!connected ? (
              <Button onClick={() => void connect()} loading={pending}>
                {connection.status === 'NOT_CONNECTED'
                  ? 'Conectar cuenta de cobro'
                  : 'Reconectar cuenta'}
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => setConfirm(true)}>
                Desconectar
              </Button>
            )}
          </div>
        ) : (
          <Alert tone="info" className="mt-4">
            Solo el propietario del comercio puede conectar o desconectar la cuenta de cobro.
          </Alert>
        )}
      </section>

      <Dialog
        open={confirm}
        onClose={() => !pending && setConfirm(false)}
        title="¿Desconectar la cuenta de cobro?"
        description="No podrás recibir pagos nuevos hasta reconectar. Los pedidos y pagos anteriores se conservan."
      >
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirm(false)} disabled={pending}>
            Volver
          </Button>
          <Button variant="danger" loading={pending} onClick={() => void disconnect()}>
            Sí, desconectar
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
