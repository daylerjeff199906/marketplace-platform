'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import type { StoreSettingsDto } from '@marketplace/contracts';
import { Alert, Button, CheckboxField, TextField, TextareaField } from '@marketplace/ui';
import { fieldError, toApiError } from '../lib/client';

/**
 * Recojo en tienda y peso predeterminado. El recojo usa la dirección de la tienda (Mi tienda): el comprador la ve
 * solo al elegir esa opción en el checkout y queda guardada en el pedido.
 */
export function PickupSettings({ store, canEdit }: { store: StoreSettingsDto; canEdit: boolean }) {
  const router = useRouter();
  const api = createApiClient({ app: 'seller' }).seller;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const grams = Number(String(d.get('defaultGrams') ?? '').trim());
    if (!Number.isInteger(grams) || grams < 1 || grams > 1_000_000) {
      setError(
        new ApiError(400, 'VALIDATION_FAILED', 'Indica un peso en gramos entre 1 y 1 000 000.', {
          fields: { defaultItemWeightGrams: ['Peso no válido'] },
        }),
      );
      return;
    }
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      await api.updateStore({
        pickupEnabled: d.get('pickupEnabled') === 'on',
        pickupInstructions: String(d.get('pickupInstructions') ?? '').trim() || null,
        defaultItemWeightGrams: grams,
      });
      setNotice('Configuración guardada.');
      router.refresh();
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={save}
      className="mb-6 space-y-4 rounded-panel border border-cloud bg-snow p-5"
      aria-label="Recojo en tienda"
    >
      <h2 className="text-lg font-semibold">Recojo en tienda y peso predeterminado</h2>
      {notice ? <Alert tone="ok">{notice}</Alert> : null}
      {error ? <Alert tone="err">{error.message}</Alert> : null}
      <CheckboxField
        name="pickupEnabled"
        defaultChecked={store.pickupEnabled}
        disabled={!canEdit}
        label="Ofrecer recojo en tienda (sin costo de envío para el comprador)."
      />
      <TextareaField
        label="Indicaciones para el retiro (opcional)"
        name="pickupInstructions"
        defaultValue={store.pickupInstructions ?? ''}
        maxLength={500}
        disabled={!canEdit}
        hint="Ej.: «Pregunta por Rosa en el mostrador». Se muestran junto a la dirección de tu tienda y tu horario de atención."
      />
      <TextField
        label="Peso predeterminado por unidad (g)"
        name="defaultGrams"
        inputMode="numeric"
        defaultValue={store.defaultItemWeightGrams}
        disabled={!canEdit}
        hint="Se usa para calcular el envío cuando una variante no tiene peso declarado."
        error={fieldError(error, 'defaultItemWeightGrams')}
      />
      {canEdit ? (
        <div className="flex justify-end">
          <Button type="submit" loading={pending}>
            Guardar
          </Button>
        </div>
      ) : null}
    </form>
  );
}
