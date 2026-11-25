'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient, type TeamMemberDto } from '@marketplace/api-client';
import {
  MERCHANT_CHANGE_KIND_LABELS,
  MERCHANT_CHANGE_STATUS_LABELS,
  type MerchantChangeDto,
  type SellerDocumentDto,
} from '@marketplace/contracts';
import {
  Alert,
  Button,
  PasswordField,
  SelectField,
  StatusBadge,
  TextField,
  TextareaField,
} from '@marketplace/ui';
import { fieldError, toApiError } from '../lib/client';

const TONE = { PENDING: 'warn', APPROVED: 'ok', REJECTED: 'err', CANCELED: 'info' } as const;
const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

/**
 * Cambio de RUC o de titular de un comercio aprobado. Nada se aplica al pedirlo: la plataforma lo revisa. Solo el
 * titular puede pedirlo y debe confirmar su contraseña (las cuentas de Google no tienen una).
 */
export function MerchantChanges({
  changes,
  members,
  documents,
  isOwner,
  needsPassword,
  merchantApproved,
}: {
  changes: MerchantChangeDto[];
  members: TeamMemberDto[];
  documents: SellerDocumentDto[];
  isOwner: boolean;
  needsPassword: boolean;
  merchantApproved: boolean;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'seller' }).seller;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState<'tax' | 'owner' | null>(null);
  const hasPending = (kind: string) =>
    changes.some((c) => c.kind === kind && c.status === 'PENDING');
  const candidates = members.filter((m) => m.status === 'ACTIVE' && m.role !== 'OWNER');
  const docs = documents.filter((d) => d.status !== 'REJECTED');

  async function run(action: () => Promise<unknown>, done: string) {
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(done);
      setForm(null);
      router.refresh();
    } catch (e) {
      setError(toApiError(e));
    } finally {
      setPending(false);
    }
  }

  const picked = (d: FormData) => d.getAll('documentIds').map(String);
  const pass = (d: FormData) => String(d.get('password') ?? '') || undefined;

  function submitTax(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    void run(
      () =>
        api.requestTaxChange({
          ruc: String(d.get('ruc')).trim(),
          legalName: String(d.get('legalName')).trim(),
          fiscalAddress: String(d.get('fiscalAddress')).trim(),
          ubigeo: String(d.get('ubigeo')).trim(),
          reason: String(d.get('reason')).trim(),
          documentIds: picked(d),
          ...(pass(d) ? { password: pass(d)! } : {}),
        }),
      'Solicitud enviada. La plataforma la revisará y te avisaremos por correo.',
    );
  }

  function submitOwner(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    void run(
      () =>
        api.requestOwnershipChange({
          newOwnerUserId: String(d.get('newOwnerUserId')),
          reason: String(d.get('reason')).trim(),
          documentIds: picked(d),
          ...(pass(d) ? { password: pass(d)! } : {}),
        }),
      'Solicitud enviada. La plataforma la revisará y te avisaremos por correo.',
    );
  }

  const evidence = docs.length ? (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">Documentos de respaldo (opcional)</legend>
      {docs.map((d) => (
        <label key={d.id} className="flex items-center gap-2 text-[14px]">
          <input
            type="checkbox"
            name="documentIds"
            value={d.id}
            className="size-4 accent-obsidian"
          />
          {d.filename}
        </label>
      ))}
      <p className="text-[12px] text-fog">
        Sube antes el documento en Configuración › Documentos (p. ej. la ficha RUC nueva o el
        poder).
      </p>
    </fieldset>
  ) : (
    <p className="text-[13px] text-fog">
      Para respaldar tu pedido sube antes un documento en Configuración › Documentos (p. ej. la
      ficha RUC nueva o el poder del nuevo titular).
    </p>
  );

  return (
    <div className="space-y-6">
      {!merchantApproved ? (
        <Alert tone="info" title="Disponible cuando tu comercio esté aprobado">
          Mientras tu solicitud de alta está en curso puedes corregir tus datos directamente en el
          asistente.
        </Alert>
      ) : !isOwner ? (
        <Alert tone="warn" title="Solo el titular puede pedir estos cambios">
          Puedes ver el estado de las solicitudes, pero solo el propietario del comercio puede
          crearlas o cancelarlas.
        </Alert>
      ) : null}
      {notice ? <Alert tone="ok">{notice}</Alert> : null}
      {error && form === null ? <Alert tone="err">{error.message}</Alert> : null}

      {merchantApproved && isOwner ? (
        <div className="grid gap-4 md:grid-cols-2">
          <section className="rounded-panel border border-cloud bg-snow p-5">
            <h2 className="text-lg font-semibold">Cambiar RUC o datos tributarios</h2>
            <p className="mt-1 text-[14px] text-steel">
              El RUC anterior se conserva en el historial (sus comprobantes no cambian). El nuevo
              queda <strong>por verificar</strong> y, hasta verificarlo, no se emiten comprobantes
              electrónicos ni se reciben pedidos si tu habilitación dependía del RUC.
            </p>
            <div className="mt-3">
              {hasPending('TAX_PROFILE') ? (
                <p className="text-[13px] text-fog">
                  Ya tienes una solicitud de este tipo en revisión.
                </p>
              ) : (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setError(null);
                    setForm('tax');
                  }}
                >
                  Pedir cambio de RUC
                </Button>
              )}
            </div>
          </section>
          <section className="rounded-panel border border-cloud bg-snow p-5">
            <h2 className="text-lg font-semibold">Cambiar de titular</h2>
            <p className="mt-1 text-[14px] text-steel">
              Traspasa la titularidad a otro miembro de tu equipo. Tú pasas a gerente.{' '}
              <strong>
                Se revoca la cuenta de cobro conectada y se reinicia la verificación de identidad
              </strong>
              : el nuevo titular debe conectar la suya y verificarse antes de vender.
            </p>
            <div className="mt-3">
              {hasPending('OWNERSHIP') ? (
                <p className="text-[13px] text-fog">
                  Ya tienes una solicitud de este tipo en revisión.
                </p>
              ) : candidates.length === 0 ? (
                <p className="text-[13px] text-fog">
                  Primero invita a alguien a tu equipo (Configuración › Equipo): el nuevo titular
                  debe ser un miembro activo.
                </p>
              ) : (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setError(null);
                    setForm('owner');
                  }}
                >
                  Pedir cambio de titular
                </Button>
              )}
            </div>
          </section>
        </div>
      ) : null}

      {form === 'tax' ? (
        <form
          noValidate
          onSubmit={submitTax}
          aria-label="Cambio de RUC"
          className="space-y-3 rounded-panel border border-cloud bg-snow p-5"
        >
          <h2 className="text-lg font-semibold">Nuevo RUC y datos tributarios</h2>
          {error ? <Alert tone="err">{error.message}</Alert> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label="RUC"
              name="ruc"
              inputMode="numeric"
              maxLength={11}
              required
              error={fieldError(error, 'ruc')}
            />
            <TextField
              label="Razón social"
              name="legalName"
              required
              error={fieldError(error, 'legalName')}
            />
            <TextField
              label="Domicilio fiscal"
              name="fiscalAddress"
              required
              error={fieldError(error, 'fiscalAddress')}
            />
            <TextField
              label="Ubigeo fiscal (6 dígitos)"
              name="ubigeo"
              inputMode="numeric"
              maxLength={6}
              required
              error={fieldError(error, 'ubigeo')}
            />
          </div>
          <TextareaField
            label="Motivo del cambio"
            name="reason"
            required
            minLength={10}
            maxLength={500}
            error={fieldError(error, 'reason')}
          />
          {evidence}
          {needsPassword ? (
            <PasswordField
              label="Tu contraseña (para confirmar)"
              name="password"
              autoComplete="current-password"
              required
            />
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setForm(null)} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" loading={pending}>
              Enviar a revisión
            </Button>
          </div>
        </form>
      ) : null}

      {form === 'owner' ? (
        <form
          noValidate
          onSubmit={submitOwner}
          aria-label="Cambio de titular"
          className="space-y-3 rounded-panel border border-cloud bg-snow p-5"
        >
          <h2 className="text-lg font-semibold">Nuevo titular</h2>
          {error ? <Alert tone="err">{error.message}</Alert> : null}
          <SelectField
            label="Miembro que será el titular"
            name="newOwnerUserId"
            required
            error={fieldError(error, 'newOwnerUserId')}
          >
            {candidates.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name} ({m.email})
              </option>
            ))}
          </SelectField>
          <TextareaField
            label="Motivo del cambio"
            name="reason"
            required
            minLength={10}
            maxLength={500}
            error={fieldError(error, 'reason')}
          />
          {evidence}
          {needsPassword ? (
            <PasswordField
              label="Tu contraseña (para confirmar)"
              name="password"
              autoComplete="current-password"
              required
            />
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setForm(null)} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" loading={pending}>
              Enviar a revisión
            </Button>
          </div>
        </form>
      ) : null}

      <section aria-labelledby="solicitudes">
        <h2 id="solicitudes" className="mb-3 text-lg font-semibold">
          Mis solicitudes
        </h2>
        {changes.length === 0 ? (
          <p className="rounded-panel border border-dashed border-mist bg-snow px-4 py-6 text-center text-steel">
            Aún no has pedido ningún cambio.
          </p>
        ) : (
          <ul className="space-y-3">
            {changes.map((c) => (
              <li key={c.id} className="rounded-panel border border-cloud bg-snow p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">{MERCHANT_CHANGE_KIND_LABELS[c.kind]}</p>
                    <p className="text-[13px] text-fog">
                      {fmt(c.createdAt)} · pedido por {c.requestedByName}
                    </p>
                  </div>
                  <StatusBadge tone={TONE[c.status]}>
                    {MERCHANT_CHANGE_STATUS_LABELS[c.status]}
                  </StatusBadge>
                </div>
                {c.tax ? (
                  <p className="mt-2 text-[14px]">
                    Nuevo RUC <strong>{c.tax.ruc ?? c.tax.rucMasked}</strong> · {c.tax.legalName}
                  </p>
                ) : null}
                {c.newOwner ? (
                  <p className="mt-2 text-[14px]">
                    Nuevo titular: <strong>{c.newOwner.name}</strong> ({c.newOwner.email})
                  </p>
                ) : null}
                <p className="mt-1 text-[14px] text-steel">Motivo: {c.reason}</p>
                {c.decisionNote ? (
                  <p className="mt-1 text-[14px] text-steel">
                    Respuesta de la plataforma: {c.decisionNote}
                  </p>
                ) : null}
                {c.status === 'PENDING' && isOwner ? (
                  <div className="mt-3">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={pending}
                      onClick={() =>
                        void run(() => api.cancelMerchantChange(c.id), 'Solicitud cancelada.')
                      }
                    >
                      Cancelar solicitud
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
