'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createApiClient } from '@marketplace/api-client';
import type { MembershipDto } from '@marketplace/contracts';
import { MERCHANT_ROLE_LABELS } from '@marketplace/contracts';

/** Selector de comercio activo: el servidor valida la membresía antes de cambiar el contexto de la sesión. */
export function MerchantSwitcher({
  memberships,
  activeId,
}: {
  memberships: MembershipDto[];
  activeId: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const active = memberships.find((m) => m.merchantId === activeId);
  if (memberships.length <= 1)
    return <p className="truncate text-[15px] font-medium">{active?.merchantName}</p>;
  return (
    <div>
      <label htmlFor="merchant-switcher" className="sr-only">
        Comercio activo
      </label>
      <select
        id="merchant-switcher"
        value={activeId}
        disabled={busy}
        onChange={async (e) => {
          setBusy(true);
          try {
            await createApiClient({ app: 'seller' }).seller.selectMerchant(e.target.value);
            // La ruta actual puede ser un registro del comercio anterior (daría 404).
            router.push('/dashboard');
            router.refresh();
          } finally {
            setBusy(false);
          }
        }}
        className="max-w-full rounded-input border border-cloud bg-snow px-3 py-2 text-[14px]"
      >
        {memberships.map((m) => (
          <option key={m.merchantId} value={m.merchantId}>
            {m.merchantName} · {MERCHANT_ROLE_LABELS[m.role]}
          </option>
        ))}
      </select>
    </div>
  );
}
