import type { Metadata } from 'next';
import Link from 'next/link';
import { AddressManager } from '../../../components/address-manager';
import { requireBuyer, serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Mis direcciones', robots: { index: false } };

export default async function AddressesPage() {
  await requireBuyer('/cuenta/direcciones');
  const addresses = await (await serverApi()).buyer.addresses();
  return (
    <div className="mx-auto max-w-[760px] px-4 py-10 sm:px-6">
      <p className="mb-2 text-[13px] text-fog">
        <Link href="/cuenta" className="hover:underline">
          Mi cuenta
        </Link>{' '}
        / Direcciones
      </p>
      <h1 className="mb-6 text-[32px] font-semibold leading-tight">Mis direcciones</h1>
      <AddressManager addresses={addresses} />
    </div>
  );
}
