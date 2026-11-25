import Link from 'next/link';
import { buttonClasses } from '@marketplace/ui';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-[560px] px-4 py-24 text-center">
      <p className="text-[13px] text-fog">Error 404</p>
      <h1 className="mt-2 text-[32px] font-semibold">No encontramos esta página</h1>
      <p className="mt-2 text-steel">
        Puede que el enlace haya cambiado o que la tienda ya no esté disponible.
      </p>
      <Link href="/" className={buttonClasses('primary', 'md', 'mt-6')}>
        Ir al inicio
      </Link>
    </div>
  );
}
