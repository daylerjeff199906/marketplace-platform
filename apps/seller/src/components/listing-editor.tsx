'use client';

import { useRouter } from 'next/navigation';
import { useId, useState, type FormEvent } from 'react';
import { Pause, Play, Rocket, Save } from 'lucide-react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { formatMinor, parseSolesToMinor, type ListingDto } from '@marketplace/contracts';
import { Alert, Button, ListingStatusBadge, TextField } from '@marketplace/ui';
import { fieldError, toApiError } from '../lib/client';
import { publish, publishTarget } from '../lib/publish';

/** Datos comerciales de la oferta (precio, SKU) y sus transiciones. El producto global se edita aparte. */
export function ListingEditor({
  listing,
  canWrite,
  directPublish = false,
}: {
  listing: ListingDto;
  canWrite: boolean;
  directPublish?: boolean;
}) {
  const router = useRouter();
  const formId = useId();
  const api = createApiClient({ app: 'seller' });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const skuEditable = listing.status === 'DRAFT' || listing.status === 'REJECTED';
  const target = publishTarget(listing.product, [listing]);

  async function run(action: () => Promise<unknown>, success: string) {
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(success);
    } catch (e) {
      setError(toApiError(e));
    } finally {
      // También tras un error: la ficha pudo quedar publicada antes de fallar la oferta.
      router.refresh();
      setPending(false);
    }
  }

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const price = parseSolesToMinor(String(d.get('price') ?? ''));
    const sku = String(d.get('sku') ?? '').trim();
    if (!price) {
      setError(
        new ApiError(400, 'VALIDATION_FAILED', 'Usa un importe válido, por ejemplo 59,90.', {
          fields: { priceMinor: ['Importe no válido'] },
        }),
      );
      return;
    }
    const body: { priceMinor?: string; sellerSku?: string; version: number } = {
      version: listing.version,
    };
    if (price !== listing.priceMinor) body.priceMinor = price;
    if (skuEditable && sku !== listing.sellerSku) body.sellerSku = sku;
    if (!body.priceMinor && !body.sellerSku) {
      setNotice('No hay cambios para guardar.');
      return;
    }
    void run(() => api.seller.updateListing(listing.id, body), 'Oferta actualizada.');
  }

  return (
    <section
      aria-labelledby="oferta"
      className="space-y-4 rounded-panel border border-cloud bg-snow p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="oferta" className="text-lg font-semibold">
          Tu oferta
        </h2>
        <ListingStatusBadge status={listing.status} />
      </div>

      {listing.status === 'REJECTED' && listing.statusReason ? (
        <Alert tone="err" title="La plataforma rechazó esta oferta">
          {listing.statusReason}
        </Alert>
      ) : null}
      {listing.pausedByAdmin ? (
        <Alert tone="warn" title="Pausada por la plataforma">
          {listing.statusReason ?? 'Contacta a soporte para reactivarla.'}
        </Alert>
      ) : null}
      {listing.blockers.length > 0 && listing.status !== 'DRAFT' ? (
        <Alert tone="info" title="Aún no es visible para compradores">
          <ul className="list-disc pl-5">
            {listing.blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      <div aria-live="polite" className="space-y-3">
        {error ? (
          <Alert
            tone="err"
            title={error.code === 'VERSION_CONFLICT' ? 'Cambios simultáneos' : 'No se pudo guardar'}
          >
            {error.message}
            {error.code === 'VERSION_CONFLICT'
              ? ' Recarga la página para ver la versión actual.'
              : ''}
          </Alert>
        ) : null}
        {notice ? <Alert tone="ok">{notice}</Alert> : null}
      </div>

      <form
        id={formId}
        noValidate
        onSubmit={save}
        className="grid gap-4 sm:grid-cols-2"
        key={listing.version}
      >
        <TextField
          label="SKU"
          name="sku"
          required
          maxLength={40}
          defaultValue={listing.sellerSku}
          disabled={!canWrite || !skuEditable}
          hint={skuEditable ? undefined : 'El SKU no cambia una vez enviada la oferta.'}
          error={fieldError(error, 'sellerSku')}
        />
        <TextField
          label="Precio (S/)"
          name="price"
          required
          inputMode="decimal"
          defaultValue={(Number(listing.priceMinor) / 100).toFixed(2).replace('.', ',')}
          disabled={!canWrite}
          hint={`Actual: ${formatMinor(listing.priceMinor)}. Cambiar el precio no altera pedidos ya confirmados.`}
          error={fieldError(error, 'priceMinor')}
        />
      </form>

      {canWrite ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-cloud pt-4">
          <div className="flex flex-wrap items-center gap-3">
            {target ? (
              <Button
                loading={pending}
                onClick={() =>
                  void run(
                    () => publish(api, target),
                    directPublish ? 'Producto publicado.' : 'Enviado a moderación.',
                  )
                }
              >
                <Rocket className="size-4" aria-hidden="true" />
                {directPublish ? 'Publicar producto' : 'Enviar a moderación'}
              </Button>
            ) : null}
            {listing.status === 'ACTIVE' ? (
              <>
                <Button
                  variant="secondary"
                  loading={pending}
                  onClick={() =>
                    void run(() => api.seller.listingAction(listing.id, 'pause'), 'Oferta pausada.')
                  }
                >
                  <Pause className="size-4" aria-hidden="true" />
                  Pausar oferta
                </Button>
                <span className="text-[13px] text-fog">Visible en la tienda.</span>
              </>
            ) : null}
            {listing.status === 'PAUSED' && !listing.pausedByAdmin ? (
              <>
                <Button
                  variant="secondary"
                  loading={pending}
                  onClick={() =>
                    void run(
                      () => api.seller.listingAction(listing.id, 'resume'),
                      'Oferta reanudada.',
                    )
                  }
                >
                  <Play className="size-4" aria-hidden="true" />
                  Reanudar oferta
                </Button>
                <span className="text-[13px] text-fog">Pausada: no se muestra en la tienda.</span>
              </>
            ) : null}
          </div>
          <Button type="submit" form={formId} loading={pending}>
            <Save className="size-4" aria-hidden="true" />
            Guardar cambios
          </Button>
        </div>
      ) : null}
    </section>
  );
}
