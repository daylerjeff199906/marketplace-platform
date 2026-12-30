import type { CSSProperties } from 'react';
import {
  BadgeCheck,
  Gift,
  Hand,
  HandHelping,
  Lamp,
  Megaphone,
  MessageCircle,
  PackagePlus,
  Rocket,
  ShieldCheck,
  Shirt,
  Smartphone,
  Sparkles,
  Store,
  Zap,
  buttonClasses,
  type LucideIcon,
} from '@marketplace/ui';

const FACTS: [LucideIcon, string, string][] = [
  [MessageCircle, 'Pedidos por WhatsApp', 'Te escriben con el producto elegido.'],
  [Zap, 'Publicas al instante', 'Con fotos y precios, tú mismo.'],
  [ShieldCheck, 'Negocios revisados', 'Revisamos cada tienda antes de activarla.'],
  [HandHelping, 'Te acompañamos', 'Paso a paso mientras empiezas.'],
];

const BENEFITS: [LucideIcon, string, string][] = [
  [HandHelping, 'Acompañamiento personalizado', 'Te guiamos mientras te incorporas.'],
  [Store, 'Tu tienda digital configurada', 'La dejamos lista contigo: logo, horario y WhatsApp.'],
  [PackagePlus, 'Tus primeros productos', 'Te ayudamos a publicarlos con fotos y precios.'],
  [Megaphone, 'Difusión en nuestras redes', 'Mostramos tu negocio en las redes oficiales.'],
  [BadgeCheck, 'Distintivo de vendedor fundador', 'Reconoce que estuviste desde el comienzo.'],
  [Rocket, 'Acceso anticipado', 'Pruebas las nuevas funciones antes que los demás.'],
];

const CATEGORIES: [LucideIcon, string][] = [
  [Shirt, 'Moda y accesorios'],
  [Smartphone, 'Tecnología'],
  [Sparkles, 'Belleza'],
  [Hand, 'Artesanía'],
  [Lamp, 'Hogar'],
  [Gift, 'Regalos'],
];

/** Fondos alternos de los círculos de iconos. */
const TINTS = ['bg-lime-wash', 'bg-sun/50'];

/** Foto de la campaña (archivos en `public/vender`). Ya vienen en WebP y pesan poco. */
function Photo({
  file,
  alt,
  width,
  height,
  className,
  style,
}: {
  file: string;
  alt: string;
  width: number;
  height: number;
  className: string;
  style?: CSSProperties;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/vender/${file}.webp`}
      alt={alt}
      width={width}
      height={height}
      className={`object-cover ${className}`}
      style={style}
    />
  );
}

/** La foto principal con la silueta del isotipo: el pin que dice «aquí». */
function PinPhotos() {
  return (
    <div className="relative mx-auto aspect-[56/54] w-full max-w-[560px]">
      <svg width="0" height="0" className="absolute" aria-hidden="true">
        <clipPath id="pin" clipPathUnits="objectBoundingBox">
          <path
            transform="scale(0.01 0.0083)"
            d="M50 1C22 1 2 22 2 48C2 78 31 101 44 117Q50 123 56 117C69 101 98 78 98 48C98 22 78 1 50 1Z"
          />
        </clipPath>
      </svg>
      <div className="absolute right-[3%] top-[3%] aspect-square w-[80%] rounded-full bg-sun" />
      <Photo
        file="emprendedora-velas"
        alt="Emprendedora empacando velas artesanales en su taller"
        width={1160}
        height={746}
        className="absolute left-[17%] top-0 aspect-[100/122] w-[70%] object-[73%_center]"
        style={{ clipPath: 'url(#pin)' }}
      />
      <Photo
        file="artesana-cesteria"
        alt="Artesana mostrando dos piezas de cestería tejida"
        width={742}
        height={747}
        className="absolute bottom-0 left-0 aspect-square w-[39%] rounded-full border-[6px] border-lime-wash"
      />
      <Photo
        file="caja-regalo"
        alt="Caja de regalo personalizada con taza, libretas y lapiceros"
        width={935}
        height={737}
        className="absolute bottom-[9%] right-0 aspect-square w-[27%] rounded-full border-[6px] border-lime-wash"
      />
      <p className="absolute left-0 top-[14%] flex items-center gap-2 rounded-full bg-snow py-2 pl-3 pr-4 text-[13px] font-semibold text-forest sm:text-[14px]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/aquiya-isotipo.svg" alt="" className="h-7" />
        Vendedor fundador
      </p>
    </div>
  );
}

export interface FoundersCta {
  label: string;
  href: string;
  external?: boolean;
}

const pill =
  'min-h-13 w-full rounded-full! px-4 text-center text-[15px] sm:w-auto sm:px-7 sm:text-[16px]';

/** Página de captación «Vendedores Fundadores»: la campaña de prelanzamiento en Iquitos. */
export function FoundersCampaign({
  appName,
  steps,
  join,
  signIn,
  contactHref,
}: {
  appName: string;
  steps: [string, string][];
  join: FoundersCta;
  signIn: string;
  contactHref: string | null;
}) {
  const joinButton = (
    <a
      href={join.href}
      {...(join.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      className={buttonClasses('primary', 'md', pill)}
    >
      {join.label}
    </a>
  );

  return (
    <div className="mx-auto max-w-9xl px-4 pt-4 sm:px-6">
      <section
        aria-labelledby="campana"
        className="grid items-center gap-10 overflow-hidden rounded-[40px] bg-lime-wash px-6 pb-20 pt-10 sm:px-10 lg:grid-cols-2 lg:px-16"
      >
        <div>
          <h1
            id="campana"
            className="text-[48px] font-bold leading-none tracking-tight text-forest sm:text-[60px] 2xl:text-[76px]"
          >
            Los primeros en crecer.
          </h1>
          <p className="mt-6 max-w-lg text-lg text-iron">
            Antes del lanzamiento, convocamos a emprendedores y negocios de Iquitos a formar la
            primera comunidad comercial de {appName}.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            {joinButton}
            <a href={signIn} className={buttonClasses('secondary', 'md', pill)}>
              Ya tengo cuenta
            </a>
          </div>
        </div>
        <PinPhotos />
      </section>

      <ul className="relative mx-2 -mt-10 grid gap-6 rounded-[32px] border border-cloud bg-snow p-6 sm:grid-cols-2 lg:mx-12 xl:grid-cols-4">
        {FACTS.map(([Icon, title, text]) => (
          <li key={title} className="flex items-center gap-4">
            <span className="flex size-13 shrink-0 items-center justify-center rounded-full bg-lime-wash text-forest">
              <Icon className="size-6" aria-hidden="true" />
            </span>
            <span>
              <span className="block font-semibold">{title}</span>
              <span className="block text-[13px] text-steel">{text}</span>
            </span>
          </li>
        ))}
      </ul>

      <section
        aria-labelledby="beneficios"
        className="grid gap-10 pt-20 lg:grid-cols-[320px_minmax(0,1fr)] lg:px-12"
      >
        <div>
          <h2 id="beneficios" className="text-[32px] font-semibold leading-tight">
            Lo que recibe un vendedor fundador
          </h2>
          <p className="mt-3 text-steel">
            No empiezas solo: te acompañamos desde tu primer producto.
          </p>
        </div>
        <ul className="grid gap-x-10 gap-y-9 sm:grid-cols-2">
          {BENEFITS.map(([Icon, title, text], i) => (
            <li key={title} className="flex gap-4">
              <span
                className={`flex size-14 shrink-0 items-center justify-center rounded-full text-forest ${TINTS[i % 2]}`}
              >
                <Icon className="size-6" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-lg font-semibold">{title}</span>
                <span className="mt-1 block text-steel">{text}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="negocios" className="pt-20 text-center">
        <h2 id="negocios" className="text-[32px] font-semibold leading-tight">
          Los negocios que buscamos primero
        </h2>
        <p className="mx-auto mt-3 max-w-xl text-steel">
          Empezamos con pocas categorías para cuidar la calidad: buenos productos, stock disponible
          y comerciantes que respondan a sus clientes.
        </p>
        <ul className="mt-10 grid grid-cols-3 gap-x-4 gap-y-8 lg:grid-cols-6">
          {CATEGORIES.map(([Icon, name], i) => (
            <li key={name}>
              <span
                className={`mx-auto flex aspect-square w-full max-w-36 items-center justify-center rounded-full text-forest ${TINTS[i % 2]}`}
              >
                <Icon className="size-9" aria-hidden="true" />
              </span>
              <span className="mt-3 block font-medium">{name}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="etapas" className="pt-20 text-center">
        <h2 id="etapas" className="text-[32px] font-semibold leading-tight">
          Así empiezas
        </h2>
        <div className="relative mt-10">
          {/* La línea une los pasos: son una secuencia. */}
          <div className="absolute inset-x-[12.5%] top-7 hidden border-t-2 border-dashed border-lime lg:block" />
          <ol className="relative grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map(([title, text], i) => (
              <li key={title}>
                <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-forest text-xl font-semibold text-snow">
                  {i + 1}
                </span>
                <span className="mt-4 block text-lg font-semibold">{title}</span>
                <span className="mx-auto mt-1 block max-w-64 text-steel">{text}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* El foco global es bosque: sobre fondo bosque se usa amarillo. */}
      <section
        aria-labelledby="cierre"
        className="mt-20 grid overflow-hidden rounded-[40px] bg-forest text-snow lg:grid-cols-2 [&_a:focus-visible]:outline-sun"
      >
        <div className="flex flex-col justify-center px-6 py-12 sm:px-12">
          <h2 id="cierre" className="text-[32px] font-semibold leading-tight sm:text-[44px]">
            Tu negocio merece llegar más lejos.
          </h2>
          <p className="mt-4 max-w-md text-lg text-snow/85">
            Publica tus productos con sus precios y recibe los pedidos en tu WhatsApp.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            {joinButton}
            {contactHref ? (
              <a
                href={contactHref}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClasses('secondary', 'md', pill)}
              >
                Tengo una pregunta
              </a>
            ) : null}
          </div>
        </div>
        <Photo
          file="tienda-hogar"
          alt="Tienda con cerámicas, velas y cuadros en exhibición"
          width={757}
          height={737}
          className="h-72 w-full rounded-t-full lg:h-[440px] lg:rounded-l-full lg:rounded-tr-none"
        />
      </section>
    </div>
  );
}
