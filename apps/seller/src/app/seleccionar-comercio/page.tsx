import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { MERCHANT_ROLE_LABELS, MERCHANT_STATUS_LABELS } from '@marketplace/contracts';
import { requireSession } from '../../lib/api';
import { SelectMerchantButton } from '../../components/select-merchant-button';

export const metadata: Metadata = { title: 'Elegir comercio' };

export default async function SelectMerchantPage() {
  const me = await requireSession();
  if (me.memberships.length === 0) redirect('/onboarding');
  return (
    <main
      id="contenido"
      className="mx-auto flex min-h-dvh w-full max-w-[520px] flex-col justify-center px-4 py-12"
    >
      <h1 className="text-2xl font-semibold">¿Con qué comercio quieres trabajar?</h1>
      <p className="mb-6 mt-1 text-steel">
        Tienes acceso a más de un comercio. Puedes cambiar de comercio en cualquier momento.
      </p>
      <ul className="space-y-3">
        {me.memberships.map((m) => (
          <li
            key={m.merchantId}
            className="flex items-center justify-between gap-3 rounded-panel border border-cloud bg-snow p-4"
          >
            <div className="min-w-0">
              <p className="truncate font-medium">{m.merchantName}</p>
              <p className="text-[13px] text-fog">
                {MERCHANT_ROLE_LABELS[m.role]} · {MERCHANT_STATUS_LABELS[m.merchantStatus]}
              </p>
            </div>
            <SelectMerchantButton merchantId={m.merchantId} />
          </li>
        ))}
      </ul>
    </main>
  );
}
