'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import {
  IDENTITY_DOC_TYPE_LABELS,
  VERIFICATION_LEVEL_LABELS,
  type IdentityDocType,
  type SellerMerchantDto,
  type VerificationLevel,
} from '@marketplace/contracts';
import {
  Alert,
  Button,
  ConfirmDialog,
  IdentityStatusBadge,
  SelectField,
  TextField,
  VerificationBadge,
} from '@marketplace/ui';

const CATALOG_TEXT: Record<VerificationLevel, string> = {
  UNVERIFIED: 'Tu tienda y tus productos ya se muestran y puedes recibir pedidos por WhatsApp.',
  IDENTITY_VERIFIED: 'Verificamos tu identidad: tu tienda muestra la insignia y da más confianza.',
  BUSINESS_VERIFIED: 'Verificamos tu RUC: tu tienda muestra «negocio verificado».',
};

const LEVELS: { level: VerificationLevel; text: string }[] = [
  {
    level: 'UNVERIFIED',
    text: 'Tu tienda y catálogo se muestran, pero los compradores aún no pueden comprarte.',
  },
  {
    level: 'IDENTITY_VERIFIED',
    text: 'Verificamos tu identidad: ya puedes recibir pedidos y tu tienda muestra la insignia.',
  },
  {
    level: 'BUSINESS_VERIFIED',
    text: 'Verificamos tu RUC: además de vender, podrás emitir comprobantes (próximamente).',
  },
];

/** Verificación de identidad: documento OPCIONAL, «por verificar» hasta que la plataforma lo confirme. */
export function VerificationPanel({
  merchant,
  canEdit,
  catalogMode = false,
}: {
  merchant: SellerMerchantDto;
  canEdit: boolean;
  /** Modo vitrina: verificar da confianza (insignia), pero no condiciona publicar ni recibir pedidos por WhatsApp. */
  catalogMode?: boolean;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'seller' });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const doc = merchant.identityDoc;
  const locked = doc?.status === 'VERIFIED';

  async function run(action: () => Promise<void>, done: string) {
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(done);
      router.refresh();
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e
          : new ApiError(0, 'NETWORK', 'Ocurrió un error inesperado. Intenta de nuevo.'),
      );
    } finally {
      setPending(false);
    }
  }

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    void run(async () => {
      await api.seller.putIdentity({
        type: String(d.get('docType')) as IdentityDocType,
        number: String(d.get('docNumber')).trim(),
      });
    }, 'Documento enviado. Quedó por verificar: te avisaremos por correo.');
  }

  return (
    <div className="space-y-6">
      {error && !error.fieldErrors.number ? (
        <Alert tone="err" title="No pudimos guardar">
          {error.message}
        </Alert>
      ) : null}
      {notice ? <Alert tone="ok">{notice}</Alert> : null}

      <section className="rounded-panel border border-cloud bg-snow p-5" aria-labelledby="nivel">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="nivel" className="text-lg font-semibold">
            Tu nivel de verificación
          </h2>
          <VerificationBadge level={merchant.verificationLevel} />
        </div>
        <ol className="mt-4 space-y-3">
          {LEVELS.map((base, i) => {
            const l = catalogMode ? { ...base, text: CATALOG_TEXT[base.level] } : base;
            const currentIndex = LEVELS.findIndex((x) => x.level === merchant.verificationLevel);
            const reached = i <= currentIndex;
            const current = i === currentIndex;
            return (
              <li
                key={l.level}
                aria-current={current ? 'step' : undefined}
                className={`flex gap-3 text-[15px] ${reached ? 'text-obsidian' : 'text-steel'}`}
              >
                <span
                  className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-pill border ${reached ? 'border-ok-fg bg-ok-fg text-snow' : 'border-mist text-transparent'}`}
                >
                  {reached ? (
                    <svg
                      viewBox="0 0 16 16"
                      className="size-3.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m3.5 8.5 3 3 6-7" />
                    </svg>
                  ) : null}
                  <span className="sr-only">{reached ? 'Alcanzado' : 'Pendiente'}</span>
                </span>
                <span>
                  <strong className="font-medium">{VERIFICATION_LEVEL_LABELS[l.level]}.</strong>{' '}
                  {l.text}
                  {current ? (
                    <span className="ml-1 text-[13px] text-fog">(tu nivel actual)</span>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ol>
        {merchant.status !== 'APPROVED' ? (
          <p className="mt-4 text-[13px] text-fog">
            Para vender también necesitas que tu tienda esté aprobada.
          </p>
        ) : null}
      </section>

      <section
        className="rounded-panel border border-cloud bg-snow p-5"
        aria-labelledby="documento"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="documento" className="text-lg font-semibold">
            Documento de identidad
          </h2>
          {doc ? <IdentityStatusBadge status={doc.status} /> : null}
        </div>
        <p className="mt-1 text-[14px] text-steel">
          Es opcional para empezar, pero necesario para recibir pedidos. Solo validamos el formato;
          un administrador revisa tu información antes de verificarla.
        </p>

        {doc?.status === 'REJECTED' ? (
          <Alert tone="err" title="No pudimos verificar tu documento" className="mt-4">
            {doc.reviewNote ?? 'Revisa los datos y vuelve a enviarlos.'}
          </Alert>
        ) : null}
        {doc?.status === 'PENDING' ? (
          <Alert tone="warn" title="Por verificar" className="mt-4">
            Recibimos tu {IDENTITY_DOC_TYPE_LABELS[doc.type]}. Un administrador lo revisará y te
            avisaremos por correo.
          </Alert>
        ) : null}
        {doc?.status === 'VERIFIED' ? (
          <Alert tone="ok" title="Identidad verificada" className="mt-4">
            Para cambiar un documento verificado contacta a soporte: cambiarlo reinicia la
            verificación.
          </Alert>
        ) : null}

        <form onSubmit={save} noValidate className="mt-4 space-y-4" aria-label="Documento">
          <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
            <SelectField
              label="Tipo de documento"
              name="docType"
              defaultValue={doc?.type ?? 'DNI'}
              disabled={!canEdit || locked}
            >
              {(Object.keys(IDENTITY_DOC_TYPE_LABELS) as IdentityDocType[]).map((t) => (
                <option key={t} value={t}>
                  {IDENTITY_DOC_TYPE_LABELS[t]}
                </option>
              ))}
            </SelectField>
            <TextField
              label="Número"
              name="docNumber"
              maxLength={20}
              defaultValue={doc?.number ?? ''}
              disabled={!canEdit || locked}
              hint="DNI: 8 dígitos · CE: 9 a 12 caracteres · RUC: 11 dígitos."
              error={error?.fieldErrors.number?.[0]}
            />
          </div>
          {canEdit && !locked ? (
            <div className="flex flex-wrap gap-3">
              <Button type="submit" loading={pending}>
                {doc ? 'Actualizar y enviar a verificar' : 'Enviar a verificar'}
              </Button>
              {doc ? (
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() => setConfirmRemove(true)}
                >
                  Retirar documento
                </Button>
              ) : null}
            </div>
          ) : null}
          {!canEdit ? (
            <p className="text-[13px] text-fog">
              Solo el propietario y los gerentes pueden informar el documento.
            </p>
          ) : null}
        </form>
        <ConfirmDialog
          open={confirmRemove}
          onClose={() => setConfirmRemove(false)}
          onConfirm={() =>
            void run(async () => {
              await api.seller.removeIdentity();
            }, 'Documento retirado.').then(() => setConfirmRemove(false))
          }
          title="¿Retirar tu documento?"
          description="Tu identidad dejará de estar en verificación hasta que informes uno nuevo."
          confirmLabel="Sí, retirar"
          pending={pending}
        />
        <p className="mt-4 text-[14px]">
          {merchant.status === 'APPROVED' || merchant.status === 'SUSPENDED' ? (
            <Link href="/settings/documents" className="underline underline-offset-2">
              Subir foto o PDF de respaldo
            </Link>
          ) : (
            <span className="text-steel">
              Podrás subir una foto o PDF de respaldo cuando tu tienda sea aprobada.
            </span>
          )}
        </p>
      </section>
    </div>
  );
}
