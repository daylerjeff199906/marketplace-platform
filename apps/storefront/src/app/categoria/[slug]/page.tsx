import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CatalogListing } from '../../../components/catalog-listing';
import { getConfig, serverApi } from '../../../lib/api';
import { findCategoryPath, listingParams } from '../../../lib/catalog';
import { shareMetadata } from '../../../lib/share';

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function load(slug: string) {
  const tree = await (await serverApi()).public.categories(true).catch(() => []);
  return findCategoryPath(tree, slug);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const path = await load(slug);
  const current = path?.at(-1);
  if (!current) return { title: 'Categoría' };
  const appName = (await getConfig())?.appName ?? 'AquíYa';
  return shareMetadata({
    appName,
    title: current.name,
    description: `Productos de ${current.name} de negocios locales en ${appName}.`,
    path: `/categoria/${slug}`,
  });
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const path = await load(slug);
  if (!path) notFound();
  const current = path.at(-1)!;
  const listing = listingParams(await searchParams);

  return (
    <div className="mx-auto max-w-9xl px-4 py-10 sm:px-6">
      <nav aria-label="Migas de pan" className="mb-3 text-[13px] text-fog">
        <ol className="flex flex-wrap items-center gap-1">
          <li>
            <Link href="/categorias" className="hover:text-obsidian hover:underline">
              Categorías
            </Link>
          </li>
          {path.map((c, i) => (
            <li key={c.id} className="flex items-center gap-1">
              <span aria-hidden="true">/</span>
              {i === path.length - 1 ? (
                <span aria-current="page">{c.name}</span>
              ) : (
                <Link href={`/categoria/${c.slug}`} className="hover:text-obsidian hover:underline">
                  {c.name}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <h1 className="text-[32px] font-semibold leading-tight">{current.name}</h1>
      {current.children.length > 0 ? (
        <ul className="mt-4 flex flex-wrap gap-2">
          {current.children.map((c) => (
            <li key={c.id}>
              <Link
                href={`/categoria/${c.slug}`}
                className="inline-flex rounded-button border border-cloud bg-snow px-4 py-2 text-[14px] hover:bg-paper"
              >
                {c.name} <span className="ml-2 text-fog">{c.visibleProducts ?? 0}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-8">
        <CatalogListing
          basePath={`/categoria/${slug}`}
          params={listing}
          fixed={{ category: slug }}
        />
      </div>
    </div>
  );
}
