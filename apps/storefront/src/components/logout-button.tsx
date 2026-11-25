'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createApiClient } from '@marketplace/api-client';
import { Button } from '@marketplace/ui';

export function LogoutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="secondary"
      loading={pending}
      onClick={async () => {
        setPending(true);
        try {
          await createApiClient({ app: 'storefront' }).auth.logout();
        } finally {
          router.replace('/');
          router.refresh();
        }
      }}
    >
      Cerrar sesión
    </Button>
  );
}
