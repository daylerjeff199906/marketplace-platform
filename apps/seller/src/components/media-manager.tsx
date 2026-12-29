'use client';

import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import {
  CloudUpload,
  ImagePlus,
  Info,
  LoaderCircle,
  Plus,
  Star,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { ALLOWED_IMAGE_MIME, CATALOG_LIMITS, type ProductDto } from '@marketplace/contracts';
import { Alert, Button, ConfirmDialog, SectionHeading } from '@marketplace/ui';
import { toApiError } from '../lib/client';

/** Imagen elegida que todavía se está subiendo: se muestra con su vista previa local. */
interface Incoming {
  key: string;
  name: string;
  url: string;
  state: 'queued' | 'uploading' | 'error';
  message?: string;
}

const fieldClasses =
  'block h-9 w-full rounded-input border border-mist bg-snow px-2.5 text-[13px] text-obsidian placeholder:text-fog';

/** Botón de ícono sobre la foto: 36 px, borde fino y sin sombra. */
const iconButton =
  'inline-flex size-9 items-center justify-center rounded-button border border-cloud bg-snow text-iron transition-colors hover:bg-paper disabled:cursor-not-allowed disabled:opacity-50';

/** Imágenes de una ficha PROPIA. La API valida el contenido real (firma), tamaño y cantidad. */
export function MediaManager({
  product,
  onChange,
  layout = 'grid',
}: {
  product: ProductDto;
  onChange: (p: ProductDto) => void;
  /** `panel`: foto grande con tira de miniaturas, para una columna estrecha. */
  layout?: 'grid' | 'panel';
}) {
  const api = createApiClient({ app: 'seller' });
  const inputId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [incoming, setIncoming] = useState<Incoming[]>([]);
  const [dragging, setDragging] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<ProductDto['media'][number] | null>(null);
  const urls = useRef<string[]>([]);

  // Libera las vistas previas locales al salir.
  useEffect(
    () => () => {
      urls.current.forEach((u) => URL.revokeObjectURL(u));
    },
    [],
  );

  const max = CATALOG_LIMITS.maxImagesPerProduct;
  const uploading = incoming.some((i) => i.state !== 'error');
  const slotsLeft = max - product.media.length - incoming.filter((i) => i.state !== 'error').length;

  function discard(key: string) {
    setIncoming((list) => {
      const gone = list.find((i) => i.key === key);
      if (gone) {
        URL.revokeObjectURL(gone.url);
        urls.current = urls.current.filter((u) => u !== gone.url);
      }
      return list.filter((i) => i.key !== key);
    });
  }

  async function upload(files: FileList | File[] | null) {
    if (!files || files.length === 0 || pending) return;
    const all = Array.from(files);
    setError(null);

    const accepted: File[] = [];
    let note: string | null = null;
    for (const file of all) {
      if (!(ALLOWED_IMAGE_MIME as readonly string[]).includes(file.type)) {
        note = `«${file.name}» no es JPEG, PNG ni WebP.`;
      } else if (file.size > CATALOG_LIMITS.maxImageBytes) {
        note = `«${file.name}» supera los 5 MB permitidos.`;
      } else if (accepted.length >= Math.max(slotsLeft, 0)) {
        note = `Solo caben ${max} imágenes por producto: algunas no se subieron.`;
      } else {
        accepted.push(file);
      }
    }
    if (note) setError(new ApiError(400, 'UPLOAD_INVALID', note));
    if (accepted.length === 0) return;

    const batch: Incoming[] = accepted.map((file, i) => {
      const url = URL.createObjectURL(file);
      urls.current.push(url);
      return { key: `${Date.now()}-${i}-${file.name}`, name: file.name, url, state: 'queued' };
    });
    setIncoming((list) => [...list, ...batch]);
    setPending(true);

    for (const [i, file] of accepted.entries()) {
      const item = batch[i]!;
      setIncoming((list) =>
        list.map((x) => (x.key === item.key ? { ...x, state: 'uploading' } : x)),
      );
      try {
        onChange(await api.seller.uploadImage(product.id, file));
        discard(item.key);
      } catch (e) {
        const apiError = toApiError(e);
        setIncoming((list) =>
          list.map((x) =>
            x.key === item.key ? { ...x, state: 'error', message: apiError.message } : x,
          ),
        );
      }
    }
    setPending(false);
  }

  async function run(action: () => Promise<ProductDto>) {
    setPending(true);
    setError(null);
    try {
      onChange(await action());
    } catch (e) {
      setError(toApiError(e));
    } finally {
      setPending(false);
    }
  }

  const full = slotsLeft <= 0;
  const selected = product.media.find((m) => m.id === selectedId) ?? product.media[0] ?? null;
  const selectedIndex = selected ? product.media.indexOf(selected) : -1;
  const panel = layout === 'panel';

  const dropHandlers = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      if (!full) setDragging(true);
    },
    onDragLeave: () => setDragging(false),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setDragging(false);
      if (!full) void upload(e.dataTransfer.files);
    },
  };

  const fileInput = (
    <input
      id={inputId}
      type="file"
      multiple
      accept={ALLOWED_IMAGE_MIME.join(',')}
      disabled={pending}
      onChange={(e) => {
        void upload(e.target.files);
        e.target.value = '';
      }}
      className="sr-only"
    />
  );

  const makePrimary = (id: string) =>
    void run(() =>
      api.seller.reorderImages(product.id, [
        id,
        ...product.media.filter((x) => x.id !== id).map((x) => x.id),
      ]),
    );

  const details = (m: ProductDto['media'][number], i: number) => (
    <>
      <input
        key={m.id}
        defaultValue={m.altText ?? ''}
        maxLength={160}
        disabled={pending}
        aria-label={`Texto alternativo de la imagen ${i + 1}`}
        placeholder="Describe la foto (ayuda en las búsquedas)"
        onBlur={(e) => {
          const next = e.target.value.trim();
          if (next !== (m.altText ?? '')) {
            void run(() => api.seller.updateImage(product.id, m.id, { altText: next || null }));
          }
        }}
        className={fieldClasses}
      />
      {product.variants.length > 1 ? (
        <select
          value={m.variantId ?? ''}
          disabled={pending}
          aria-label={`Variante con la que se muestra la imagen ${i + 1}`}
          onChange={(e) =>
            void run(() =>
              api.seller.updateImage(product.id, m.id, { variantId: e.target.value || null }),
            )
          }
          className={fieldClasses}
        >
          <option value="">Se muestra con todas las variantes</option>
          {product.variants.map((v) => (
            <option key={v.id} value={v.id}>
              Solo con: {Object.values(v.attributes).join(' / ') || 'Variante única'}
            </option>
          ))}
        </select>
      ) : null}
    </>
  );

  const incomingOverlay = (item: Incoming, compact: boolean) => (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={item.url}
        alt=""
        className={`size-full object-cover ${item.state === 'error' ? 'opacity-40' : 'opacity-70'}`}
      />
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-1 text-center">
        {item.state === 'error' ? (
          <>
            <TriangleAlert className="size-5 text-err-fg" aria-hidden="true" />
            {compact ? null : (
              <p className="text-[12px] font-medium text-err-fg">
                {item.message ?? 'No se pudo subir'}
              </p>
            )}
          </>
        ) : (
          <>
            <LoaderCircle
              className={`size-6 text-forest ${item.state === 'uploading' ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {compact ? null : (
              <p className="rounded-badge bg-snow px-2 py-0.5 text-[12px] font-medium text-forest">
                {item.state === 'uploading' ? 'Subiendo…' : 'En cola'}
              </p>
            )}
          </>
        )}
      </div>
      {item.state === 'error' ? (
        <button
          type="button"
          title={item.message ?? 'Descartar'}
          aria-label={`Descartar ${item.name}`}
          className={
            compact
              ? 'absolute right-0.5 top-0.5 inline-flex size-6 items-center justify-center rounded-button border border-cloud bg-snow'
              : `${iconButton} absolute right-2 top-2`
          }
          onClick={() => discard(item.key)}
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      ) : null}
    </>
  );

  const primaryBadge = (
    <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-badge bg-lime px-2 py-1 text-[12px] font-semibold text-obsidian">
      <Star className="size-3.5" aria-hidden="true" />
      Principal
    </span>
  );

  const failed = incoming.find((i) => i.state === 'error');

  return (
    <section aria-labelledby="imagenes" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        {panel ? (
          <h2 id="imagenes" className="text-lg font-semibold">
            Imágenes
          </h2>
        ) : (
          <SectionHeading
            as="h3"
            id="imagenes"
            icon={<ImagePlus />}
            title="Imágenes"
            description="Sube fotos claras y con buena luz. La primera es la principal: es la que ven los compradores en el listado."
          />
        )}
        <p className="rounded-badge border border-cloud bg-snow px-2.5 py-1 text-[13px] text-steel">
          <span className="font-medium text-obsidian">{product.media.length}</span> de {max}{' '}
          imágenes
        </p>
      </div>

      {error ? (
        <Alert tone="err" title="No se pudo completar la acción">
          {error.message}
        </Alert>
      ) : null}
      {panel && failed ? (
        <Alert tone="err" title={`No se pudo subir «${failed.name}»`}>
          {failed.message}
        </Alert>
      ) : null}
      {product.status === 'APPROVED' ? (
        <Alert tone="info">
          Si agregas imágenes a un producto ya aprobado, volverá a moderación.
        </Alert>
      ) : null}

      {panel ? (
        <div {...dropHandlers} className="space-y-3">
          <div
            className={`relative aspect-square overflow-hidden rounded-card border bg-paper ${dragging ? 'border-forest bg-lime-wash' : 'border-cloud'}`}
          >
            {selected ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/v1/seller/media/${selected.id}?size=medium`}
                  alt={selected.altText ?? `${product.name}, imagen ${selectedIndex + 1}`}
                  className="size-full object-contain"
                />
                {selectedIndex === 0 ? primaryBadge : null}
              </>
            ) : (
              <label
                htmlFor={inputId}
                className="flex size-full cursor-pointer flex-col items-center justify-center gap-2 p-4 text-center has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-forest"
              >
                <CloudUpload className="size-9 text-forest" aria-hidden="true" />
                <span className="font-medium">Arrastra tus fotos o haz clic para elegirlas</span>
                <span className="text-[13px] text-fog">JPEG, PNG o WebP · hasta 5 MB cada una</span>
              </label>
            )}
          </div>

          <ul className="grid grid-cols-5 gap-2" aria-label="Imágenes del producto">
            {product.media.map((m, i) => (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(m.id)}
                  aria-label={`Ver la imagen ${i + 1}`}
                  aria-current={m.id === selected?.id ? 'true' : undefined}
                  className={`block aspect-square w-full overflow-hidden rounded-input border-2 bg-paper ${m.id === selected?.id ? 'border-forest' : 'border-cloud'}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/v1/seller/media/${m.id}?size=thumb`}
                    alt=""
                    loading="lazy"
                    className="size-full object-cover"
                  />
                </button>
              </li>
            ))}
            {incoming.map((item) => (
              <li
                key={item.key}
                aria-label={`Subiendo ${item.name}`}
                className="relative aspect-square overflow-hidden rounded-input border border-cloud bg-paper"
              >
                {incomingOverlay(item, true)}
              </li>
            ))}
            {!full ? (
              <li>
                <label
                  htmlFor={inputId}
                  title="Agregar imágenes"
                  className="flex aspect-square w-full cursor-pointer items-center justify-center rounded-input border-2 border-dashed border-mist text-forest hover:border-forest hover:bg-lime-wash has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-forest"
                >
                  <Plus className="size-6" aria-hidden="true" />
                  <span className="sr-only">Agregar imágenes</span>
                  {fileInput}
                </label>
              </li>
            ) : null}
          </ul>

          {selected ? (
            <div className="space-y-2">
              {details(selected, selectedIndex)}
              <div className="flex flex-wrap gap-2">
                {selectedIndex > 0 ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={pending}
                    onClick={() => makePrimary(selected.id)}
                  >
                    <Star className="size-4" aria-hidden="true" />
                    Hacer principal
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="danger"
                  disabled={pending}
                  onClick={() => setRemoving(selected)}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                  Eliminar imagen
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          {!full ? (
            <div
              {...dropHandlers}
              className={`rounded-panel border-2 border-dashed px-4 py-8 text-center transition-colors ${
                dragging ? 'border-forest bg-lime-wash' : 'border-mist bg-snow'
              }`}
            >
              <CloudUpload className="mx-auto size-9 text-forest" aria-hidden="true" />
              <p className="mt-2 font-medium">Arrastra tus fotos aquí</p>
              <p className="text-[13px] text-fog">o</p>
              <label
                htmlFor={inputId}
                className="mt-2 inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-button border border-lime bg-lime px-4 text-[14px] font-semibold text-obsidian transition-colors hover:border-lime-hover hover:bg-lime-hover has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-forest"
              >
                <ImagePlus className="size-4" aria-hidden="true" />
                Elegir imágenes
                {fileInput}
              </label>
              <p className="mt-3 text-[13px] text-fog">
                JPEG, PNG o WebP · hasta 5 MB cada una · te quedan {Math.max(slotsLeft, 0)}
              </p>
            </div>
          ) : null}

          {product.media.length > 0 || incoming.length > 0 ? (
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {product.media.map((m, i) => (
                <li key={m.id} className="overflow-hidden rounded-card border border-cloud bg-snow">
                  <div className="relative aspect-square bg-paper">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/api/v1/seller/media/${m.id}?size=medium`}
                      alt={m.altText ?? `${product.name}, imagen ${i + 1}`}
                      loading="lazy"
                      className="size-full object-cover"
                    />
                    {i === 0 ? primaryBadge : null}
                    <div className="absolute right-2 top-2 flex gap-1.5">
                      {i > 0 ? (
                        <button
                          type="button"
                          disabled={pending}
                          title="Hacer principal"
                          aria-label={`Hacer principal la imagen ${i + 1}`}
                          className={iconButton}
                          onClick={() => makePrimary(m.id)}
                        >
                          <Star className="size-4" aria-hidden="true" />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={pending}
                        title="Eliminar"
                        aria-label={`Eliminar imagen ${i + 1}`}
                        className={`${iconButton} hover:border-err-fg hover:text-err-fg`}
                        onClick={() => setRemoving(m)}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <div className="space-y-2 p-3">{details(m, i)}</div>
                </li>
              ))}
              {incoming.map((item) => (
                <li
                  key={item.key}
                  className="overflow-hidden rounded-card border border-cloud bg-snow"
                  aria-label={`Subiendo ${item.name}`}
                >
                  <div className="relative aspect-square bg-paper">
                    {incomingOverlay(item, false)}
                  </div>
                  <p className="truncate p-3 text-[13px] text-steel">{item.name}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="sr-only">Aún no hay imágenes.</p>
          )}
        </>
      )}

      {full ? (
        <p className="flex items-center gap-2 text-[13px] text-steel">
          <Info className="size-4 shrink-0" aria-hidden="true" />
          Llegaste al máximo de {max} imágenes. Elimina alguna para subir otra.
        </p>
      ) : null}
      <div aria-live="polite" className="sr-only">
        {uploading ? 'Subiendo imágenes…' : ''}
      </div>

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return;
          void run(() => api.seller.deleteImage(product.id, removing.id)).then(() =>
            setRemoving(null),
          );
        }}
        title="¿Eliminar esta imagen?"
        description="Se quitará del producto y de la tienda. No se puede deshacer."
        confirmLabel="Sí, eliminar"
        pending={pending}
      >
        {removing ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/v1/seller/media/${removing.id}?size=thumb`}
            alt={removing.altText ?? 'Imagen que se eliminará'}
            className="size-20 rounded-input border border-cloud object-cover"
          />
        ) : null}
      </ConfirmDialog>
    </section>
  );
}
