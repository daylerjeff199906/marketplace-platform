import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState, buttonClasses } from '@marketplace/ui';
import { CheckoutFlow } from '../../components/checkout-flow';
import { requireBuyer, requireOnlineSales, serverApi } from '../../lib/api';

export const metadata: Metadata = { title: 'Checkout', robots: { index: false } };

export default async function CheckoutPage() {
  await requireOnlineSales();
  await requireBuyer('/checkout');
  const api = await serverApi();
  const [cart, addresses] = await Promise.all([api.buyer.cart(), api.buyer.addresses()]);
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6">
      <h1 className="mb-6 text-[32px] font-semibold leading-tight">Checkout</h1>
      {cart.groups.length === 0 ? (
        <EmptyState
          title="Tu carrito está vacío"
          description="Agrega productos para poder confirmar un pedido."
          action={
            <Link href="/buscar" className={buttonClasses('primary')}>
              Explorar productos
            </Link>
          }
        />
      ) : (
        <CheckoutFlow initialAddresses={addresses} />
      )}
    </div>
  );
}
