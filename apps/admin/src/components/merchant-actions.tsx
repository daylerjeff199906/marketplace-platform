'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient, type AdminMerchantAction } from '@marketplace/api-client';
import { Alert, Button, Dialog, TextareaField } from '@marketplace/ui';

const CONFIG: Record<
  string,
  {
    label: string;
    endpoint: AdminMerchantAction;
    reasonRequired: boolean;
    variant: 'primary' | 'secondary' | 'danger';
    confirm: string;
  }
> = {
  approve: {
    label: 'Aprobar',
    endpoint: 'approve',
    reasonRequired: false,
    variant: 'primary',
    confirm:
      'El comercio podrá publicar ofertas. Se notificará al propietario y quedará registrado en auditoría.',
  },
  request_changes: {
    label: 'Solicitar cambios',
    endpoint: 'request-changes',
    reasonRequired: true,
    variant: 'secondary',
    confirm: 'El vendedor verá el motivo y podrá corregir y reenviar su solicitud.',
  },
  reject: {
    label: 'Rechazar',
    endpoint: 'reject',
    reasonRequired: true,
    variant: 'danger',
    confirm: 'El rechazo es definitivo: no podrá reenviarse. El motivo se muestra al vendedor.',
  },
  suspend: {
    label: 'Suspender',
    endpoint: 'suspend',
    reasonRequired: true,
    variant: 'danger',
    confirm: 'Se ocultará la tienda y no se aceptarán nuevas compras. Se conserva el historial.',
  },
  reactivate: {
    label: 'Reactivar',
    endpoint: 'reactivate',
    reasonRequired: true,
    variant: 'primary',
    confirm: 'La tienda volverá a ser visible y a recibir compras.',
  },
};

export function MerchantActions({ id, actions }: { id: string; actions: string[] }) {
  const router = useRouter();
  const [current, setCurrent] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const cfg = current ? CONFIG[current] : undefined;

  if (actions.length === 0)
    return (
      <p className="text-[13px] text-fog">
        No hay acciones disponibles para tu rol o para este estado.
      </p>
    );

  async function confirm(form: FormData) {
    if (!cfg) return;
    setPending(true);
    setError(null);
    try {
      const reason = String(form.get('reason') ?? '').trim();
      await createApiClient({ app: 'admin' }).admin.merchantAction(
        id,
        cfg.endpoint,
        reason || undefined,
      );
      setCurrent(null);
      router.refresh();
    } catch (e) {
      setError(
        e instanceof ApiError ? e : new ApiError(0, 'NETWORK', 'Ocurrió un error inesperado.'),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {actions.map((a) => (
          <Button
            key={a}
            variant={CONFIG[a]?.variant ?? 'secondary'}
            onClick={() => {
              setError(null);
              setCurrent(a);
            }}
          >
            {CONFIG[a]?.label ?? a}
          </Button>
        ))}
      </div>
      <Dialog
        open={current !== null}
        onClose={() => !pending && setCurrent(null)}
        title={cfg?.label ?? ''}
        description={cfg?.confirm}
      >
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void confirm(new FormData(e.currentTarget));
          }}
          className="space-y-4"
        >
          {error ? (
            <Alert tone="err" title={error.status === 409 ? 'Conflicto' : 'No se pudo completar'}>
              {error.message}
              {error.status === 409
                ? ' Cierra este diálogo y recarga para ver el estado actual.'
                : ''}
            </Alert>
          ) : null}
          {cfg?.reasonRequired ? (
            <TextareaField
              label="Motivo (obligatorio)"
              name="reason"
              required
              minLength={5}
              maxLength={500}
              error={error?.fieldErrors.reason?.[0]}
            />
          ) : (
            <TextareaField label="Nota interna (opcional)" name="reason" maxLength={500} />
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCurrent(null)} disabled={pending}>
              Cancelar
            </Button>
            <Button
              type="submit"
              variant={cfg?.variant === 'danger' ? 'danger' : 'primary'}
              loading={pending}
            >
              Confirmar
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
