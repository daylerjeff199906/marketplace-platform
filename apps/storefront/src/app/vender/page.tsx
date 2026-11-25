import type { Metadata } from 'next';
import Link from 'next/link';
import { whatsappLink } from '@marketplace/contracts';
import { buttonClasses } from '@marketplace/ui';
import { getConfig, SELLER_URL } from '../../lib/api';

export const metadata: Metadata = {
  title: 'Vender en el marketplace',
  description: 'Abre tu tienda, muestra tu catálogo y cobra directo en tu cuenta.',
};

const NEED: [string, string][] = [
  ['Una cuenta', 'Con tu correo o con Google. Toma un minuto.'],
  [
    'Datos de tu negocio',
    'Nombre de tu tienda, teléfono o WhatsApp y la dirección desde donde despachas.',
  ],
  ['Aceptar los términos', 'Para vendedores y de tratamiento de datos.'],
];
const OPTIONAL: [string, string][] = [
  [
    'Tu documento de identidad (DNI, CE o RUC)',
    'Si no lo tienes a la mano, puedes agregarlo después.',
  ],
  ['Una foto o PDF de respaldo', 'Agiliza la verificación; se sube cuando tu tienda sea aprobada.'],
  [
    'Tu cuenta de cobro',
    'Conectas tu cuenta de Mercado Pago cuando quieras empezar a recibir pedidos.',
  ],
];
const STAGES: [string, string][] = [
  ['Registro', 'Creas tu cuenta y completas lo básico. Tu avance se guarda.'],
  ['Revisión', 'La plataforma revisa tu solicitud y te avisa por correo.'],
  ['Catálogo', 'Aprobada tu tienda, cargas productos, stock y envíos: tu catálogo se muestra.'],
  [
    'Ventas',
    'Con tu identidad verificada y tu cobro conectado, los compradores ya pueden comprarte.',
  ],
];

function OnlineSellPage() {
  const register = `${SELLER_URL}/registro`;
  return (
    <div className="mx-auto max-w-[960px] px-4 py-14 sm:px-6">
      <header className="max-w-2xl">
        <h1 className="text-[40px] font-semibold leading-tight">Vende en el marketplace</h1>
        <p className="mt-3 text-lg text-steel">
          Abre tu tienda, muestra tu catálogo y cobra directo en tu cuenta. Puedes empezar aunque
          recién estés comenzando: lo que no tengas todavía, lo verificas después.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <a href={register} className={buttonClasses('primary', 'md')}>
            Crear mi tienda
          </a>
          <a href={`${SELLER_URL}/ingresar`} className={buttonClasses('secondary', 'md')}>
            Ya tengo cuenta
          </a>
        </div>
        <p className="mt-3 text-[13px] text-fog">
          También puedes registrarte con Google desde esa pantalla.
        </p>
      </header>

      <div className="mt-12 grid gap-6 md:grid-cols-2">
        <section
          aria-labelledby="necesitas"
          className="rounded-card border border-cloud bg-snow p-6"
        >
          <h2 id="necesitas" className="text-xl font-semibold">
            Lo que necesitas para empezar
          </h2>
          <ul className="mt-4 space-y-3">
            {NEED.map(([t, d]) => (
              <li key={t}>
                <p className="font-medium">{t}</p>
                <p className="text-[14px] text-steel">{d}</p>
              </li>
            ))}
          </ul>
        </section>
        <section
          aria-labelledby="opcional"
          className="rounded-card border border-cloud bg-snow p-6"
        >
          <h2 id="opcional" className="text-xl font-semibold">
            Opcional al inicio
          </h2>
          <ul className="mt-4 space-y-3">
            {OPTIONAL.map(([t, d]) => (
              <li key={t}>
                <p className="font-medium">{t}</p>
                <p className="text-[14px] text-steel">{d}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section aria-labelledby="etapas" className="mt-12">
        <h2 id="etapas" className="text-xl font-semibold">
          Cómo avanza tu tienda
        </h2>
        <ol className="mt-4 grid gap-4 sm:grid-cols-2">
          {STAGES.map(([t, d], i) => (
            <li key={t} className="rounded-card border border-cloud bg-snow p-5">
              <p className="text-[13px] text-fog">Paso {i + 1}</p>
              <p className="font-semibold">{t}</p>
              <p className="mt-1 text-[14px] text-steel">{d}</p>
            </li>
          ))}
        </ol>
      </section>

      <section
        aria-labelledby="verificacion"
        className="mt-12 rounded-card border border-cloud bg-snow p-6"
      >
        <h2 id="verificacion" className="text-xl font-semibold">
          Verificación y confianza
        </h2>
        <p className="mt-2 max-w-2xl text-steel">
          Hasta verificar tu identidad, tu tienda aparece como «vendedor nuevo» y los compradores
          ven tu catálogo sin poder comprar. Al verificar tu identidad se habilitan las ventas, y al
          verificar tu RUC tu tienda muestra «negocio verificado». La verificación la hace una
          persona del equipo de la plataforma; no es automática.
        </p>
        <p className="mt-3 text-[14px] text-steel">
          Las condiciones comerciales (comisión, plazos de revisión y de pago) se confirman al
          registrarte.{' '}
          <Link href="/" className="underline underline-offset-2">
            Volver al inicio
          </Link>
        </p>
      </section>
    </div>
  );
}

const OPEN_STEPS: [string, string][] = [
  ['Crea tu cuenta', 'Con tu correo o con Google. Toma un minuto.'],
  [
    'Completa tu negocio',
    'Nombre, WhatsApp y dirección. La plataforma lo revisa y te avisa por correo.',
  ],
  ['Sube tus productos', 'Con fotos y precios. Los publicas tú mismo y se muestran al instante.'],
  ['Recibe pedidos', 'Los clientes te escriben por WhatsApp con el producto ya elegido.'],
];
const CATALOG_STEPS: [string, string][] = [
  [
    'Te creamos la cuenta',
    'Nos escribes, y la plataforma crea tu negocio y te envía un enlace de activación.',
  ],
  [
    'Configuras tu negocio',
    'Creas tu contraseña, agregas tu logo, tu horario y tu número de WhatsApp.',
  ],
  ['Subes tus productos', 'Con fotos y precios. Los publicas tú mismo y se muestran al instante.'],
  ['Recibes pedidos', 'Los clientes te escriben por WhatsApp con el producto ya elegido.'],
];

export default async function SellPage() {
  const config = await getConfig();
  if (config?.salesMode !== 'catalog') return <OnlineSellPage />;
  const app = config.appName;
  const open = config.sellerSignup === 'open';
  const wa = config.platformWhatsapp
    ? whatsappLink(config.platformWhatsapp, `Hola, quiero publicar mi negocio en ${app}.`)
    : null;
  return (
    <div className="mx-auto max-w-[960px] px-4 py-14 sm:px-6">
      <header className="max-w-2xl">
        <h1 className="text-[40px] font-semibold leading-tight">Muestra tu negocio en {app}</h1>
        <p className="mt-3 text-lg text-steel">
          Publica tus productos con sus precios y deja que tus clientes te escriban por WhatsApp.
          Sin comisiones por ahora y sin complicarte con pagos en línea.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          {open ? (
            <a href={`${SELLER_URL}/registro`} className={buttonClasses('primary', 'md')}>
              Crear mi cuenta
            </a>
          ) : wa ? (
            <a
              href={wa}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClasses('primary', 'md')}
            >
              Pedir acceso por WhatsApp
            </a>
          ) : (
            <a href={`${SELLER_URL}/registro`} className={buttonClasses('primary', 'md')}>
              Cómo pedir acceso
            </a>
          )}
          <a href={`${SELLER_URL}/ingresar`} className={buttonClasses('secondary', 'md')}>
            Ya tengo cuenta
          </a>
        </div>
      </header>
      <section aria-labelledby="etapas" className="mt-12">
        <h2 id="etapas" className="text-xl font-semibold">
          Así empiezas
        </h2>
        <ol className="mt-4 grid gap-4 sm:grid-cols-2">
          {(open ? OPEN_STEPS : CATALOG_STEPS).map(([t, d], i) => (
            <li key={t} className="rounded-card border border-cloud bg-snow p-5">
              <p className="text-[13px] text-fog">Paso {i + 1}</p>
              <p className="font-semibold">{t}</p>
              <p className="mt-1 text-[14px] text-steel">{d}</p>
            </li>
          ))}
        </ol>
      </section>
      <p className="mt-10 text-[14px] text-steel">
        <Link href="/" className="underline underline-offset-2">
          Volver al inicio
        </Link>
      </p>
    </div>
  );
}
