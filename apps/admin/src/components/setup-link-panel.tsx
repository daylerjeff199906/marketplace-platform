'use client';

import { useState } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { Alert, Button } from '@marketplace/ui';
import { SetupLinkShare } from './setup-link-share';

/** Titular que aún no activó su cuenta: reenviar el correo o generar un enlace nuevo para compartirlo por otro medio. */
export function SetupLinkPanel({
  merchantId,
  merchantName,
  ownerName,
  ownerEmail,
  phone,
}: {
  merchantId: string;
  merchantName: string;
  ownerName: string;
  ownerEmail: string;
  phone: string | null;
}) {
  const [pending, setPending] = useState<'email' | 'link' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [url, setUrl] = useState<string | null>(null);

  async function issue(sendEmail: boolean) {
    setPending(sendEmail ? 'email' : 'link');
    setError(null);
    setSent(false);
    try {
      const r = await createApiClient({ app: 'admin' }).admin.sendSetupLink(merchantId, sendEmail);
      setUrl(r.setupUrl);
      if (sendEmail) setSent(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Ocurrió un error inesperado.');
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-3">
      <Alert tone="warn" title="El titular aún no activó su cuenta">
        {ownerName} ({ownerEmail}) no creó su contraseña. Reenvía el correo o genera un enlace
        nuevo; el anterior queda sin efecto.
      </Alert>
      {error ? <Alert tone="err">{error}</Alert> : null}
      {sent ? (
        <Alert tone="ok">Enviamos un nuevo correo de activación a {ownerEmail}.</Alert>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" loading={pending === 'email'} onClick={() => void issue(true)}>
          Reenviar correo de activación
        </Button>
        <Button variant="secondary" loading={pending === 'link'} onClick={() => void issue(false)}>
          Generar enlace para compartir
        </Button>
      </div>
      {url ? (
        <SetupLinkShare url={url} ownerName={ownerName} merchantName={merchantName} phone={phone} />
      ) : null}
    </div>
  );
}
