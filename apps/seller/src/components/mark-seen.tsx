'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { createApiClient } from '@marketplace/api-client';

/** Al abrir el centro de notificaciones se marcan como vistas (y se actualiza el contador del encabezado). */
export function MarkSeen({ hasUnread }: { hasUnread: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!hasUnread) return;
    const t = setTimeout(() => {
      void createApiClient({ app: 'seller' })
        .seller.markNotificationsSeen()
        .then(() => router.refresh())
        .catch(() => undefined);
    }, 1500);
    return () => clearTimeout(t);
  }, [hasUnread, router]);
  return null;
}
