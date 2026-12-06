'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Barcode,
  Boxes,
  Check,
  CircleCheck,
  FilePlus2,
  FolderTree,
  Images,
  Info,
  LibraryBig,
  Package,
  Plus,
  Rocket,
  Search,
  Tag,
  Warehouse,
} from 'lucide-react';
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
  SectionHeading,
  SelectField,
  TextField,
  TextareaField,
  buttonClasses,
} from '@marketplace/ui';
import { fieldError, toApiError } from '../lib/client';
import { MediaManager } from './media-manager';
import { VariantEditor } from './variant-editor';

const STEPS = [
  { label: 'Producto', hint: 'Nombre y descripción', icon: Package },
  { label: 'Variantes e imágenes', hint: 'Opciones y fotos', icon: Images },
  { label: 'Precio y SKU', hint: 'Cuánto cobras', icon: Tag },
  { label: 'Inventario', hint: 'Unidades en stock', icon: Warehouse },
  { label: 'Revisar y publicar', hint: 'Último vistazo', icon: Rocket },
] as const;

type Mode = 'new' | 'existing';

const ORIGINS = [
  {
    mode: 'new' as Mode,
    title: 'Crear un producto nuevo',
    text: 'Lo describes tú desde cero: nombre, categoría y descripción.',
    icon: FilePlus2,
  },
  {
    mode: 'existing' as Mode,
    title: 'Usar uno del catálogo',
    text: 'Si otro negocio ya lo registró y fue aprobado, solo agregas tu precio y stock.',
    icon: LibraryBig,
  },
];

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
    <nav aria-label="Pasos para publicar tu producto" className="mb-8">
      <ol className="flex items-start gap-2 sm:gap-3">
        {STEPS.map((s, i) => {
          const state = i < step ? 'done' : i === step ? 'current' : 'todo';
          const Icon = s.icon;
          return (
            <li
              key={s.label}
              aria-current={state === 'current' ? 'step' : undefined}
              className="flex min-w-0 flex-1 flex-col gap-2"
            >
              <span
                aria-hidden="true"
                className={`h-1 rounded-pill ${state === 'todo' ? 'bg-cloud' : 'bg-lime'}`}
              />
              <span className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`flex size-8 shrink-0 items-center justify-center rounded-pill border ${
                    state === 'done'
                      ? 'border-lime bg-lime text-obsidian'
                      : state === 'current'
                        ? 'border-forest bg-forest text-snow'
                        : 'border-cloud bg-snow text-fog'
                  }`}
                >
                  {state === 'done' ? <Check className="size-4" /> : <Icon className="size-4" />}
                </span>
                <span className="hidden min-w-0 md:block">
                  <span
                    className={`block truncate text-[13px] font-medium ${state === 'todo' ? 'text-steel' : 'text-obsidian'}`}
                  >
                    {s.label}
                  </span>
                  <span className="block truncate text-[12px] text-fog">{s.hint}</span>
                </span>
                <span className="sr-only">
                  Paso {i + 1}: {s.label}
                  {state === 'done' ? ' (completado)' : state === 'current' ? ' (actual)' : ''}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
      <p aria-hidden="true" className="mt-3 text-[13px] text-steel md:hidden">
        Paso {step + 1} de {STEPS.length}: <span className="font-medium">{STEPS[step]!.label}</span>
      </p>
    </nav>
  );

  if (done) {
    return (
      <div className="space-y-4">
        <Alert
          tone="ok"
          title={
            directPublish ? 'Tu producto ya está publicado' : 'Enviamos tu producto a revisión'
          }
        >
          <ul className="list-disc pl-5">
            {done.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <p className="mt-2">
            {directPublish
              ? 'Ya se muestra en la tienda con su precio y el botón para pedirlo por WhatsApp.'
              : 'Te avisaremos por correo cuando la plataforma lo revise. Será visible en la tienda cuando esté aprobado y tenga stock.'}
          </p>
        </Alert>
        <div className="flex flex-wrap gap-3">
          <Link href="/products" className={buttonClasses('primary', 'md', 'gap-2')}>
            <CircleCheck className="size-4" aria-hidden="true" />
            Ir a mis productos
          </Link>
          <button
            type="button"
            className={buttonClasses('secondary', 'md', 'gap-2')}
            onClick={() => window.location.assign('/products/new')}
          >
            <Plus className="size-4" aria-hidden="true" />
            Crear otro producto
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

  const back = (to: number) => (
    <Button variant="secondary" onClick={() => setStep(to)} disabled={pending}>
      <ArrowLeft className="size-4" aria-hidden="true" />
      Volver
    </Button>
  );
  const footerClasses = 'flex flex-wrap justify-between gap-3 border-t border-cloud pt-5';
  const activeVariants = (product?.variants ?? []).filter((v) => v.isActive);

  return (
    <div>
      {header}
      <div aria-live="polite">{errorAlert}</div>

      {step === 0 ? (
        <section aria-labelledby="paso-producto" className="space-y-6">
          <SectionHeading
            id="paso-producto"
            icon={<Package />}
            title="¿Qué vas a vender?"
            description="Empieza por lo básico: un buen nombre y la categoría correcta ayudan a que los compradores encuentren tu producto."
          />
          {!initialProduct ? (
            <div
              role="radiogroup"
              aria-label="Origen de la ficha"
              className="grid gap-3 sm:grid-cols-2"
            >
              {ORIGINS.map(({ mode: m, title, text, icon: Icon }) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  onClick={() => {
                    setMode(m);
                    setError(null);
                  }}
                  className={`flex items-start gap-3 rounded-panel border p-4 text-left transition-colors ${
                    mode === m
                      ? 'border-forest bg-lime-wash'
                      : 'border-cloud bg-snow hover:border-mist'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`flex size-9 shrink-0 items-center justify-center rounded-button ${mode === m ? 'bg-forest text-snow' : 'bg-paper text-steel'}`}
                  >
                    <Icon className="size-[18px]" />
                  </span>
                  <span>
                    <span className="block font-medium">{title}</span>
                    <span className="block text-[13px] text-steel">{text}</span>
                  </span>
                </button>
              ))}
            </div>
          ) : null}

          {mode === 'new' ? (
            <form noValidate onSubmit={saveProduct} className="space-y-5">
              <TextField
                label="Nombre del producto"
                name="name"
                required
                minLength={3}
                maxLength={160}
                leading={<Package />}
                placeholder="Ej.: Mochila urbana impermeable 20 L"
                hint="Incluye lo que más busca la gente: tipo de producto, marca o su característica principal."
                defaultValue={product?.name ?? ''}
                error={fieldError(error, 'name')}
              />
              <div className="grid gap-5 sm:grid-cols-2">
                <SelectField
                  label="Categoría"
                  name="categoryId"
                  required
                  leading={<FolderTree />}
                  hint="Elige la más específica; así aparecerá en las búsquedas correctas."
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
                  leading={<BadgeCheck />}
                  hint="Déjalo en «Sin marca» si es un producto artesanal o genérico."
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
                placeholder="Materiales, medidas, contenido de la caja, cuidados y garantía…"
                defaultValue={product?.description ?? ''}
                hint={
                  directPublish
                    ? 'Cuéntale al comprador lo que necesita saber: materiales, medidas, qué incluye y garantías.'
                    : 'Cuéntale al comprador lo que necesita saber: materiales, medidas, qué incluye y garantías. La plataforma la revisa antes de publicarla.'
                }
                error={fieldError(error, 'description')}
              />
              <div className="flex justify-end border-t border-cloud pt-5">
                <Button type="submit" loading={pending}>
                  Guardar y continuar
                  <ArrowRight className="size-4" aria-hidden="true" />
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
          <div className="space-y-3">
            <SectionHeading
              id="paso-variantes"
              icon={<Images />}
              title={ownProduct ? 'Variantes e imágenes' : 'Elige las variantes que ofrecerás'}
              description={
                ownProduct
                  ? 'Define las opciones de tu producto (talla, color…) y sube fotos claras. La primera imagen será la principal.'
                  : 'Marca las variantes de esta ficha que vas a vender. En el siguiente paso fijas tu precio y tu SKU.'
              }
            />
            <p className="flex items-center gap-2 pl-[52px] text-steel">
              <span className="font-medium text-obsidian">{product.name}</span>
              <ProductStatusBadge status={product.status} />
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
              {activeVariants.length === 0 ? (
                <EmptyState title="Esta ficha no tiene variantes activas" />
              ) : (
                activeVariants.map((v) => (
                  <label
                    key={v.id}
                    className="flex min-h-11 cursor-pointer items-center gap-3 rounded-input border border-cloud bg-snow px-4 py-2 has-[:checked]:border-forest has-[:checked]:bg-lime-wash"
                  >
                    <input
                      type="checkbox"
                      className="size-5 accent-forest"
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

          {ownProduct ? (
            <ul
              aria-label="Requisitos para continuar"
              className="flex flex-wrap gap-x-6 gap-y-1 text-[13px]"
            >
              {(
                [
                  [activeVariants.length > 0, 'Al menos una variante (o «Producto sin variantes»)'],
                  [
                    product.media.length > 0,
                    `Al menos una imagen (hasta ${CATALOG_LIMITS.maxImagesPerProduct}, máx. 5 MB, JPEG, PNG o WebP)`,
                  ],
                ] as [boolean, string][]
              ).map(([ok, text]) => (
                <li
                  key={text}
                  className={`flex items-center gap-1.5 ${ok ? 'text-ok-fg' : 'text-fog'}`}
                >
                  {ok ? (
                    <CircleCheck className="size-4" aria-hidden="true" />
                  ) : (
                    <Info className="size-4" aria-hidden="true" />
                  )}
                  {text}
                  <span className="sr-only">{ok ? ' (listo)' : ' (pendiente)'}</span>
                </li>
              ))}
            </ul>
          ) : null}

          <div className={footerClasses}>
            {back(0)}
            <Button
              onClick={() => setStep(2)}
              disabled={
                ownProduct
                  ? activeVariants.length === 0 || product.media.length === 0
                  : variantsToOffer.length === 0
              }
            >
              Continuar
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </section>
      ) : null}

      {step === 2 && product ? (
        <form noValidate onSubmit={saveListings} className="space-y-6">
          <SectionHeading
            icon={<Tag />}
            title="Precio y SKU"
            description="Fija cuánto cobrarás por cada variante. El SKU es tu código interno para ubicarla (no se repite en tu negocio). Los precios son en soles (S/), con IGV incluido si corresponde."
          />
          {variantsToOffer.map((v) => {
            const l = listings[v.id];
            return (
              <fieldset key={v.id} className="rounded-panel border border-cloud bg-snow p-4 sm:p-5">
                <legend className="px-1 text-sm font-medium">
                  {describeAttributes(v.attributes)}
                </legend>
                <div className="grid gap-5 sm:grid-cols-2">
                  <TextField
                    label="SKU"
                    name={`sku-${v.id}`}
                    required
                    maxLength={40}
                    leading={<Barcode />}
                    placeholder="Ej.: MOC-AZUL-M"
                    hint="Una combinación corta de letras y números que solo tú usas."
                    defaultValue={l?.sellerSku ?? ''}
                    disabled={l ? l.status !== 'DRAFT' && l.status !== 'REJECTED' : false}
                    error={fieldError(error, 'sellerSku')}
                  />
                  <TextField
                    label="Precio de venta"
                    name={`price-${v.id}`}
                    required
                    inputMode="decimal"
                    leading="S/"
                    placeholder="59,90"
                    defaultValue={
                      l ? (Number(l.priceMinor) / 100).toFixed(2).replace('.', ',') : ''
                    }
                    hint={
                      l
                        ? `Precio actual: ${formatMinor(l.priceMinor)}`
                        : 'Lo que paga el comprador, en soles.'
                    }
                    error={fieldError(error, `price-${v.id}`)}
                  />
                </div>
              </fieldset>
            );
          })}
          <div className={footerClasses}>
            {back(1)}
            <Button type="submit" loading={pending}>
              Guardar y continuar
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </form>
      ) : null}

      {step === 3 && product ? (
        <form noValidate onSubmit={saveStock} className="space-y-6">
          <SectionHeading
            icon={<Warehouse />}
            title="Inventario inicial"
            description={
              catalogMode
                ? 'Es opcional: tu producto se muestra en la tienda aunque no cargues stock. Puedes llevar el inventario más adelante.'
                : 'Indica cuántas unidades tienes. Sin stock tu producto no se verá en la tienda; también puedes cargarlo después en Inventario.'
            }
          />
          {activeWarehouses.length === 0 ? (
            <Alert tone="warn" title="Aún no tienes almacenes">
              Crea un almacén en{' '}
              <Link href="/warehouses" className="underline">
                Almacenes
              </Link>{' '}
              y vuelve aquí, o salta este paso.
            </Alert>
          ) : (
            <>
              <SelectField
                label="Almacén"
                name="warehouseId"
                required
                leading={<Warehouse />}
                hint="El lugar donde guardas estas unidades."
              >
                {activeWarehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </SelectField>
              <div className="grid gap-5 sm:grid-cols-2">
                {variantsToOffer.map((v) => (
                  <TextField
                    key={v.id}
                    label={`Unidades de ${describeAttributes(v.attributes)}`}
                    name={`qty-${v.id}`}
                    type="number"
                    min={0}
                    step={1}
                    leading={<Boxes />}
                    hint={`SKU ${listings[v.id]?.sellerSku ?? '—'}`}
                    defaultValue={0}
                  />
                ))}
              </div>
            </>
          )}
          <div className={footerClasses}>
            {back(2)}
            {activeWarehouses.length === 0 ? (
              <Button onClick={() => setStep(4)}>
                Saltar este paso
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            ) : (
              <Button type="submit" loading={pending}>
                Guardar y continuar
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            )}
          </div>
        </form>
      ) : null}

      {step === 4 && product ? (
        <section aria-labelledby="paso-revisar" className="space-y-6">
          <SectionHeading
            id="paso-revisar"
            icon={<Rocket />}
            title={directPublish ? 'Revisa y publica' : 'Revisa y envía a moderación'}
            description={
              directPublish
                ? 'Último vistazo: confirma que todo esté bien. Al publicar, tu producto aparece de inmediato en la tienda.'
                : 'Último vistazo: confirma que todo esté bien. Después lo enviamos a la plataforma para su revisión.'
            }
          />
          <dl className="divide-y divide-cloud rounded-panel border border-cloud bg-snow">
            <Row
              label="Producto"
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
                    : 'Sin precio definido (vuelve al paso 3)'
                }
              />
            ))}
          </dl>
          <Alert tone="info">
            {directPublish
              ? 'Puedes pausar el producto o cambiar su precio cuando quieras desde «Productos».'
              : 'La plataforma revisa el producto y cada precio. Mientras no estén aprobados no se muestran a los compradores. Un negocio suspendido no puede enviar productos.'}
          </Alert>
          <div className={footerClasses}>
            {back(3)}
            <Button
              onClick={submitAll}
              loading={pending}
              disabled={variantsToOffer.some((v) => !listings[v.id])}
            >
              <Rocket className="size-4" aria-hidden="true" />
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
        leading={<Search />}
        placeholder="Nombre o marca del producto"
        hint="Solo aparecen productos ya aprobados. Tú agregas tu propio precio, SKU y stock."
      />
      {error ? <Alert tone="err">{error.message}</Alert> : null}
      {results && results.length === 0 ? (
        <EmptyState
          title="No encontramos productos con ese nombre"
          description="Prueba con otros términos o crea un producto nuevo."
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
                Usar este producto
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
