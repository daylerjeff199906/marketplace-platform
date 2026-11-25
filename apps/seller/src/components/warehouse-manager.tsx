'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { createApiClient } from '@marketplace/api-client';
import type { WarehouseDto } from '@marketplace/contracts';
import {
  Alert,
  Button,
  DataTable,
  Dialog,
  EmptyState,
  StatusBadge,
  TextField,
} from '@marketplace/ui';
import type { ApiError } from '@marketplace/api-client';
import { fieldError, toApiError } from '../lib/client';

export function WarehouseManager({
  warehouses,
  canManage,
}: {
  warehouses: WarehouseDto[];
  canManage: boolean;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'seller' });
  const [editing, setEditing] = useState<WarehouseDto | 'new' | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const current = editing && editing !== 'new' ? editing : null;

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const body = {
      name: String(d.get('name') ?? '').trim(),
      ubigeo: String(d.get('ubigeo') ?? '').trim(),
      addressLine: String(d.get('addressLine') ?? '').trim(),
    };
    setPending(true);
    setError(null);
    try {
      if (current) await api.seller.updateWarehouse(current.id, body);
      else await api.seller.createWarehouse(body);
      setEditing(null);
      setNotice(current ? 'Almacén actualizado.' : 'Almacén creado.');
      router.refresh();
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setPending(false);
    }
  }

  async function toggle(w: WarehouseDto) {
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      await api.seller.updateWarehouse(w.id, { isActive: !w.isActive });
      setNotice(w.isActive ? 'Almacén desactivado.' : 'Almacén activado.');
      router.refresh();
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {canManage ? (
        <div className="mb-4 flex justify-end">
          <Button
            onClick={() => {
              setError(null);
              setEditing('new');
            }}
          >
            Nuevo almacén
          </Button>
        </div>
      ) : null}
      <div aria-live="polite" className="space-y-3">
        {notice ? <Alert tone="ok">{notice}</Alert> : null}
        {error && editing === null ? (
          <Alert tone="err" title="No se pudo completar la acción">
            {error.message}
          </Alert>
        ) : null}
      </div>
      <div className={notice || (error && editing === null) ? 'mt-3' : undefined}>
        <DataTable<WarehouseDto>
          caption="Almacenes"
          rows={warehouses}
          rowKey={(w) => w.id}
          empty={
            <EmptyState
              title="Aún no tienes almacenes"
              description="Crea al menos uno para poder cargar stock de tus ofertas."
              action={
                canManage ? (
                  <Button onClick={() => setEditing('new')}>Nuevo almacén</Button>
                ) : undefined
              }
            />
          }
          columns={[
            {
              key: 'name',
              header: 'Almacén',
              cell: (w) => (
                <span>
                  <span className="block font-medium">{w.name}</span>
                  <span className="block text-[13px] text-fog">
                    {w.addressLine} · ubigeo {w.ubigeo}
                  </span>
                </span>
              ),
            },
            {
              key: 'units',
              header: 'Unidades',
              className: 'tabular-nums',
              cell: (w) => w.unitsOnHand,
            },
            {
              key: 'status',
              header: 'Estado',
              cell: (w) =>
                w.isActive ? (
                  <StatusBadge tone="ok">Activo</StatusBadge>
                ) : (
                  <StatusBadge tone="info">Inactivo</StatusBadge>
                ),
            },
            {
              key: 'actions',
              header: 'Acciones',
              cell: (w) =>
                canManage ? (
                  <span className="flex gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setError(null);
                        setEditing(w);
                      }}
                    >
                      Editar
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      onClick={() => void toggle(w)}
                    >
                      {w.isActive ? 'Desactivar' : 'Activar'}
                    </Button>
                  </span>
                ) : (
                  <span className="text-[13px] text-fog">Solo lectura</span>
                ),
            },
          ]}
        />
      </div>

      <Dialog
        open={editing !== null}
        onClose={() => !pending && setEditing(null)}
        title={current ? 'Editar almacén' : 'Nuevo almacén'}
        description="El ubigeo (6 dígitos INEI) identifica distrito, provincia y departamento."
      >
        <form noValidate onSubmit={save} className="space-y-4" key={current?.id ?? 'new'}>
          {error ? (
            <Alert tone="err" title="No se pudo guardar">
              {error.message}
            </Alert>
          ) : null}
          <TextField
            label="Nombre"
            name="name"
            required
            maxLength={60}
            defaultValue={current?.name ?? ''}
            error={fieldError(error, 'name')}
          />
          <TextField
            label="Dirección"
            name="addressLine"
            required
            maxLength={200}
            defaultValue={current?.addressLine ?? ''}
            error={fieldError(error, 'addressLine')}
          />
          <TextField
            label="Ubigeo"
            name="ubigeo"
            required
            inputMode="numeric"
            maxLength={6}
            defaultValue={current?.ubigeo ?? '150101'}
            error={fieldError(error, 'ubigeo')}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" loading={pending}>
              Guardar
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
