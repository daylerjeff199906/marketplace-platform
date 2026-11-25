'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import type { ReturnDto } from '@marketplace/contracts';
import { Alert, Button, Dialog, TextareaField } from '@marketplace/ui';

type Mode = 'approve' | 'reject' | 'receive';

/** Acciones del vendedor sobre una devolución. Cada decisión queda en el historial con su motivo. */
export function ReturnActions({ ret }: { ret: ReturnDto }) {
  const router = useRouter();
  const api = createApiClient({ app: 'seller' }).seller;
  const [mode, setMode] = useState<Mode | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!mode) return;
    const d = new FormData(e.currentTarget);
    const note = String(d.get('note') ?? '').trim();
    setPending(true);
    setError(null);
    try {
      if (mode === 'approve') await api.approveReturn(ret.id, note || null);
      else if (mode === 'reject') await api.rejectReturn(ret.id, note);
      else
        await api.receiveReturn(ret.id, {
          note: note || null,
          items: ret.items.map((i) => ({
            orderItemId: i.orderItemId,
            restock: d.get(`restock-${i.orderItemId}`) === 'on',
          })),
        });
      setMode(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Ocurrió un error inesperado.');
    } finally {
      setPending(false);
    }
  }

  if (ret.status !== 'REQUESTED' && ret.status !== 'APPROVED') {
    return <span className="text-[13px] text-fog">Sin acciones</span>;
  }
  const titles: Record<Mode, string> = {
    approve: 'Aprobar devolución',
    reject: 'Rechazar devolución',
    receive: 'Registrar recepción',
  };
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {ret.status === 'REQUESTED' ? (
          <>
            <Button onClick={() => setMode('approve')}>Aprobar</Button>
            <Button variant="danger" onClick={() => setMode('reject')}>
              Rechazar
            </Button>
          </>
        ) : (
          <Button onClick={() => setMode('receive')}>Registrar recepción</Button>
        )}
      </div>
      <Dialog
        open={mode !== null}
        onClose={() => !pending && setMode(null)}
        title={mode ? titles[mode] : ''}
        description={
          mode === 'receive'
            ? 'Marca los artículos que vuelven a estar vendibles: solo esos se reponen al inventario. El reembolso lo gestiona la plataforma.'
            : mode === 'reject'
              ? 'El comprador verá tu motivo.'
              : 'El comprador será avisado. En la nota indica cómo debe enviarte el producto: dirección de recepción, transportista y plazo.'
        }
      >
        <form noValidate onSubmit={(e) => void submit(e)} className="space-y-4">
          {error ? <Alert tone="err">{error}</Alert> : null}
          {mode === 'receive' ? (
            <ul className="space-y-2">
              {ret.items.map((i) => (
                <li key={i.orderItemId}>
                  <label className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      name={`restock-${i.orderItemId}`}
                      className="size-5 accent-obsidian"
                    />
                    <span>
                      {i.quantity} × {i.productName}{' '}
                      <span className="text-fog">— vuelve a stock</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          ) : null}
          <TextareaField
            label={
              mode === 'reject'
                ? 'Motivo (obligatorio)'
                : mode === 'approve'
                  ? 'Instrucciones de envío de vuelta (opcional)'
                  : 'Nota (opcional)'
            }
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
