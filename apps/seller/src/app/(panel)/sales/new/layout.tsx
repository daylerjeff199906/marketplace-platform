import type { ReactNode } from 'react';
import { SaleDraftProvider } from '../../../../components/sale-draft';

/** La venta en preparación se conserva al pasar a confirmar y al volver a editar. */
export default function NewSaleLayout({ children }: { children: ReactNode }) {
  return <SaleDraftProvider>{children}</SaleDraftProvider>;
}
