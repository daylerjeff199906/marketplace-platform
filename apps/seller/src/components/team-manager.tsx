'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient, type TeamMemberDto } from '@marketplace/api-client';
import {
  MERCHANT_ROLE_LABELS,
  type MerchantRole,
  type TeamInvitationDto,
} from '@marketplace/contracts';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  Dialog,
  EmptyState,
  SelectField,
  TextField,
} from '@marketplace/ui';

const msg = (e: unknown) => (e instanceof ApiError ? e.message : 'Ocurrió un error inesperado.');
const fmt = (iso: string) => new Date(iso).toLocaleDateString('es-PE', { dateStyle: 'medium' });

/** Equipo del comercio. Solo el propietario invita, cambia roles o quita miembros; el servidor lo vuelve a validar. */
export function TeamManager({
  members,
  invitations,
  canManage,
}: {
  members: TeamMemberDto[];
  invitations: TeamInvitationDto[];
  canManage: boolean;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'seller' }).seller;
  const [inviting, setInviting] = useState(false);
  const [removing, setRemoving] = useState<TeamMemberDto | null>(null);
  const [revoking, setRevoking] = useState<TeamInvitationDto | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>, done?: string) {
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (done) setNotice(done);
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
    const ok = await run(
      () =>
        api.inviteMember({
          email: String(d.get('email') ?? '').trim(),
          role: String(d.get('role')) as 'MANAGER' | 'STAFF',
        }),
      'Invitación enviada por correo.',
    );
    if (ok) setInviting(false);
  }

  return (
    <div className="space-y-6">
      {error && !inviting ? <Alert tone="err">{error}</Alert> : null}
      {notice ? <Alert tone="ok">{notice}</Alert> : null}
      {!canManage ? (
        <Alert tone="info">Solo el propietario invita, cambia roles o quita miembros.</Alert>
      ) : null}

      <section aria-labelledby="miembros">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="miembros" className="text-lg font-semibold">
            Miembros
          </h2>
          {canManage ? (
            <Button
              onClick={() => {
                setError(null);
                setInviting(true);
              }}
            >
              Invitar
            </Button>
          ) : null}
        </div>
        <DataTable<TeamMemberDto>
          caption="Miembros del comercio"
          rows={members.filter((m) => m.status !== 'REVOKED')}
          rowKey={(m) => m.userId}
          empty={<EmptyState title="Sin miembros" />}
          columns={[
            {
              key: 'n',
              header: 'Nombre',
              cell: (m) => <span className="font-medium">{m.name}</span>,
            },
            { key: 'e', header: 'Correo', cell: (m) => m.email },
            {
              key: 'r',
              header: 'Rol',
              cell: (m) =>
                canManage && m.role !== 'OWNER' ? (
                  <select
                    aria-label={`Rol de ${m.name}`}
                    defaultValue={m.role}
                    disabled={pending}
                    className="rounded-input border border-mist bg-snow px-2.5 py-1.5 text-[14px]"
                    onChange={(e) =>
                      void run(
                        () => api.changeMemberRole(m.userId, e.target.value as 'MANAGER' | 'STAFF'),
                        'Rol actualizado.',
                      )
                    }
                  >
                    <option value="MANAGER">{MERCHANT_ROLE_LABELS.MANAGER}</option>
                    <option value="STAFF">{MERCHANT_ROLE_LABELS.STAFF}</option>
                  </select>
                ) : (
                  <Badge>{MERCHANT_ROLE_LABELS[m.role as MerchantRole]}</Badge>
                ),
            },
            {
              key: 'a',
              header: '',
              cell: (m) =>
                canManage && m.role !== 'OWNER' ? (
                  <Button variant="ghost" onClick={() => setRemoving(m)}>
                    Quitar
                  </Button>
                ) : null,
            },
          ]}
        />
        <p className="mt-3 text-[13px] text-fog">
          Gerente: productos, inventario, pedidos, envíos y datos financieros. Personal de bodega:
          inventario y pedidos, sin datos financieros ni equipo.
        </p>
      </section>

      {invitations.length > 0 ? (
        <section aria-labelledby="pendientes">
          <h2 id="pendientes" className="mb-3 text-lg font-semibold">
            Invitaciones pendientes
          </h2>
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
                    <Button variant="ghost" onClick={() => setRevoking(i)}>
                      Revocar
                    </Button>
                  ) : null,
              },
            ]}
          />
        </section>
      ) : null}

      <ConfirmDialog
        open={revoking !== null}
        onClose={() => setRevoking(null)}
        onConfirm={() => {
          if (revoking)
            void run(() => api.revokeInvitation(revoking.id), 'Invitación revocada.').then(() =>
              setRevoking(null),
            );
        }}
        title="¿Revocar la invitación?"
        description={
          revoking ? `El enlace enviado a ${revoking.email} dejará de funcionar.` : undefined
        }
        confirmLabel="Sí, revocar"
        pending={pending}
      />

      <Dialog
        open={inviting}
        onClose={() => !pending && setInviting(false)}
        title="Invitar al equipo"
        description="Enviaremos un enlace al correo. La persona debe ingresar con ese mismo correo para aceptarlo; vence en 7 días."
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

      <Dialog
        open={removing !== null}
        onClose={() => !pending && setRemoving(null)}
        title="¿Quitar del equipo?"
        description={
          removing
            ? `${removing.name} perderá el acceso a este comercio de inmediato. Su historial de acciones se conserva.`
            : undefined
        }
      >
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setRemoving(null)} disabled={pending}>
            Cancelar
          </Button>
          <Button
            variant="danger"
            loading={pending}
            onClick={() => {
              const m = removing;
              if (m)
                void run(() => api.removeMember(m.userId), 'Miembro eliminado.').then(() =>
                  setRemoving(null),
                );
            }}
          >
            Sí, quitar
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
