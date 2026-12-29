import {
  BadgeCheck,
  Gift,
  Hand,
  HandHelping,
  Lamp,
  Megaphone,
  PackagePlus,
  Rocket,
  Shirt,
  Smartphone,
  Sparkles,
  Store,
  buttonClasses,
  type LucideIcon,
} from '@marketplace/ui';

const BENEFITS: [LucideIcon, string, string][] = [
  [HandHelping, 'Acompañamiento personalizado', 'Te guiamos mientras te incorporas, paso a paso.'],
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

export interface FoundersCta {
  label: string;
  href: string;
  external?: boolean;
}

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
      className={buttonClasses('primary', 'md', 'min-h-12 px-6 text-[16px]')}
    >
      {join.label}
    </a>
  );

  return (
    <>
      {/* El foco global es bosque: sobre fondo bosque se usa amarillo. */}
      <section
        aria-labelledby="campana"
        className="bg-forest text-snow [&_a:focus-visible]:outline-sun"
      >
        <div className="mx-auto grid max-w-9xl items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[minmax(0,1fr)_420px] lg:py-24">
          <div>
            <p className="inline-block rounded-pill bg-sun px-4 py-1.5 text-[13px] font-semibold text-forest">
              Prelanzamiento en Iquitos
            </p>
            <h1
              id="campana"
              className="mt-5 max-w-3xl text-[48px] font-semibold leading-[1.02] tracking-tight sm:text-[72px]"
            >
              Los primeros en <span className="text-lime">crecer.</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg text-snow/85">
              Convocamos a emprendedores y negocios que quieran ser parte de la primera comunidad
              comercial de {appName}.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              {joinButton}
              <a
                href={signIn}
                className={buttonClasses('secondary', 'md', 'min-h-12 px-6 text-[16px]')}
              >
                Ya tengo cuenta
              </a>
            </div>
          </div>

          <div className="mx-auto w-full max-w-[420px] rounded-panel bg-lime p-3">
            <div className="rounded-panel bg-snow p-8 text-center text-obsidian">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/aquiya-isotipo.svg" alt="" className="mx-auto h-28" />
              <p className="mt-6 text-[13px] font-semibold uppercase tracking-[0.18em] text-forest">
                Vendedor fundador
              </p>
              <p className="mt-2 text-2xl font-semibold leading-snug">
                Tu negocio merece llegar más lejos.
              </p>
              <p className="mt-4 border-t border-cloud pt-4 text-[14px] text-steel">
                {appName} · Iquitos, Perú
              </p>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="beneficios" className="mx-auto max-w-9xl px-4 pt-16 sm:px-6">
        <h2 id="beneficios" className="text-[28px] font-semibold leading-tight">
          Lo que recibe un vendedor fundador
        </h2>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {BENEFITS.map(([Icon, title, text]) => (
            <li key={title} className="rounded-card border border-cloud bg-snow p-6">
              <span className="flex size-11 items-center justify-center rounded-input bg-lime-wash text-forest">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <p className="mt-4 text-lg font-semibold">{title}</p>
              <p className="mt-1 text-steel">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="negocios" className="mx-auto max-w-9xl px-4 pt-16 sm:px-6">
        <h2 id="negocios" className="text-[28px] font-semibold leading-tight">
          Los negocios que buscamos primero
        </h2>
        <p className="mt-2 max-w-2xl text-steel">
          Empezamos con pocas categorías para cuidar la calidad: buenos productos, stock disponible
          y comerciantes que respondan a sus clientes.
        </p>
        <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {CATEGORIES.map(([Icon, name]) => (
            <li
              key={name}
              className="flex flex-col items-center gap-3 rounded-card border border-cloud bg-snow px-3 py-7 text-center"
            >
              <Icon className="size-7 text-forest" aria-hidden="true" />
              <span className="font-medium">{name}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="etapas" className="mx-auto max-w-9xl px-4 pt-16 sm:px-6">
        <h2 id="etapas" className="text-[28px] font-semibold leading-tight">
          Así empiezas
        </h2>
        <ol className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(([title, text], i) => (
            <li key={title} className="border-t-2 border-forest pt-4">
              <p className="flex size-9 items-center justify-center rounded-full bg-forest font-semibold text-snow">
                {i + 1}
              </p>
              <p className="mt-3 text-lg font-semibold">{title}</p>
              <p className="mt-1 text-steel">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="cierre" className="mx-auto max-w-9xl px-4 pt-16 sm:px-6">
        <div className="rounded-panel border border-lime bg-lime-wash px-6 py-12 text-center">
          <h2 id="cierre" className="text-[28px] font-semibold leading-tight sm:text-[36px]">
            Sé parte de {appName} desde el comienzo
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-steel">
            Publicas tus productos con sus precios y tus clientes te escriben por WhatsApp.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {joinButton}
            {contactHref ? (
              <a
                href={contactHref}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClasses('secondary', 'md', 'min-h-12 px-6 text-[16px]')}
              >
                Tengo una pregunta
              </a>
            ) : null}
          </div>
        </div>
      </section>
    </>
  );
}
