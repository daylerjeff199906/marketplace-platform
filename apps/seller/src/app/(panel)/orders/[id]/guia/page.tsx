import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ApiError } from '@marketplace/api-client';
import { describeAttributes } from '@marketplace/contracts';
import { PrintButton } from '../../../../../components/print-button';
import { serverApi } from '../../../../../lib/api';

export const metadata: Metadata = { title: 'Guía de despacho' };

type Props = { params: Promise<{ id: string }> };

/** Guía de despacho imprimible: qué empacar y a quién enviarlo. Solo con el pedido pagado (la dirección se libera al pagar). */
export default async function PackingSlipPage({ params }: Props) {
  const { id } = await params;
  let order;
  try {
    order = await (await serverApi()).seller.order(id);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const a = order.shippingAddress;
  return (
    <div className="mx-auto max-w-[720px] rounded-panel border border-cloud bg-snow p-8 print:border-0 print:p-0">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[13px] text-fog">Guía de despacho</p>
          <h1 className="text-[28px] font-semibold leading-tight">Pedido #{order.number}</h1>
        </div>
        <PrintButton />
      </div>

      {a ? (
        <section className="mt-6 rounded-input border border-mist p-4">
          <h2 className="text-[13px] font-semibold uppercase tracking-wide text-fog">
            {order.fulfillment === 'PICKUP' ? 'Recojo en tienda — entregar a' : 'Enviar a'}
          </h2>
          <address className="mt-1 not-italic">
            <p className="text-lg font-semibold">{a.recipientName}</p>
            <p>{a.phone}</p>
            <p>
              {a.addressLine}, {a.department}
            </p>
            {a.reference ? <p className="text-steel">Ref.: {a.reference}</p> : null}
          </address>
        </section>
      ) : (
        <p className="mt-6 rounded-input bg-paper p-4 text-[14px] text-steel">
          Los datos de entrega se muestran cuando el pedido está pagado.
        </p>
      )}

      <table className="mt-6 w-full text-left text-[14px]">
        <caption className="sr-only">Artículos a empacar</caption>
        <thead>
          <tr className="border-b border-mist">
            <th className="py-2">Cant.</th>
            <th className="py-2">Artículo</th>
            <th className="py-2">SKU</th>
            <th className="py-2 text-right">Empacado</th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((i) => (
            <tr key={i.id} className="border-b border-cloud">
              <td className="py-2.5 font-semibold tabular-nums">{i.quantity}</td>
              <td className="py-2.5">
                {i.productName}
                <span className="block text-[13px] text-fog">
                  {describeAttributes(i.variantAttributes)}
                </span>
              </td>
              <td className="py-2.5 font-mono text-[12px]">{i.sellerSku}</td>
              <td className="py-2.5 text-right">☐</td>
            </tr>
          ))}
        </tbody>
      </table>
      {order.shipment ? (
        <p className="mt-6 text-[14px]">
          Transportista: <strong>{order.shipment.carrier}</strong>
          {order.shipment.trackingCode ? ` · Seguimiento ${order.shipment.trackingCode}` : ''}
        </p>
      ) : null}
      <p className="mt-8 text-[12px] text-fog">
        Documento interno de empaque. No es un comprobante de pago.
      </p>
    </div>
  );
}
