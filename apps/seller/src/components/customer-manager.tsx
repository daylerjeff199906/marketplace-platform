'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { createApiClient, type ApiError } from '@marketplace/api-client';
import {
  CUSTOMER_DOCUMENT_LABELS,
  CUSTOMER_DOCUMENT_TYPES,
  CUSTOMER_SOURCE_LABELS,
  type CustomerDetailDto,
  type CustomerDocumentType,
  type CustomerDto,
} from '@marketplace/contracts';
import {
  Alert,
  Badge,
  Button,
  DataTable,
  Dialog,
  EmptyState,
  SelectField,
  StatusBadge,
  TextField,
  TextareaField,
} from '@marketplace/ui';
import { fieldError, toApiError } from '../lib/client';

const date = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('es-PE', { dateStyle: 'medium' }) : '—';

export function CustomerManager({
  rows,
  canWrite,
  hasFilters,
}: {
  rows: CustomerDto[];
  canWrite: boolean;
  hasFilters: boolean;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'seller' });
  const [editing, setEditing] = useState<CustomerDto | 'new' | null>(null);
  const [loaded, setLoaded] = useState<CustomerDetailDto | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const current = editing && editing !== 'new' ? editing : null;

  // El historial de consultas se pide al abrir la ficha (no viaja en la lista).
  const currentId = current?.id;
  const hasInquiries = (current?.inquiryCount ?? 0) > 0;
  useEffect(() => {
    if (!currentId || !hasInquiries) return;
    let live = true;
    createApiClient({ app: 'seller' })
      .seller.customer(currentId)
      .then((d) => live && setLoaded(d))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [currentId, hasInquiries]);
  const detail = loaded && loaded.id === currentId ? loaded : null;

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const body = {
      name: String(d.get('name') ?? '').trim(),
      phone: String(d.get('phone') ?? '').trim(),
      email: String(d.get('email') ?? '').trim(),
      documentType: String(d.get('documentType') ?? '') as CustomerDocumentType | '',
      documentNumber: String(d.get('documentNumber') ?? '').trim(),
      notes: String(d.get('notes') ?? '').trim(),
    };
    setPending(true);
    setError(null);
    try {
      if (current) await api.seller.updateCustomer(current.id, body);
      else await api.seller.createCustomer(body);
      setEditing(null);
      setNotice(current ? 'Cliente actualizado.' : 'Cliente registrado.');
      router.refresh();
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setPending(false);
    }
  }

  async function toggleArchive(c: CustomerDto) {
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      await api.seller.updateCustomer(c.id, { archived: !c.archived });
      setNotice(c.archived ? 'Cliente restaurado.' : 'Cliente archivado.');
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
            Nuevo cliente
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
        <DataTable<CustomerDto>
          caption="Clientes"
          rows={rows}
          rowKey={(c) => c.id}
          empty={
            <EmptyState
              title={hasFilters ? 'Ningún cliente coincide' : 'Aún no tienes clientes'}
              description={
                hasFilters
                  ? 'Prueba con otra búsqueda o limpia los filtros.'
                  : 'Registra a tus clientes a mano. También aparecerán aquí quienes te escriban desde tu tienda pública.'
              }
              action={
                canWrite && !hasFilters ? (
                  <Button onClick={() => setEditing('new')}>Nuevo cliente</Button>
                ) : undefined
              }
            />
          }
          columns={[
            {
              key: 'name',
              header: 'Cliente',
              cell: (c) => (
                <span>
                  <span className="block font-medium">{c.name}</span>
                  {c.documentType && c.documentNumber ? (
                    <span className="block text-[13px] text-fog tabular-nums">
                      {CUSTOMER_DOCUMENT_LABELS[c.documentType]} {c.documentNumber}
                    </span>
                  ) : null}
                  {c.notes ? (
                    <span className="block max-w-[260px] truncate text-[13px] text-fog">
                      {c.notes}
                    </span>
                  ) : null}
                </span>
              ),
            },
            {
              key: 'contact',
              header: 'Contacto',
              cell: (c) => (
                <span>
                  {c.phone ? <span className="block tabular-nums">+{c.phone}</span> : null}
                  {c.email ? <span className="block text-[13px] text-fog">{c.email}</span> : null}
                </span>
              ),
            },
            {
              key: 'source',
              header: 'Origen',
              cell: (c) => (
                <span className="flex flex-wrap items-center gap-1">
                  {c.source === 'PUBLIC_INQUIRY' ? (
                    <StatusBadge tone="info">{CUSTOMER_SOURCE_LABELS[c.source]}</StatusBadge>
                  ) : (
                    <Badge>{CUSTOMER_SOURCE_LABELS[c.source]}</Badge>
                  )}
                  {c.archived ? <StatusBadge tone="warn">Archivado</StatusBadge> : null}
                </span>
              ),
            },
            {
              key: 'inquiries',
              header: 'Consultas',
              className: 'tabular-nums',
              cell: (c) => c.inquiryCount,
            },
            { key: 'last', header: 'Último contacto', cell: (c) => date(c.lastContactAt) },
            {
              key: 'actions',
              header: 'Acciones',
              cell: (c) => (
                <span className="flex flex-wrap gap-2">
                  {c.phone ? (
                    <a
                      href={`https://wa.me/${c.phone}`}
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
                      setEditing(c);
                    }}
                  >
                    {canWrite ? 'Editar' : 'Ver'}
                  </Button>
                  {canWrite ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      onClick={() => void toggleArchive(c)}
                    >
                      {c.archived ? 'Restaurar' : 'Archivar'}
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
        title={current ? (canWrite ? 'Editar cliente' : 'Cliente') : 'Nuevo cliente'}
        description="Indica al menos un teléfono (con código de país, ej. 51987654321) o un correo."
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
            maxLength={120}
            defaultValue={current?.name ?? ''}
            readOnly={!canWrite}
            error={fieldError(error, 'name')}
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
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              label="Tipo de documento"
              name="documentType"
              defaultValue={current?.documentType ?? ''}
              disabled={!canWrite}
              error={fieldError(error, 'documentType')}
            >
              <option value="">Sin documento</option>
              {CUSTOMER_DOCUMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {CUSTOMER_DOCUMENT_LABELS[t]}
                </option>
              ))}
            </SelectField>
            <TextField
              label="Número de documento"
              name="documentNumber"
              maxLength={20}
              defaultValue={current?.documentNumber ?? ''}
              readOnly={!canWrite}
              hint="Opcional."
              error={fieldError(error, 'documentNumber')}
            />
          </div>
          <TextareaField
            label="Notas"
            name="notes"
            maxLength={1000}
            defaultValue={current?.notes ?? ''}
            readOnly={!canWrite}
            hint="Solo las ve tu negocio: preferencias, direcciones de entrega, acuerdos."
            error={fieldError(error, 'notes')}
          />
          {detail && detail.inquiries.length > 0 ? (
            <section aria-label="Consultas desde la tienda">
              <h3 className="mb-1 text-sm font-medium">Consultas desde tu tienda</h3>
              <ul className="divide-y divide-cloud rounded-panel border border-cloud text-sm">
                {detail.inquiries.map((i) => (
                  <li key={i.id} className="flex justify-between gap-3 px-3 py-2">
                    <span>{i.productName ?? 'Tu tienda (sin producto)'}</span>
                    <span className="text-fog">{date(i.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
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
