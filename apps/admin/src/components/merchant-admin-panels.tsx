'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient, type TeamMemberDto } from '@marketplace/api-client';
import {
  MERCHANT_ROLE_LABELS,
  SELLER_DOCUMENT_KINDS,
  type MerchantRole,
  type SellerDocumentDto,
  type SellerDocumentsDto,
  type TeamInvitationDto,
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

const msg = (e: unknown) => (e instanceof ApiError ? e.message : 'Ocurrió un error inesperado.');
const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
const STATUS = {
  PENDING: { tone: 'warn', label: 'Por revisar' },
  ACCEPTED: { tone: 'ok', label: 'Aceptado' },
  REJECTED: { tone: 'err', label: 'Rechazado' },
} as const;
const CHECK = {
  MISSING: { tone: 'err', label: 'Falta' },
  PENDING: { tone: 'warn', label: 'Por revisar' },
  ACCEPTED: { tone: 'ok', label: 'Aceptado' },
  REJECTED: { tone: 'err', label: 'Rechazado' },
} as const;

/** Revisión de la evidencia del comercio. Aceptar o rechazar queda en auditoría y avisa al propietario por correo. */
export function DocumentReview({
  merchantId,
  data,
  canReview,
}: {
  merchantId: string;
  data: SellerDocumentsDto;
  canReview: boolean;
}) {
  void merchantId;
  const router = useRouter();
  const api = createApiClient({ app: 'admin' }).admin;
  const [rejecting, setRejecting] = useState<SellerDocumentDto | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept(id: string) {
    setPending(true);
    setError(null);
    try {
      await api.acceptDocument(id, null);
      router.refresh();
    } catch (e) {
      setError(msg(e));
    } finally {
      setPending(false);
    }
  }
  async function reject(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!rejecting) return;
    const note = String(new FormData(e.currentTarget).get('note') ?? '').trim();
    setPending(true);
    setError(null);
    try {
      await api.rejectDocument(rejecting.id, note);
      setRejecting(null);
      router.refresh();
    } catch (err) {
      setError(msg(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-4">
      {error && !rejecting ? <Alert tone="err">{error}</Alert> : null}
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {data.checklist.map((c) => (
          <li key={c.kind} className="rounded-panel border border-cloud bg-snow p-3">
            <p className="text-[13px] text-fog">{c.required ? 'Obligatorio' : 'Opcional'}</p>
            <p className="font-medium">{SELLER_DOCUMENT_KINDS[c.kind]}</p>
            <div className="mt-1">
              <StatusBadge tone={CHECK[c.status].tone}>{CHECK[c.status].label}</StatusBadge>
            </div>
          </li>
        ))}
      </ul>
      <DataTable<SellerDocumentDto>
        caption="Documentos del comercio"
        rows={data.documents}
        rowKey={(d) => d.id}
        empty={
          <EmptyState title="Sin documentos" description="El comercio aún no subió evidencia." />
        }
        columns={[
          { key: 'k', header: 'Tipo', cell: (d) => SELLER_DOCUMENT_KINDS[d.kind] },
          {
            key: 'f',
            header: 'Archivo',
            cell: (d) => <span className="block max-w-[220px] truncate">{d.filename}</span>,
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
            header: 'Acciones',
            cell: (d) => (
              <span className="flex flex-wrap items-center gap-2">
                <a
                  className="text-[14px] underline underline-offset-2"
                  href={`/api/v1/admin/documents/${d.id}/file`}
                >
                  Abrir
                </a>
                {canReview && d.status === 'PENDING' ? (
                  <>
                    <Button
                      variant="secondary"
                      disabled={pending}
                      onClick={() => void accept(d.id)}
                    >
                      Aceptar
                    </Button>
                    <Button
                      variant="danger"
                      onClick={() => {
                        setError(null);
                        setRejecting(d);
                      }}
                    >
                      Rechazar
                    </Button>
                  </>
                ) : null}
              </span>
            ),
          },
        ]}
      />
      <p className="text-[13px] text-fog">
        Los archivos se entregan solo con tu sesión y permiso; no existe un enlace público.
      </p>
      <Dialog
        open={rejecting !== null}
        onClose={() => !pending && setRejecting(null)}
        title="Rechazar documento"
        description="El propietario verá tu motivo y recibirá un correo para subir una versión corregida."
      >
        <form noValidate onSubmit={(e) => void reject(e)} className="space-y-4">
          {error ? <Alert tone="err">{error}</Alert> : null}
          <TextareaField
            label="Motivo (obligatorio)"
            name="note"
            required
            minLength={5}
            maxLength={500}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRejecting(null)} disabled={pending}>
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

/** Equipo del comercio desde el backoffice: soporte cuando el propietario no puede gestionarlo. Todo se audita. */
export function AdminTeamPanel({
  merchantId,
  members,
  invitations,
  canManage,
}: {
  merchantId: string;
  members: TeamMemberDto[];
  invitations: TeamInvitationDto[];
  canManage: boolean;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'admin' }).admin;
  const [inviting, setInviting] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setPending(true);
    setError(null);
    try {
      await fn();
      router.refresh();
      return true;
    } catch (e) {
      setError(msg(e));
      return false;
    } finally {
      setPending(false);
    }
  }
  async function invite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    if (
      await run(() =>
        api.inviteToMerchant(merchantId, {
          email: String(d.get('email') ?? '').trim(),
          role: String(d.get('role')) as 'MANAGER' | 'STAFF',
        }),
      )
    )
      setInviting(false);
  }

  return (
    <div className="space-y-4">
      {error && !inviting ? <Alert tone="err">{error}</Alert> : null}
      <div className="flex justify-end">
        {canManage ? (
          <Button
            onClick={() => {
              setError(null);
              setInviting(true);
            }}
          >
            Invitar miembro
          </Button>
        ) : null}
      </div>
      <DataTable<TeamMemberDto>
        caption="Miembros"
        rows={members.filter((m) => m.status !== 'REVOKED')}
        rowKey={(x) => x.userId}
        empty={<Alert title="Sin miembros" />}
        columns={[
          { key: 'n', header: 'Nombre', cell: (x) => x.name },
          { key: 'e', header: 'Correo', cell: (x) => x.email },
          {
            key: 'r',
            header: 'Rol',
            cell: (x) => <Badge>{MERCHANT_ROLE_LABELS[x.role as MerchantRole]}</Badge>,
          },
          {
            key: 'a',
            header: '',
            cell: (x) =>
              canManage && x.role !== 'OWNER' ? (
                <Button
                  variant="ghost"
                  disabled={pending}
                  onClick={() => void run(() => api.removeMerchantMember(merchantId, x.userId))}
                >
                  Quitar
                </Button>
              ) : null,
          },
        ]}
      />
      {invitations.length > 0 ? (
        <DataTable<TeamInvitationDto>
          caption="Invitaciones pendientes"
          rows={invitations}
          rowKey={(i) => i.id}
          empty={<p>Sin invitaciones.</p>}
          columns={[
            { key: 'e', header: 'Correo', cell: (i) => i.email },
            { key: 'r', header: 'Rol', cell: (i) => MERCHANT_ROLE_LABELS[i.role] },
            { key: 'x', header: 'Vence', cell: (i) => fmt(i.expiresAt) },
            {
              key: 'a',
              header: '',
              cell: (i) =>
                canManage ? (
                  <Button
                    variant="ghost"
                    disabled={pending}
                    onClick={() => void run(() => api.revokeMerchantInvitation(merchantId, i.id))}
                  >
                    Revocar
                  </Button>
                ) : null,
            },
          ]}
        />
      ) : null}
      <Dialog
        open={inviting}
        onClose={() => !pending && setInviting(false)}
        title="Invitar al equipo del comercio"
        description="Se envía el enlace por correo; la persona debe aceptar con ese mismo correo. Queda en auditoría."
      >
        <form noValidate onSubmit={(e) => void invite(e)} className="space-y-4">
          {error ? <Alert tone="err">{error}</Alert> : null}
          <TextField label="Correo electrónico" name="email" type="email" required />
          <SelectField label="Rol" name="role" defaultValue="STAFF">
            <option value="MANAGER">{MERCHANT_ROLE_LABELS.MANAGER}</option>
            <option value="STAFF">{MERCHANT_ROLE_LABELS.STAFF}</option>
          </SelectField>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setInviting(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" loading={pending}>
              Enviar invitación
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
