'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, createApiClient, newIdempotencyKey } from '@marketplace/api-client';
import {
  CATALOG_LIMITS,
  describeAttributes,
  formatMinor,
  parseSolesToMinor,
  type ListingDto,
  type ProductDto,
  type ProductSearchItemDto,
  type WarehouseDto,
} from '@marketplace/contracts';
import {
  Alert,
  Button,
  EmptyState,
  ProductStatusBadge,
  SelectField,
  TextField,
  TextareaField,
  buttonClasses,
} from '@marketplace/ui';
import { fieldError, toApiError } from '../lib/client';
import { MediaManager } from './media-manager';
import { VariantEditor } from './variant-editor';

const STEPS = [
  'Producto',
  'Variantes e imágenes',
  'Precio y SKU',
  'Inventario',
  'Revisar y publicar',
] as const;

type Mode = 'new' | 'existing';

export function ProductWizard({
  categories,
  brands,
  warehouses,
  initialProduct,
  initialListings,
  directPublish = false,
  catalogMode = false,
}: {
  categories: { id: string; label: string }[];
  brands: { id: string; name: string }[];
  warehouses: WarehouseDto[];
  initialProduct: ProductDto | null;
  initialListings: ListingDto[];
  /** Sin moderación: «Publicar» deja el producto visible de inmediato. */
  directPublish?: boolean;
  /** Modo vitrina: el stock es opcional y no condiciona que el producto se vea. */
  catalogMode?: boolean;
}) {
  const api = createApiClient({ app: 'seller' });
  const activeWarehouses = warehouses.filter((w) => w.isActive);

  const [mode, setMode] = useState<Mode>(
    initialProduct && !initialProduct.editable ? 'existing' : 'new',
  );
  const [product, setProduct] = useState<ProductDto | null>(initialProduct);
  const [listings, setListings] = useState<Record<string, ListingDto>>(
    Object.fromEntries(initialListings.map((l) => [l.variantId, l])),
  );
  // Reanudar: sin ficha -> paso 1; con ficha -> variantes/imágenes; con ofertas ya creadas -> precio y SKU.
  const [step, setStep] = useState(() =>
    !initialProduct ? 0 : initialListings.length > 0 ? 2 : 1,
  );
  const [chosen, setChosen] = useState<Set<string>>(
    () => new Set(initialListings.map((l) => l.variantId)),
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState<string[] | null>(null);

  // Claves de idempotencia estables por intención: un reintento tras un corte de red no duplica nada.
  const productKey = useRef(newIdempotencyKey());
  const listingKeys = useRef(new Map<string, string>());
  const stockKeys = useRef(new Map<string, string>());
  const keyFor = (map: typeof listingKeys, id: string) => {
    if (!map.current.has(id)) map.current.set(id, newIdempotencyKey());
    return map.current.get(id)!;
  };

  async function run(action: () => Promise<void>) {
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(toApiError(e));
    } finally {
      setPending(false);
    }
  }

  const ownProduct = product?.editable === true;
  const variantsToOffer = (product?.variants ?? []).filter(
    (v) => v.isActive && (ownProduct || chosen.has(v.id) || listings[v.id]),
  );

  /* ---------------- Paso 1: ficha ---------------- */
  function saveProduct(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const body = {
      name: String(d.get('name') ?? '').trim(),
      description: String(d.get('description') ?? '').trim(),
      categoryId: String(d.get('categoryId') ?? ''),
      brandId: String(d.get('brandId') ?? '') || null,
    };
    void run(async () => {
      const saved =
        product && ownProduct
          ? await api.seller.updateProduct(product.id, { ...body, version: product.version })
          : await api.seller.createProduct(body, productKey.current);
      setProduct(saved);
      setStep(1);
    });
  }

  /* ---------------- Paso 3: precio y SKU ---------------- */
  function saveListings(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    void run(async () => {
      const next = { ...listings };
      for (const v of variantsToOffer) {
        const sku = String(d.get(`sku-${v.id}`) ?? '').trim();
        const price = parseSolesToMinor(String(d.get(`price-${v.id}`) ?? ''));
        if (!price) {
          throw new ApiError(
            400,
            'VALIDATION_FAILED',
            'Revisa los precios: usa un importe válido (por ejemplo 59,90).',
            {
              fields: { [`price-${v.id}`]: ['Importe no válido'] },
            },
          );
        }
        const existing = next[v.id];
        if (existing) {
          if (existing.priceMinor !== price || existing.sellerSku !== sku) {
            next[v.id] = await api.seller.updateListing(existing.id, {
              priceMinor: price,
              ...(existing.sellerSku !== sku ? { sellerSku: sku } : {}),
              version: existing.version,
            });
          }
        } else {
          next[v.id] = await api.seller.createListing(
            { variantId: v.id, sellerSku: sku, priceMinor: price },
            keyFor(listingKeys, v.id),
          );
          setListings({ ...next });
        }
      }
      setListings(next);
      setStep(3);
    });
  }

  /* ---------------- Paso 4: inventario ---------------- */
  function saveStock(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const warehouseId = String(d.get('warehouseId') ?? '');
    void run(async () => {
      const next = { ...listings };
      for (const v of variantsToOffer) {
        const listing = next[v.id];
        const qty = Number(d.get(`qty-${v.id}`) ?? 0);
        if (!listing || !Number.isInteger(qty) || qty <= 0) continue;
        await api.seller.adjustStock(
          { listingId: listing.id, warehouseId, type: 'RECEIPT', quantity: qty },
          keyFor(stockKeys, `${listing.id}:${warehouseId}:${qty}`),
        );
        // Releer la oferta: el resumen del paso 5 debe mostrar el stock real, no el anterior.
        next[v.id] = await api.seller.listing(listing.id);
      }
      setListings(next);
      setStep(4);
    });
  }

  /* ---------------- Paso 5: enviar ---------------- */
  function submitAll() {
    void run(async () => {
      const notes: string[] = [];
      let current = product!;
      if (ownProduct && (current.status === 'DRAFT' || current.status === 'REJECTED')) {
        current = await api.seller.submitProduct(current.id);
        setProduct(current);
        notes.push(
          directPublish
            ? 'La ficha del producto quedó publicada.'
            : 'La ficha del producto se envió a moderación.',
        );
      }
      const next = { ...listings };
      for (const v of variantsToOffer) {
        const l = next[v.id];
        if (l && (l.status === 'DRAFT' || l.status === 'REJECTED')) {
          next[v.id] = await api.seller.listingAction(l.id, 'submit');
          notes.push(
            directPublish
              ? `El precio de ${l.sellerSku} quedó publicado.`
              : `La oferta ${l.sellerSku} se envió a moderación.`,
          );
        }
      }
      setListings(next);
      setDone(notes.length ? notes : ['No había nada pendiente de enviar.']);
    });
  }

  const header = (
    <ol aria-label="Pasos de la publicación" className="mb-8 flex flex-wrap gap-2">
      {STEPS.map((label, i) => (
        <li
          key={label}
          aria-current={i === step ? 'step' : undefined}
          className={`flex items-center gap-2 rounded-badge border px-3 py-1.5 text-[13px] ${i === step ? 'border-obsidian bg-obsidian text-snow' : 'border-cloud bg-snow text-steel'}`}
        >
          <span className="font-medium">{i + 1}</span>
          {label}
        </li>
      ))}
    </ol>
  );

  if (done) {
    return (
      <div className="space-y-4">
        <Alert tone="ok" title={directPublish ? 'Producto publicado' : 'Publicación enviada'}>
          <ul className="list-disc pl-5">
            {done.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <p className="mt-2">
            {directPublish
              ? 'Ya se muestra en la tienda con su precio y el botón para pedirlo por WhatsApp.'
              : 'Te avisaremos por correo cuando la plataforma la revise. Será visible en la tienda cuando esté aprobada y tenga stock.'}
          </p>
        </Alert>
        <div className="flex gap-3">
          <Link href="/products" className={buttonClasses('primary')}>
            Ir a mis publicaciones
          </Link>
          <button
            type="button"
            className={buttonClasses('secondary')}
            onClick={() => window.location.assign('/products/new')}
          >
            Crear otra
          </button>
        </div>
      </div>
    );
  }

  const errorAlert = error ? (
    <Alert
      tone="err"
      title={error.status === 409 ? 'No se pudo continuar' : 'Revisa los datos'}
      className="mb-4"
    >
      {error.message}
    </Alert>
  ) : null;

  return (
    <div>
      {header}
      <div aria-live="polite">{errorAlert}</div>

      {step === 0 ? (
        <section aria-labelledby="paso-producto" className="space-y-5">
          <h2 id="paso-producto" className="text-xl font-semibold">
            ¿Qué vas a vender?
          </h2>
          {!initialProduct ? (
            <div role="radiogroup" aria-label="Origen de la ficha" className="flex flex-wrap gap-2">
              {(
                [
                  ['new', 'Crear una ficha nueva'],
                  ['existing', 'Usar una ficha existente del catálogo'],
                ] as [Mode, string][]
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  onClick={() => {
                    setMode(m);
                    setError(null);
                  }}
                  className={buttonClasses(mode === m ? 'primary' : 'secondary', 'sm')}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}

          {mode === 'new' ? (
            <form noValidate onSubmit={saveProduct} className="space-y-4">
              <TextField
                label="Nombre del producto"
                name="name"
                required
                minLength={3}
                maxLength={160}
                defaultValue={product?.name ?? ''}
                error={fieldError(error, 'name')}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <SelectField
                  label="Categoría"
                  name="categoryId"
                  required
                  defaultValue={product?.category.id ?? ''}
                  error={fieldError(error, 'categoryId')}
                >
                  <option value="">Selecciona una categoría</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  label="Marca (opcional)"
                  name="brandId"
                  defaultValue={product?.brand?.id ?? ''}
                >
                  <option value="">Sin marca</option>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </SelectField>
              </div>
              <TextareaField
                label="Descripción"
                name="description"
                required
                minLength={10}
                maxLength={5000}
                rows={6}
                defaultValue={product?.description ?? ''}
                hint={
                  directPublish
                    ? 'Describe materiales, medidas, contenido de la caja y garantías.'
                    : 'Describe materiales, medidas, contenido de la caja y garantías. La plataforma la revisa antes de publicarla.'
                }
                error={fieldError(error, 'description')}
              />
              <div className="flex justify-end">
                <Button type="submit" loading={pending}>
                  Guardar y continuar
                </Button>
              </div>
            </form>
          ) : (
            <ExistingProductPicker
              onPick={(id) =>
                void run(async () => {
                  setProduct(await api.seller.product(id));
                  setChosen(new Set());
                  setStep(1);
                })
              }
              pending={pending}
            />
          )}
        </section>
      ) : null}

      {step === 1 && product ? (
        <section aria-labelledby="paso-variantes" className="space-y-6">
          <div>
            <h2 id="paso-variantes" className="text-xl font-semibold">
              {ownProduct ? 'Variantes e imágenes' : 'Elige las variantes que ofrecerás'}
            </h2>
            <p className="mt-1 flex items-center gap-2 text-steel">
              {product.name} <ProductStatusBadge status={product.status} />
            </p>
          </div>

          {ownProduct ? (
            <>
              <VariantEditor product={product} onChange={setProduct} />
              <MediaManager product={product} onChange={setProduct} />
            </>
          ) : (
            <fieldset className="space-y-2">
              <legend className="sr-only">Variantes disponibles</legend>
              {product.variants.filter((v) => v.isActive).length === 0 ? (
                <EmptyState title="Esta ficha no tiene variantes activas" />
              ) : (
                product.variants
                  .filter((v) => v.isActive)
                  .map((v) => (
                    <label
                      key={v.id}
                      className="flex min-h-11 items-center gap-3 rounded-input border border-cloud bg-snow px-4 py-2"
                    >
                      <input
                        type="checkbox"
                        className="size-5 accent-obsidian"
                        checked={chosen.has(v.id) || Boolean(listings[v.id])}
                        disabled={Boolean(listings[v.id])}
                        onChange={(e) => {
                          const next = new Set(chosen);
                          if (e.target.checked) next.add(v.id);
                          else next.delete(v.id);
                          setChosen(next);
                        }}
                      />
                      <span>{describeAttributes(v.attributes)}</span>
                      {listings[v.id] ? (
                        <span className="text-[13px] text-fog">(ya tienes una oferta)</span>
                      ) : null}
                    </label>
                  ))
              )}
            </fieldset>
          )}

          <div className="flex flex-wrap justify-between gap-3">
            <Button variant="secondary" onClick={() => setStep(0)} disabled={pending}>
              Volver
            </Button>
            <Button
              onClick={() => setStep(2)}
              disabled={
                ownProduct
                  ? product.variants.filter((v) => v.isActive).length === 0 ||
                    product.media.length === 0
                  : variantsToOffer.length === 0
              }
            >
              Continuar
            </Button>
          </div>
          {ownProduct && (product.variants.length === 0 || product.media.length === 0) ? (
            <p className="text-[13px] text-fog">
              Para continuar agrega al menos una variante (o «producto sin variantes») y una imagen
              (máx. {CATALOG_LIMITS.maxImagesPerProduct}, 5 MB, JPEG/PNG/WebP).
            </p>
          ) : null}
        </section>
      ) : null}

      {step === 2 && product ? (
        <form noValidate onSubmit={saveListings} className="space-y-5">
          <div>
            <h2 className="text-xl font-semibold">Precio y SKU</h2>
            <p className="mt-1 text-steel">
              El SKU es tu código interno (único en tu comercio). Los precios son en soles (PEN),
              con IGV incluido si corresponde.
            </p>
          </div>
          {variantsToOffer.map((v) => {
            const l = listings[v.id];
            return (
              <fieldset key={v.id} className="rounded-panel border border-cloud bg-snow p-4">
                <legend className="px-1 text-sm font-medium">
                  {describeAttributes(v.attributes)}
                </legend>
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    label="SKU"
                    name={`sku-${v.id}`}
                    required
                    maxLength={40}
                    defaultValue={l?.sellerSku ?? ''}
                    disabled={l ? l.status !== 'DRAFT' && l.status !== 'REJECTED' : false}
                    error={fieldError(error, 'sellerSku')}
                  />
                  <TextField
                    label="Precio (S/)"
                    name={`price-${v.id}`}
                    required
                    inputMode="decimal"
                    placeholder="59,90"
                    defaultValue={
                      l ? (Number(l.priceMinor) / 100).toFixed(2).replace('.', ',') : ''
                    }
                    hint={l ? `Actual: ${formatMinor(l.priceMinor)}` : undefined}
                    error={fieldError(error, `price-${v.id}`)}
                  />
                </div>
              </fieldset>
            );
          })}
          <div className="flex flex-wrap justify-between gap-3">
            <Button variant="secondary" onClick={() => setStep(1)} disabled={pending}>
              Volver
            </Button>
            <Button type="submit" loading={pending}>
              Guardar y continuar
            </Button>
          </div>
        </form>
      ) : null}

      {step === 3 && product ? (
        <form noValidate onSubmit={saveStock} className="space-y-5">
          <div>
            <h2 className="text-xl font-semibold">Inventario inicial</h2>
            <p className="mt-1 text-steel">
              {catalogMode
                ? 'Opcional: tu producto se muestra en la tienda aunque no cargues stock. Puedes llevar el inventario más adelante.'
                : 'Opcional ahora: sin stock tu oferta no será visible en la tienda. Puedes cargarlo luego en Inventario.'}
            </p>
          </div>
          {activeWarehouses.length === 0 ? (
            <Alert tone="warn" title="Aún no tienes almacenes">
              Crea un almacén en{' '}
              <Link href="/warehouses" className="underline">
                Almacenes
              </Link>{' '}
              y vuelve aquí; o salta este paso.
            </Alert>
          ) : (
            <>
              <SelectField label="Almacén" name="warehouseId" required>
                {activeWarehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </SelectField>
              {variantsToOffer.map((v) => (
                <TextField
                  key={v.id}
                  label={`Unidades — ${describeAttributes(v.attributes)} (SKU ${listings[v.id]?.sellerSku ?? '—'})`}
                  name={`qty-${v.id}`}
                  type="number"
                  min={0}
                  step={1}
                  defaultValue={0}
                />
              ))}
            </>
          )}
          <div className="flex flex-wrap justify-between gap-3">
            <Button variant="secondary" onClick={() => setStep(2)} disabled={pending}>
              Volver
            </Button>
            {activeWarehouses.length === 0 ? (
              <Button onClick={() => setStep(4)}>Saltar este paso</Button>
            ) : (
              <Button type="submit" loading={pending}>
                Guardar y continuar
              </Button>
            )}
          </div>
        </form>
      ) : null}

      {step === 4 && product ? (
        <section aria-labelledby="paso-revisar" className="space-y-5">
          <h2 id="paso-revisar" className="text-xl font-semibold">
            {directPublish ? 'Revisa y publica' : 'Revisa y envía a moderación'}
          </h2>
          <dl className="divide-y divide-cloud rounded-panel border border-cloud bg-snow">
            <Row
              label="Ficha"
              value={
                <span className="flex items-center gap-2">
                  {product.name} <ProductStatusBadge status={product.status} />
                </span>
              }
            />
            <Row label="Categoría" value={product.category.name} />
            <Row label="Imágenes" value={String(product.media.length)} />
            {variantsToOffer.map((v) => (
              <Row
                key={v.id}
                label={describeAttributes(v.attributes)}
                value={
                  listings[v.id]
                    ? `SKU ${listings[v.id]!.sellerSku} · ${formatMinor(listings[v.id]!.priceMinor)}${catalogMode ? '' : ` · ${listings[v.id]!.stock.available} unidades`}`
                    : 'Sin oferta creada (vuelve al paso 3)'
                }
              />
            ))}
          </dl>
          <Alert tone="info">
            {directPublish
              ? 'Al publicar, tu producto se muestra de inmediato en la tienda. Puedes pausarlo o cambiar su precio cuando quieras.'
              : 'La plataforma revisa la ficha y cada oferta. Mientras no estén aprobadas no se muestran a compradores. Un comercio suspendido no puede enviar publicaciones.'}
          </Alert>
          <div className="flex flex-wrap justify-between gap-3">
            <Button variant="secondary" onClick={() => setStep(3)} disabled={pending}>
              Volver
            </Button>
            <Button
              onClick={submitAll}
              loading={pending}
              disabled={variantsToOffer.some((v) => !listings[v.id])}
            >
              {directPublish ? 'Publicar ahora' : 'Enviar a moderación'}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid gap-1 px-4 py-3 sm:grid-cols-[200px_1fr]">
      <dt className="text-[13px] text-fog">{label}</dt>
      <dd className="break-words">{value}</dd>
    </div>
  );
}

function ExistingProductPicker({
  onPick,
  pending,
}: {
  onPick: (id: string) => void;
  pending: boolean;
}) {
  const api = createApiClient({ app: 'seller' });
  const [q, setQ] = useState('');
  const [results, setResults] = useState<ProductSearchItemDto[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    if (q.trim().length < 2) {
      setResults(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        setResults(await api.seller.searchProducts(q.trim()));
        setError(null);
      } catch (e) {
        if (!controller.signal.aborted) setError(toApiError(e));
      }
    }, 300);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  return (
    <div className="space-y-4">
      <TextField
        label="Buscar en el catálogo"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Nombre o marca del producto"
        hint="Solo aparecen fichas ya aprobadas. Crearás tu propia oferta (precio, SKU y stock) sobre ellas."
      />
      {error ? <Alert tone="err">{error.message}</Alert> : null}
      {results && results.length === 0 ? (
        <EmptyState
          title="No encontramos fichas con ese nombre"
          description="Prueba con otros términos o crea una ficha nueva."
        />
      ) : null}
      {results?.length ? (
        <ul className="divide-y divide-cloud rounded-panel border border-cloud bg-snow">
          {results.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <span>
                <span className="block font-medium">{p.name}</span>
                <span className="block text-[13px] text-fog">
                  {[p.brand, p.category].filter(Boolean).join(' · ')} · {p.variants.length}{' '}
                  {p.variants.length === 1 ? 'variante' : 'variantes'}
                </span>
              </span>
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => onPick(p.id)}>
                Usar esta ficha
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
