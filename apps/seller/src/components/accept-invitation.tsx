'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { Alert, Button } from '@marketplace/ui';

export function AcceptInvitation({ token }: { token: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept() {
    setPending(true);
    setError(null);
    try {
      const api = createApiClient({ app: 'seller' }).seller;
      const { merchantId } = await api.acceptInvitation(token);
      await api.selectMerchant(merchantId);
      router.push('/dashboard');
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No pudimos aceptar la invitación.');
      setPending(false);
    }
  }

  return (
    <div className="space-y-4">
      {error ? <Alert tone="err">{error}</Alert> : null}
      <Button onClick={() => void accept()} loading={pending}>
        Aceptar invitación
      </Button>
    </div>
  );
}
