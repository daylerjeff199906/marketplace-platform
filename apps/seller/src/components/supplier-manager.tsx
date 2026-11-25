'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { createApiClient, type ApiError } from '@marketplace/api-client';
import { formatMinor, type SupplierDto } from '@marketplace/contracts';
import {
  Alert,
  Button,
  DataTable,
  Dialog,
  EmptyState,
  StatusBadge,
  TextField,
  TextareaField,
  buttonClasses,
} from '@marketplace/ui';
import { fieldError, toApiError } from '../lib/client';

const date = (iso: string | null) =>
  iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('es-PE', { dateStyle: 'medium' }) : '—';

export function SupplierManager({
  rows,
  canWrite,
  canBuy,
  hasFilters,
}: {
  rows: SupplierDto[];
  canWrite: boolean;
  canBuy: boolean;
  hasFilters: boolean;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'seller' });
  const [editing, setEditing] = useState<SupplierDto | 'new' | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const current = editing && editing !== 'new' ? editing : null;

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const text = (k: string) => String(d.get(k) ?? '').trim();
    const body = {
      name: text('name'),
      taxId: text('taxId'),
      contactName: text('contactName'),
      phone: text('phone'),
      email: text('email'),
      address: text('address'),
      notes: text('notes'),
    };
    setPending(true);
    setError(null);
    try {
      if (current) await api.seller.updateSupplier(current.id, body);
      else await api.seller.createSupplier(body);
      setEditing(null);
      setNotice(current ? 'Proveedor actualizado.' : 'Proveedor registrado.');
      router.refresh();
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setPending(false);
    }
  }

  async function toggleArchive(s: SupplierDto) {
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      await api.seller.updateSupplier(s.id, { archived: !s.archived });
      setNotice(s.archived ? 'Proveedor restaurado.' : 'Proveedor archivado.');
      router.refresh();
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setPending(false);
    }
  }

  const showTopError = error && editing === null;

  return (
    <>
      {canWrite ? (
        <div className="mb-4 flex justify-end">
          <Button
            onClick={() => {
              setError(null);
              setEditing('new');
            }}
          >
            Nuevo proveedor
          </Button>
        </div>
      ) : null}
      <div aria-live="polite" className="space-y-3">
        {notice ? <Alert tone="ok">{notice}</Alert> : null}
        {showTopError ? (
          <Alert tone="err" title="No se pudo completar la acción">
            {error.message}
          </Alert>
        ) : null}
      </div>
      <div className={notice || showTopError ? 'mt-3' : undefined}>
        <DataTable<SupplierDto>
          caption="Proveedores"
          rows={rows}
          rowKey={(s) => s.id}
          empty={
            <EmptyState
              title={hasFilters ? 'Ningún proveedor coincide' : 'Aún no tienes proveedores'}
              description={
                hasFilters
                  ? 'Prueba con otra búsqueda o limpia los filtros.'
                  : 'Registra a quienes te venden mercadería para anotar tus compras y saber cuánto les compras.'
              }
              action={
                canWrite && !hasFilters ? (
                  <Button onClick={() => setEditing('new')}>Nuevo proveedor</Button>
                ) : undefined
              }
            />
          }
          columns={[
            {
              key: 'name',
              header: 'Proveedor',
              cell: (s) => (
                <span>
                  <span className="block font-medium">{s.name}</span>
                  {s.taxId ? (
                    <span className="block text-[13px] text-fog">RUC/Doc. {s.taxId}</span>
                  ) : null}
                </span>
              ),
            },
            {
              key: 'contact',
              header: 'Contacto',
              cell: (s) => (
                <span>
                  {s.contactName ? <span className="block">{s.contactName}</span> : null}
                  {s.phone ? <span className="block tabular-nums">+{s.phone}</span> : null}
                  {s.email ? <span className="block text-[13px] text-fog">{s.email}</span> : null}
                </span>
              ),
            },
            {
              key: 'purchases',
              header: 'Compras',
              className: 'tabular-nums',
              cell: (s) => (
                <span>
                  <span className="block">{s.purchaseCount}</span>
                  {s.purchaseCount > 0 ? (
                    <span className="block text-[13px] text-fog">
                      {formatMinor(s.totalPurchasedMinor)}
                    </span>
                  ) : null}
                </span>
              ),
            },
            { key: 'last', header: 'Última compra', cell: (s) => date(s.lastPurchaseOn) },
            {
              key: 'state',
              header: 'Estado',
              cell: (s) =>
                s.archived ? (
                  <StatusBadge tone="warn">Archivado</StatusBadge>
                ) : (
                  <StatusBadge tone="ok">Activo</StatusBadge>
                ),
            },
            {
              key: 'actions',
              header: 'Acciones',
              cell: (s) => (
                <span className="flex flex-wrap gap-2">
                  {canBuy && !s.archived ? (
                    <Link
                      href={`/purchases/new?supplierId=${s.id}`}
                      className={buttonClasses('secondary', 'sm')}
                    >
                      Registrar compra
                    </Link>
                  ) : null}
                  {s.phone ? (
                    <a
                      href={`https://wa.me/${s.phone}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-9 items-center rounded-button border border-mist px-3 text-sm hover:bg-paper"
                    >
                      WhatsApp
                    </a>
                  ) : null}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setError(null);
                      setEditing(s);
                    }}
                  >
                    {canWrite ? 'Editar' : 'Ver'}
                  </Button>
                  {canWrite ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      onClick={() => void toggleArchive(s)}
                    >
                      {s.archived ? 'Restaurar' : 'Archivar'}
                    </Button>
                  ) : null}
                </span>
              ),
            },
          ]}
        />
      </div>

      <Dialog
        open={editing !== null}
        onClose={() => !pending && setEditing(null)}
        title={current ? (canWrite ? 'Editar proveedor' : 'Proveedor') : 'Nuevo proveedor'}
        description="Solo el nombre es obligatorio; el resto te ayuda a contactarlo y a ordenar tus compras."
      >
        <form noValidate onSubmit={save} className="space-y-4" key={current?.id ?? 'new'}>
          {error ? (
            <Alert tone="err" title="No se pudo guardar">
              {error.message}
            </Alert>
          ) : null}
          <TextField
            label="Nombre o razón social"
            name="name"
            required
            maxLength={120}
            defaultValue={current?.name ?? ''}
            readOnly={!canWrite}
            error={fieldError(error, 'name')}
          />
          <TextField
            label="RUC o documento"
            name="taxId"
            inputMode="numeric"
            maxLength={20}
            defaultValue={current?.taxId ?? ''}
            readOnly={!canWrite}
            error={fieldError(error, 'taxId')}
          />
          <TextField
            label="Persona de contacto"
            name="contactName"
            maxLength={120}
            defaultValue={current?.contactName ?? ''}
            readOnly={!canWrite}
            error={fieldError(error, 'contactName')}
          />
          <TextField
            label="Teléfono / WhatsApp"
            name="phone"
            inputMode="tel"
            maxLength={30}
            defaultValue={current?.phone ?? ''}
            readOnly={!canWrite}
            error={fieldError(error, 'phone')}
          />
          <TextField
            label="Correo"
            name="email"
            type="email"
            maxLength={254}
            defaultValue={current?.email ?? ''}
            readOnly={!canWrite}
            error={fieldError(error, 'email')}
          />
          <TextField
            label="Dirección"
            name="address"
            maxLength={200}
            defaultValue={current?.address ?? ''}
            readOnly={!canWrite}
            error={fieldError(error, 'address')}
          />
          <TextareaField
            label="Notas"
            name="notes"
            maxLength={1000}
            defaultValue={current?.notes ?? ''}
            readOnly={!canWrite}
            hint="Condiciones de pago, días de entrega, acuerdos."
            error={fieldError(error, 'notes')}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)} disabled={pending}>
              {canWrite ? 'Cancelar' : 'Cerrar'}
            </Button>
            {canWrite ? (
              <Button type="submit" loading={pending}>
                Guardar
              </Button>
            ) : null}
          </div>
        </form>
      </Dialog>
    </>
  );
}
