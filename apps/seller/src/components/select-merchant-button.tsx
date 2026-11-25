'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createApiClient } from '@marketplace/api-client';
import { Button } from '@marketplace/ui';

export function SelectMerchantButton({ merchantId }: { merchantId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      size="sm"
      loading={pending}
      onClick={async () => {
        setPending(true);
        try {
          await createApiClient({ app: 'seller' }).seller.selectMerchant(merchantId);
          router.replace('/dashboard');
          router.refresh();
        } finally {
          setPending(false);
        }
      }}
    >
      Entrar
    </Button>
  );
}
