'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { Alert, Button, Dialog, TextareaField } from '@marketplace/ui';

type Kind = 'product' | 'listing';

interface ActionConfig {
  label: string;
  reasonRequired: boolean;
  variant: 'primary' | 'secondary' | 'danger';
  confirm: string;
}

const PRODUCT: Record<string, ActionConfig> = {
  approve: {
    label: 'Aprobar ficha',
    reasonRequired: false,
    variant: 'primary',
    confirm:
      'La ficha pasa a ser pública y otros comercios podrán ofertar sobre ella. Se avisará al vendedor.',
  },
  reject: {
    label: 'Rechazar ficha',
    reasonRequired: true,
    variant: 'danger',
    confirm:
      'El vendedor verá el motivo y podrá corregir y reenviar. Sus ofertas asociadas dejan de ser visibles.',
  },
  archive: {
    label: 'Archivar ficha',
    reasonRequired: true,
    variant: 'danger',
    confirm:
      'La ficha deja de mostrarse y no admite cambios. Los pedidos ya confirmados conservan su snapshot.',
  },
};

const LISTING: Record<string, ActionConfig> = {
  approve: {
    label: 'Aprobar oferta',
    reasonRequired: false,
    variant: 'primary',
    confirm: 'La oferta será visible mientras tenga stock disponible y su comercio esté activo.',
  },
  reject: {
    label: 'Rechazar oferta',
    reasonRequired: true,
    variant: 'danger',
    confirm: 'El vendedor verá el motivo y podrá corregir y reenviar la oferta.',
  },
  pause: {
    label: 'Pausar oferta',
    reasonRequired: true,
    variant: 'secondary',
    confirm: 'La oferta deja de mostrarse y el vendedor no podrá reanudarla por su cuenta.',
  },
  resume: {
    label: 'Reanudar oferta',
    reasonRequired: false,
    variant: 'primary',
    confirm: 'La oferta vuelve a mostrarse si cumple las condiciones de visibilidad.',
  },
};

export function ModerationActions({
  kind,
  id,
  actions,
  compact = false,
}: {
  kind: Kind;
  id: string;
  actions: string[];
  compact?: boolean;
}) {
  const router = useRouter();
  const config = kind === 'product' ? PRODUCT : LISTING;
  const [current, setCurrent] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const cfg = current ? config[current] : undefined;

  if (actions.length === 0) {
    return <span className="text-[13px] text-fog">Sin acciones</span>;
  }

  async function confirm(form: FormData) {
    if (!current) return;
    setPending(true);
    setError(null);
    try {
      const reason = String(form.get('reason') ?? '').trim() || undefined;
      const api = createApiClient({ app: 'admin' }).admin;
      if (kind === 'product') {
        await api.moderateProduct(id, current as 'approve' | 'reject' | 'archive', reason);
      } else {
        await api.moderateListing(id, current as 'approve' | 'reject' | 'pause' | 'resume', reason);
      }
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
            size={compact ? 'sm' : 'md'}
            variant={config[a]?.variant ?? 'secondary'}
            onClick={() => {
              setError(null);
              setCurrent(a);
            }}
          >
            {compact ? (config[a]?.label.split(' ')[0] ?? a) : (config[a]?.label ?? a)}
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
            <Alert
              tone="err"
              title={error.status === 409 ? 'No se puede aplicar' : 'No se pudo completar'}
            >
              {error.message}
            </Alert>
          ) : null}
          <TextareaField
            label={
              cfg?.reasonRequired
                ? 'Motivo (obligatorio, lo verá el vendedor)'
                : 'Nota interna (opcional)'
            }
            name="reason"
            required={cfg?.reasonRequired}
            minLength={cfg?.reasonRequired ? 5 : undefined}
            maxLength={500}
            error={error?.fieldErrors.reason?.[0]}
          />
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
