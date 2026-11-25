'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { ApiError, createApiClient, newIdempotencyKey } from '@marketplace/api-client';
import { formatMinor, parseSolesToMinor } from '@marketplace/contracts';
import { Alert, Button, Dialog, TextField, TextareaField } from '@marketplace/ui';

/**
 * Acciones financieras sobre un pago: reconsultar al proveedor y reembolsar (total o parcial).
 * El reembolso lleva una Idempotency-Key estable mientras el diálogo siga abierto: un reintento tras un corte
 * de red NO devuelve el dinero dos veces.
 */
export function PaymentActions({
  intentId,
  refundableMinor,
  canRefund,
  returnId,
}: {
  intentId: string;
  refundableMinor: string;
  canRefund: boolean;
  /** Devolución que origina el reembolso: sin monto se devuelve el valor de lo devuelto. */
  returnId?: string | undefined;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'admin' }).admin;
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const keyRef = useRef<string>(newIdempotencyKey());
  const refundable = BigInt(refundableMinor) > 0n;

  async function refresh() {
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      await api.refreshPayment(intentId);
      setNotice('Estado consultado al proveedor.');
      router.refresh();
    } catch (e) {
      setError(
        e instanceof ApiError ? e : new ApiError(0, 'NETWORK', 'Ocurrió un error inesperado.'),
      );
    } finally {
      setPending(false);
    }
  }

  async function refund(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const raw = String(d.get('amount') ?? '').trim();
    const amountMinor = raw ? parseSolesToMinor(raw) : null;
    if (raw && !amountMinor) {
      setError(
        new ApiError(
          400,
          'VALIDATION_FAILED',
          'Usa un importe válido en soles, por ejemplo 25,00.',
          {},
        ),
      );
      return;
    }
    setPending(true);
    setError(null);
    try {
      await api.refundPayment(
        intentId,
        {
          ...(amountMinor ? { amountMinor } : {}),
          ...(returnId ? { returnId } : {}),
          reason: String(d.get('reason') ?? '').trim(),
        },
        keyRef.current,
      );
      keyRef.current = newIdempotencyKey(); // operación completada: la siguiente será otra
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? err : new ApiError(0, 'NETWORK', 'Ocurrió un error inesperado.'),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-3">
      {returnId ? (
        <Alert tone="info" title="Reembolso por devolución">
          Si dejas el importe vacío se reembolsa el valor exacto de lo devuelto; se genera la nota
          de crédito y la devolución pasa a «Reembolsada».
        </Alert>
      ) : null}
      {notice ? <Alert tone="ok">{notice}</Alert> : null}
      {error && !open ? <Alert tone="err">{error.message}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        {canRefund ? (
          <Button variant="secondary" onClick={() => void refresh()} loading={pending && !open}>
            Reconsultar al proveedor
          </Button>
        ) : null}
        {canRefund && refundable ? (
          <Button
            variant="danger"
            onClick={() => {
              setError(null);
              setOpen(true);
            }}
          >
            Reembolsar
          </Button>
        ) : null}
      </div>
      {!canRefund ? (
        <p className="text-[13px] text-fog">Tu rol puede consultar pagos, pero no reembolsarlos.</p>
      ) : null}
      <Dialog
        open={open}
        onClose={() => !pending && setOpen(false)}
        title="Reembolsar pago"
        description={`Disponible para devolver: ${formatMinor(refundableMinor)}. La comisión de la plataforma se revierte en la misma proporción y el movimiento queda en el libro contable.`}
      >
        <form noValidate onSubmit={(e) => void refund(e)} className="space-y-4">
          {error ? (
            <Alert tone="err" title={error.status === 409 ? 'No se pudo reembolsar' : 'Error'}>
              {error.message}
            </Alert>
          ) : null}
          <TextField
            label="Importe en soles (vacío = todo lo disponible)"
            name="amount"
            inputMode="decimal"
            placeholder={formatMinor(refundableMinor).replace('S/ ', '')}
          />
          <TextareaField
            label="Motivo (obligatorio)"
            name="reason"
            required
            minLength={5}
            maxLength={300}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" variant="danger" loading={pending}>
              Confirmar reembolso
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
