import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, PageHeader } from '@marketplace/ui';

export const metadata: Metadata = { title: 'Ayuda' };

const FAQ: [string, string][] = [
  [
    '¿Por qué mi comercio no puede vender todavía?',
    'Necesitas: comercio aprobado por la plataforma, cuenta de cobro conectada (Configuración → Cuenta de cobro), al menos una oferta aprobada con stock y una tarifa de envío para los destinos donde despachas.',
  ],
  [
    '¿Cómo recibo mi dinero?',
    'Cada venta se cobra en TU cuenta del proveedor de pagos; la plataforma solo retiene su comisión. El «importe esperado» de Pagos es una estimación, no un saldo disponible ni una transferencia confirmada.',
  ],
  [
    '¿Quién emite los comprobantes?',
    'Cada tienda emite los suyos con su propio RUC. Se generan al confirmarse el pago; si tu emisor aún no está verificado quedan en espera. Revisa Configuración → Datos fiscales.',
  ],
  [
    '¿Cómo despacho un pedido?',
    'En Pedidos, abre el pedido pagado: prepáralo, regístralo como despachado con el transportista y el código de seguimiento, y registra las novedades. El comprador las ve en su cuenta.',
  ],
  [
    '¿Qué pasa si un comprador pide una devolución?',
    'Recibes un aviso. Apruébala o recházala con un motivo y, cuando recibas el producto, marca cuáles artículos vuelven a stock. El reembolso lo procesa la plataforma.',
  ],
  [
    '¿Cómo agrego a alguien de mi equipo?',
    'Solo el propietario: Configuración → Equipo → Invitar. La persona recibe un correo y debe aceptar con ese mismo correo. Puedes cambiar su rol o quitarla cuando quieras.',
  ],
];

export default function HelpPage() {
  return (
    <>
      <PageHeader title="Ayuda" description="Respuestas rápidas sobre cómo operar tu tienda." />
      <div className="space-y-3">
        {FAQ.map(([q, a]) => (
          <Card key={q}>
            <h2 className="font-semibold">{q}</h2>
            <p className="mt-1 text-[14px] text-steel">{a}</p>
          </Card>
        ))}
      </div>
      <Card className="mt-6">
        <h2 className="font-semibold">¿Necesitas más ayuda?</h2>
        <p className="mt-1 text-[14px] text-steel">
          Revisa tus{' '}
          <Link href="/settings/security" className="underline underline-offset-2">
            sesiones y contraseña
          </Link>{' '}
          o el estado de tu comercio en el{' '}
          <Link href="/dashboard" className="underline underline-offset-2">
            dashboard
          </Link>
          . El canal de soporte con seguimiento de casos se habilitará próximamente.
        </p>
      </Card>
    </>
  );
}
