'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { ApiError } from '@marketplace/api-client';
import {
  DOCUMENT_LIMITS,
  SELLER_DOCUMENT_KINDS,
  type SellerDocumentDto,
  type SellerDocumentKind,
  type SellerDocumentsDto,
} from '@marketplace/contracts';
import { Alert, Button, ConfirmDialog, DataTable, EmptyState, StatusBadge } from '@marketplace/ui';

const STATUS = {
  PENDING: { tone: 'warn', label: 'En revisión' },
  ACCEPTED: { tone: 'ok', label: 'Aceptado' },
  REJECTED: { tone: 'err', label: 'Rechazado' },
} as const;
const CHECK = {
  MISSING: { tone: 'info', label: 'Falta' },
  PENDING: { tone: 'warn', label: 'En revisión' },
  ACCEPTED: { tone: 'ok', label: 'Aceptado' },
  REJECTED: { tone: 'err', label: 'Rechazado' },
} as const;
const fmt = (iso: string) => new Date(iso).toLocaleDateString('es-PE', { dateStyle: 'medium' });
const size = (n: number) =>
  n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

/** Subida de documentos de evidencia. Los archivos solo los ve tu comercio y la plataforma, nunca públicamente. */
export function DocumentsManager({ data }: { data: SellerDocumentsDto }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<SellerDocumentKind>('RUC_FICHA');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [removing, setRemoving] = useState<SellerDocumentDto | null>(null);

  async function call(path: string, init: RequestInit, done: string) {
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1${path}`, {
        credentials: 'include',
        headers: { 'x-client-app': 'seller' },
        ...init,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new ApiError(
          res.status,
          'INTERNAL',
          body?.error?.message ?? 'No se pudo completar la acción.',
        );
      }
      setNotice(done);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Ocurrió un error inesperado.');
    } finally {
      setPending(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  function upload(file: File | undefined) {
    if (!file) return;
    if (file.size > DOCUMENT_LIMITS.maxBytes) {
      setError('El archivo supera los 5 MB.');
      return;
    }
    const form = new FormData();
    form.set('kind', kind);
    form.set('file', file);
    void call('/seller/documents', { method: 'POST', body: form }, 'Documento enviado a revisión.');
  }

  return (
    <div className="space-y-6">
      {error ? <Alert tone="err">{error}</Alert> : null}
      {notice ? <Alert tone="ok">{notice}</Alert> : null}

      <section
        aria-labelledby="checklist"
        className="rounded-panel border border-cloud bg-snow p-5"
      >
        <h2 id="checklist" className="text-lg font-semibold">
          Lo que pide la plataforma
        </h2>
        <ul className="mt-3 divide-y divide-cloud">
          {data.checklist.map((c) => (
            <li key={c.kind} className="flex items-center justify-between gap-3 py-2.5">
              <span>
                {SELLER_DOCUMENT_KINDS[c.kind]}
                {c.required ? <span className="ml-2 text-[12px] text-fog">obligatorio</span> : null}
              </span>
              <StatusBadge tone={CHECK[c.status].tone}>{CHECK[c.status].label}</StatusBadge>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="subir" className="rounded-panel border border-cloud bg-snow p-5">
        <h2 id="subir" className="text-lg font-semibold">
          Subir un documento
        </h2>
        <p className="mt-1 text-[14px] text-steel">
          PDF, JPEG o PNG, hasta 5 MB. Se valida el contenido real del archivo.
        </p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="text-sm font-medium">
            Tipo
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as SellerDocumentKind)}
              className="mt-1 block rounded-input border border-mist bg-snow px-3 py-2.5"
            >
              {Object.entries(SELLER_DOCUMENT_KINDS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            className="sr-only"
            id="doc-file"
            onChange={(e) => upload(e.target.files?.[0])}
          />
          <Button loading={pending} onClick={() => fileRef.current?.click()}>
            Elegir archivo
          </Button>
        </div>
      </section>

      <section aria-labelledby="mis-docs">
        <h2 id="mis-docs" className="mb-3 text-lg font-semibold">
          Mis documentos
        </h2>
        <DataTable<SellerDocumentDto>
          caption="Documentos del comercio"
          rows={data.documents}
          rowKey={(d) => d.id}
          empty={
            <EmptyState
              title="Aún no subiste documentos"
              description="Sube los que pide la plataforma para agilizar tu revisión."
            />
          }
          columns={[
            { key: 'k', header: 'Tipo', cell: (d) => SELLER_DOCUMENT_KINDS[d.kind] },
            {
              key: 'f',
              header: 'Archivo',
              cell: (d) => (
                <span className="block max-w-[220px] truncate">
                  {d.filename} <span className="text-fog">· {size(d.sizeBytes)}</span>
                </span>
              ),
            },
            { key: 'd', header: 'Subido', cell: (d) => fmt(d.createdAt) },
            {
              key: 's',
              header: 'Estado',
              cell: (d) => (
                <span className="block">
                  <StatusBadge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</StatusBadge>
                  {d.reviewNote ? (
                    <span className="mt-1 block max-w-[240px] text-[12px] text-steel">
                      {d.reviewNote}
                    </span>
                  ) : null}
                </span>
              ),
            },
            {
              key: 'a',
              header: '',
              cell: (d) => (
                <span className="flex gap-3 text-[14px]">
                  <a
                    className="underline underline-offset-2"
                    href={`/api/v1/seller/documents/${d.id}/file`}
                  >
                    Descargar
                  </a>
                  {d.status !== 'ACCEPTED' ? (
                    <button
                      type="button"
                      className="text-err-fg underline underline-offset-2"
                      disabled={pending}
                      onClick={() => setRemoving(d)}
                    >
                      Retirar
                    </button>
                  ) : null}
                </span>
              ),
            },
          ]}
        />
      </section>

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (removing)
            void call(
              `/seller/documents/${removing.id}`,
              { method: 'DELETE' },
              'Documento retirado.',
            ).then(() => setRemoving(null));
        }}
        title="¿Retirar este documento?"
        description="Se quitará de tu expediente. Tendrás que subirlo de nuevo si lo necesitas."
        confirmLabel="Sí, retirar"
        pending={pending}
      />
    </div>
  );
}
