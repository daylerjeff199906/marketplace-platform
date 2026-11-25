import type { Metadata } from 'next';
import Link from 'next/link';
import type { CategoryNodeDto } from '@marketplace/contracts';
import { Alert, EmptyState } from '@marketplace/ui';
import { serverApi } from '../../lib/api';

export const metadata: Metadata = { title: 'Categorías' };

function Count({ n }: { n: number | undefined }) {
  return (
    <span className="text-[13px] text-fog">{n === 1 ? '1 producto' : `${n ?? 0} productos`}</span>
  );
}

export default async function CategoriesPage() {
  let tree: CategoryNodeDto[] = [];
  let failed = false;
  try {
    tree = await (await serverApi()).public.categories(true);
  } catch {
    failed = true;
  }
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6">
      <h1 className="text-[32px] font-semibold leading-tight">Categorías</h1>
      <p className="mt-1 mb-8 text-steel">
        Los conteos incluyen solo productos con ofertas activas y stock.
      </p>
      {failed ? (
        <Alert tone="err" title="No pudimos cargar las categorías">
          Intenta recargar la página en unos minutos.
        </Alert>
      ) : tree.length === 0 ? (
        <EmptyState
          title="Aún no hay categorías"
          description="Las categorías aparecerán cuando la plataforma las configure."
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tree.map((c) => (
            <li key={c.id} className="rounded-[12px] border border-cloud bg-snow p-6">
              <Link href={`/categoria/${c.slug}`} className="text-xl font-semibold hover:underline">
                {c.name}
              </Link>
              <p>
                <Count n={c.visibleProducts} />
              </p>
              {c.children.length > 0 ? (
                <ul className="mt-4 space-y-1.5">
                  {c.children.map((child) => (
                    <li key={child.id} className="flex items-baseline justify-between gap-3">
                      <Link
                        href={`/categoria/${child.slug}`}
                        className="text-steel hover:text-obsidian hover:underline"
                      >
                        {child.name}
                      </Link>
                      <Count n={child.visibleProducts} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
