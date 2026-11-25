'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import {
  IDENTITY_DOC_TYPE_LABELS,
  SELLER_KIND_LABELS,
  type AdminMerchantDetailDto,
} from '@marketplace/contracts';
import {
  Alert,
  Button,
  Dialog,
  IdentityStatusBadge,
  TextareaField,
  VerificationBadge,
} from '@marketplace/ui';

const msg = (e: unknown) => (e instanceof ApiError ? e.message : 'Ocurrió un error inesperado.');

/**
 * Verificación MANUAL del documento de identidad que el vendedor informó (opcional). Verificar habilita las ventas del
 * comercio; rechazar exige un motivo que el propietario recibe por correo. Todo queda auditado, sin el número.
 */
export function IdentityReview({
  merchant,
  canReview,
}: {
  merchant: AdminMerchantDetailDto;
  canReview: boolean;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'admin' }).admin;
  const [pending, setPending] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const doc = merchant.identityDoc;

  async function decide(decision: 'VERIFIED' | 'REJECTED', reason?: string) {
    setPending(true);
    setError(null);
    try {
      await api.reviewIdentity(merchant.id, decision, reason);
      setRejecting(false);
      router.refresh();
    } catch (e) {
      setError(msg(e));
    } finally {
      setPending(false);
    }
  }

  function reject(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void decide('REJECTED', String(new FormData(e.currentTarget).get('reason') ?? '').trim());
  }

  return (
    <div className="space-y-4">
      {error && !rejecting ? <Alert tone="err">{error}</Alert> : null}
      <div className="rounded-panel border border-cloud bg-snow p-5">
        <dl className="grid gap-4 sm:grid-cols-2">
          <Item label="Tipo de vendedor" value={SELLER_KIND_LABELS[merchant.sellerKind]} />
          <Item
            label="Nivel de verificación"
            value={<VerificationBadge level={merchant.verificationLevel} />}
          />
          <Item
            label="Documento informado"
            value={
              doc
                ? `${IDENTITY_DOC_TYPE_LABELS[doc.type]} ${doc.number ?? doc.numberMasked}${doc.number ? '' : ' (enmascarado: requiere permiso)'}`
                : 'No informó documento'
            }
          />
          <Item
            label="Estado del documento"
            value={<IdentityStatusBadge status={merchant.identityDocStatus} />}
          />
          {doc?.reviewNote ? <Item label="Último motivo" value={doc.reviewNote} /> : null}
        </dl>
        <p className="mt-4 text-[13px] text-fog">
          Solo se valida el formato del documento: la plataforma no consulta RENIEC ni SUNAT.
          Verifica contra la evidencia subida en la pestaña Documentos.
        </p>
      </div>

      {doc && doc.otherMerchantsWithSameDoc > 0 ? (
        <Alert tone="warn" title="Posible duplicado">
          Otros {doc.otherMerchantsWithSameDoc} comercio(s) informaron el mismo documento. Revisa
          antes de verificar.
        </Alert>
      ) : null}

      {doc && canReview && merchant.type !== 'PLATFORM' ? (
        <div className="flex flex-wrap gap-2">
          {doc.status !== 'VERIFIED' ? (
            <Button loading={pending} onClick={() => void decide('VERIFIED')}>
              Verificar identidad
            </Button>
          ) : null}
          {doc.status !== 'REJECTED' ? (
            <Button
              variant="danger"
              disabled={pending}
              onClick={() => {
                setError(null);
                setRejecting(true);
              }}
            >
              {doc.status === 'VERIFIED' ? 'Revocar verificación' : 'Rechazar'}
            </Button>
          ) : null}
        </div>
      ) : null}
      {!doc ? (
        <Alert tone="info">
          Mientras no informe un documento, el comercio puede mostrar su catálogo pero no recibir
          pedidos.
        </Alert>
      ) : null}

      <Dialog
        open={rejecting}
        onClose={() => !pending && setRejecting(false)}
        title="Rechazar identidad"
        description="El propietario verá tu motivo y recibirá un correo para corregir y reenviar."
      >
        <form noValidate onSubmit={reject} className="space-y-4">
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
    </div>
  );
}

function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[13px] text-fog">{label}</dt>
      <dd className="mt-0.5">{value}</dd>
    </div>
  );
}
