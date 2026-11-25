'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { createApiClient, type ApiError } from '@marketplace/api-client';
import type { SellerOrderDetailDto } from '@marketplace/contracts';
import { Alert, Button, Dialog, TextField } from '@marketplace/ui';
import { fieldError, toApiError } from '../lib/client';

/** Acciones de despacho manual. La API vuelve a validar el estado y el permiso; este componente solo las ofrece. */
export function OrderActions({ order }: { order: SellerOrderDetailDto }) {
  const router = useRouter();
  const api = createApiClient({ app: 'seller' }).seller;
  const [pending, setPending] = useState(false);
  const [shipOpen, setShipOpen] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const pickup = order.fulfillment === 'PICKUP';

  async function run(action: () => Promise<unknown>) {
    setPending(true);
    setError(null);
    try {
      await action();
      setShipOpen(false);
      router.refresh();
    } catch (e) {
      setError(toApiError(e));
    } finally {
      setPending(false);
    }
  }

  function ship(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const tracking = String(d.get('trackingCode') ?? '').trim();
    void run(() =>
      api.shipOrder(order.id, {
        carrier: String(d.get('carrier') ?? '').trim(),
        trackingCode: tracking || null,
      }),
    );
  }

  if (order.availableActions.length === 0) {
    return (
      <p className="text-[14px] text-fog">
        {order.status === 'PENDING_PAYMENT'
          ? 'Sin acciones: el pedido aún no está pagado.'
          : 'No hay acciones disponibles para tu rol o para este estado.'}
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <div aria-live="polite">
        {error && !shipOpen ? (
          <Alert tone="err" title="No se pudo completar">
            {error.message}
          </Alert>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        {order.availableActions.includes('prepare') ? (
          <Button loading={pending} onClick={() => void run(() => api.prepareOrder(order.id))}>
            Marcar en preparación
          </Button>
        ) : null}
        {order.availableActions.includes('ship') ? (
          pickup ? (
            // Recojo en tienda: sin transportista ni código; el comprador recibe el aviso «listo para recoger».
            <Button loading={pending} onClick={() => void run(() => api.shipOrder(order.id, {}))}>
              Marcar listo para recoger
            </Button>
          ) : (
            <Button
              onClick={() => {
                setError(null);
                setShipOpen(true);
              }}
            >
              Registrar despacho
            </Button>
          )
        ) : null}
        {order.availableActions.includes('deliver') ? (
          <Button loading={pending} onClick={() => void run(() => api.deliverOrder(order.id))}>
            {pickup ? 'Entregado al comprador (retiró)' : 'Marcar como entregado'}
          </Button>
        ) : null}
      </div>

      <Dialog
        open={shipOpen}
        onClose={() => !pending && setShipOpen(false)}
        title="Registrar despacho"
        description="Se avisará al comprador por correo con el transportista y el código de seguimiento."
      >
        <form noValidate onSubmit={ship} className="space-y-4">
          {error ? (
            <Alert tone="err" title="No se pudo registrar">
              {error.message}
            </Alert>
          ) : null}
          <TextField
            label="Transportista"
            name="carrier"
            required
            maxLength={60}
            placeholder="Ej.: Olva Courier, Shalom, Serpost"
            error={fieldError(error, 'carrier')}
          />
          <TextField
            label="Código de seguimiento (opcional)"
            name="trackingCode"
            maxLength={60}
            error={fieldError(error, 'trackingCode')}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShipOpen(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" loading={pending}>
              Confirmar despacho
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
