'use client';

import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { PERU_DEPARTMENTS, type AddressDto } from '@marketplace/contracts';
import { Alert, Button, CheckboxField, SelectField, TextField } from '@marketplace/ui';

/**
 * Alta de dirección de entrega en Perú: eliges el departamento y escribes provincia y distrito. El costo de envío
 * depende del departamento de destino (y del peso del pedido), así que el servidor guarda el código INEI del
 * departamento (DD0000); provincia y distrito quedan dentro de la dirección que lee el transportista.
 */
export function AddressForm({
  onSaved,
  onCancel,
  defaultFirst = false,
}: {
  onSaved: (address: AddressDto) => void;
  onCancel?: () => void;
  defaultFirst?: boolean;
}) {
  const api = createApiClient({ app: 'storefront' }).buyer;
  const [departmentCode, setDepartmentCode] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const fe = (name: string) => error?.fieldErrors[name]?.[0];

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    if (!departmentCode) {
      setError(
        new ApiError(400, 'VALIDATION_FAILED', 'Elige el departamento de entrega.', {
          fields: { ubigeo: ['Elige un departamento'] },
        }),
      );
      return;
    }
    setPending(true);
    setError(null);
    try {
      const street = String(d.get('addressLine') ?? '').trim();
      const district = String(d.get('district') ?? '').trim();
      const province = String(d.get('province') ?? '').trim();
      const saved = await api.createAddress({
        recipientName: String(d.get('recipientName') ?? '').trim(),
        phone: String(d.get('phone') ?? '').trim(),
        // Código INEI a nivel de departamento: de él sale la tarifa de envío.
        ubigeo: `${departmentCode}0000`,
        addressLine: [street, district, province].filter(Boolean).join(', '),
        reference: String(d.get('reference') ?? '').trim() || null,
        isDefault: d.get('isDefault') === 'on' || defaultFirst,
      });
      onSaved(saved);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err
          : new ApiError(0, 'NETWORK', 'No pudimos guardar la dirección. Intenta de nuevo.'),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={submit}
      className="space-y-4 rounded-[12px] border border-cloud bg-snow p-5 sm:p-6"
    >
      <h3 className="text-lg font-semibold">Nueva dirección de entrega</h3>
      {error ? (
        <Alert tone="err" title="No se pudo guardar">
          {error.message}
        </Alert>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Nombre de quien recibe"
          name="recipientName"
          required
          maxLength={80}
          autoComplete="name"
          error={fe('recipientName')}
        />
        <TextField
          label="Teléfono"
          name="phone"
          required
          inputMode="tel"
          autoComplete="tel"
          placeholder="+51 987 654 321"
          error={fe('phone')}
        />
      </div>
      <TextField
        label="Dirección"
        name="addressLine"
        required
        maxLength={200}
        autoComplete="street-address"
        placeholder="Av., calle y número"
        error={fe('addressLine')}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField
          label="Departamento"
          name="department"
          required
          value={departmentCode}
          onChange={(e) => setDepartmentCode(e.target.value)}
          error={fe('ubigeo')}
        >
          <option value="">Elige…</option>
          {/* Por nombre: las claves con cero a la izquierda ('01') no conservan el orden numérico en un objeto. */}
          {Object.entries(PERU_DEPARTMENTS)
            .sort(([, a], [, b]) => a.localeCompare(b, 'es'))
            .map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
        </SelectField>
        <TextField
          label="Provincia"
          name="province"
          required
          maxLength={60}
          placeholder="Ej.: Lima"
        />
        <TextField
          label="Distrito"
          name="district"
          required
          maxLength={60}
          placeholder="Ej.: Miraflores"
        />
      </div>
      <p className="text-[13px] text-steel">
        El costo de envío depende del <strong>departamento de destino</strong> y del{' '}
        <strong>peso</strong> de tu pedido; cada tienda define sus tarifas. Si la tienda ofrece
        recojo, lo verás como opción sin costo.
      </p>
      <TextField
        label="Referencia (opcional)"
        name="reference"
        maxLength={200}
        error={fe('reference')}
      />
      {!defaultFirst ? (
        <CheckboxField label="Usar como dirección predeterminada" name="isDefault" />
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel ? (
          <Button variant="secondary" onClick={onCancel} disabled={pending}>
            Cancelar
          </Button>
        ) : null}
        <Button type="submit" loading={pending}>
          Guardar dirección
        </Button>
      </div>
    </form>
  );
}
