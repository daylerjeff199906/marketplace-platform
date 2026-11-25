import type { Metadata } from 'next';
import { Alert } from '@marketplace/ui';
import { CartView } from '../../components/cart-view';
import { requireBuyer, requireOnlineSales, serverApi } from '../../lib/api';

export const metadata: Metadata = { title: 'Carrito', robots: { index: false } };

export default async function CartPage() {
  await requireOnlineSales();
  await requireBuyer('/carrito');
  let cart;
  try {
    cart = await (await serverApi()).buyer.cart();
  } catch {
    return (
      <div className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6">
        <Alert tone="err" title="No pudimos cargar tu carrito">
          Intenta recargar la página en unos minutos.
        </Alert>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6">
      <h1 className="mb-6 text-[32px] font-semibold leading-tight">Carrito</h1>
      <CartView cart={cart} />
    </div>
  );
}
