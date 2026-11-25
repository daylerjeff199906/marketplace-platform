'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { Alert, Button, Dialog, TextareaField } from '@marketplace/ui';

const msg = (e: unknown) => (e instanceof ApiError ? e.message : 'Ocurrió un error inesperado.');

/** Reintento idempotente: conserva serie y número ya asignados; no reabre comprobantes emitidos. */
export function RetryInvoiceButton({ invoiceId }: { invoiceId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function retry() {
    setPending(true);
    setError(null);
    try {
      await createApiClient({ app: 'admin' }).admin.retryInvoice(invoiceId);
      router.refresh();
    } catch (e) {
      setError(msg(e));
    } finally {
      setPending(false);
    }
  }
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button variant="secondary" loading={pending} onClick={() => void retry()}>
        Reintentar
      </Button>
      {error ? <span className="text-[12px] text-err-fg">{error}</span> : null}
    </span>
  );
}

/** Verificación del RUC del emisor (con evidencia fuera del sistema). Crea conexión y series propias. */
export function IssuerActions({ taxProfileId, status }: { taxProfileId: string; status: string }) {
  const router = useRouter();
  const api = createApiClient({ app: 'admin' }).admin;
  const [rejecting, setRejecting] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function verify() {
    setPending(true);
    setError(null);
    try {
      await api.verifyIssuer(taxProfileId);
      router.refresh();
    } catch (e) {
      setError(msg(e));
    } finally {
      setPending(false);
    }
  }
  async function reject(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const reason = String(new FormData(e.currentTarget).get('reason') ?? '').trim();
    setPending(true);
    setError(null);
    try {
      await api.rejectIssuer(taxProfileId, reason);
      setRejecting(false);
      router.refresh();
    } catch (err) {
      setError(msg(err));
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {status !== 'VERIFIED' ? (
          <Button loading={pending && !rejecting} onClick={() => void verify()}>
            Verificar
          </Button>
        ) : null}
        {status !== 'REJECTED' ? (
          <Button variant="danger" onClick={() => setRejecting(true)}>
            Rechazar
          </Button>
        ) : null}
      </div>
      {error && !rejecting ? <p className="mt-1 text-[12px] text-err-fg">{error}</p> : null}
      <Dialog
        open={rejecting}
        onClose={() => !pending && setRejecting(false)}
        title="Rechazar emisor"
        description="El comercio no podrá emitir comprobantes hasta que se verifique su RUC. El motivo queda en auditoría."
      >
        <form noValidate onSubmit={(e) => void reject(e)} className="space-y-4">
          {error ? <Alert tone="err">{error}</Alert> : null}
          <TextareaField
            label="Motivo (obligatorio)"
            name="reason"
            required
            minLength={5}
            maxLength={500}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRejecting(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" variant="danger" loading={pending}>
              Rechazar
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

/** Decisión del operador sobre una solicitud de devolución (disputas). */
export function ReturnDecision({ returnId }: { returnId: string }) {
  const router = useRouter();
  const api = createApiClient({ app: 'admin' }).admin;
  const [mode, setMode] = useState<'approve' | 'reject' | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const note = String(new FormData(e.currentTarget).get('note') ?? '').trim();
    setPending(true);
    setError(null);
    try {
      if (mode === 'approve') await api.approveReturn(returnId, note || null);
      else await api.rejectReturn(returnId, note);
      setMode(null);
      router.refresh();
    } catch (err) {
      setError(msg(err));
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setMode('approve')}>
          Aprobar
        </Button>
        <Button variant="danger" onClick={() => setMode('reject')}>
          Rechazar
        </Button>
      </div>
      <Dialog
        open={mode !== null}
        onClose={() => !pending && setMode(null)}
        title={mode === 'approve' ? 'Aprobar devolución' : 'Rechazar devolución'}
        description="Decisión del operador. Queda registrada con tu usuario y se avisa al comprador."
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
              Confirmar
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
