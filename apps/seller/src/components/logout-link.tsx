'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createApiClient } from '@marketplace/api-client';
import { Button } from '@marketplace/ui';

export function LogoutLink() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="secondary"
      size="sm"
      loading={pending}
      onClick={async () => {
        setPending(true);
        try {
          await createApiClient({ app: 'seller' }).auth.logout();
        } finally {
          router.replace('/ingresar');
          router.refresh();
        }
      }}
    >
      Salir
    </Button>
  );
}
