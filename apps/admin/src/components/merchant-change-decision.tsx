'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import type { MerchantChangeDto } from '@marketplace/contracts';
import { Alert, Button, Dialog, TextareaField } from '@marketplace/ui';

const msg = (e: unknown) => (e instanceof ApiError ? e.message : 'Ocurrió un error inesperado.');

/**
 * Decisión sobre un cambio de RUC o de titular. Aprobar APLICA el cambio (con sus consecuencias, que se muestran
 * antes); rechazar exige un motivo que el titular recibe por correo. Queda auditado y la solicitud pasa a ser inmutable.
 */
export function MerchantChangeDecision({ change }: { change: MerchantChangeDto }) {
  const router = useRouter();
  const api = createApiClient({ app: 'admin' }).admin;
  const [mode, setMode] = useState<'approve' | 'reject' | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!mode) return;
    const note = String(new FormData(e.currentTarget).get('note') ?? '').trim();
    setPending(true);
    setError(null);
    try {
      if (mode === 'approve') await api.approveMerchantChange(change.id, note || undefined);
      else await api.rejectMerchantChange(change.id, note);
      setMode(null);
      router.refresh();
    } catch (err) {
      setError(msg(err));
    } finally {
      setPending(false);
    }
  }

  if (change.status !== 'PENDING') return <span className="text-[13px] text-fog">Decidida</span>;
  const effects =
    change.kind === 'TAX_PROFILE'
      ? 'El RUC actual pasa a «Reemplazado» (se conserva su historial), el nuevo queda por verificar en Facturación › Emisores y baja el nivel de verificación del comercio hasta entonces.'
      : 'El titular actual pasa a gerente, el nuevo es propietario, se revoca la cuenta de cobro conectada y se reinicia la verificación de identidad.';
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => {
            setError(null);
            setMode('approve');
          }}
        >
          Aprobar
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            setError(null);
            setMode('reject');
          }}
        >
          Rechazar
        </Button>
      </div>
      <Dialog
        open={mode !== null}
        onClose={() => !pending && setMode(null)}
        title={mode === 'approve' ? 'Aprobar cambio' : 'Rechazar cambio'}
        description={
          mode === 'approve'
            ? effects
            : 'El titular verá tu motivo y recibirá un correo. Podrá pedir el cambio de nuevo.'
        }
      >
        <form noValidate onSubmit={(e) => void submit(e)} className="space-y-4">
          {error ? <Alert tone="err">{error}</Alert> : null}
          <TextareaField
            label={mode === 'reject' ? 'Motivo (obligatorio)' : 'Nota (opcional)'}
            name="note"
            required={mode === 'reject'}
            minLength={mode === 'reject' ? 5 : undefined}
            maxLength={500}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setMode(null)} disabled={pending}>
              Cancelar
            </Button>
            <Button
              type="submit"
              variant={mode === 'reject' ? 'danger' : 'primary'}
              loading={pending}
            >
              {mode === 'approve' ? 'Aprobar y aplicar' : 'Rechazar'}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
