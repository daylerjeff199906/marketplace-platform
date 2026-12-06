'use client';

import { useEffect, useId, useRef, useState } from 'react';
import {
  CloudUpload,
  ImagePlus,
  Info,
  LoaderCircle,
  Star,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { ALLOWED_IMAGE_MIME, CATALOG_LIMITS, type ProductDto } from '@marketplace/contracts';
import { Alert, SectionHeading } from '@marketplace/ui';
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
}: {
  product: ProductDto;
  onChange: (p: ProductDto) => void;
}) {
  const api = createApiClient({ app: 'seller' });
  const inputId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [incoming, setIncoming] = useState<Incoming[]>([]);
  const [dragging, setDragging] = useState(false);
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

  return (
    <section aria-labelledby="imagenes" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionHeading
          as="h3"
          id="imagenes"
          icon={<ImagePlus />}
          title="Imágenes"
          description="Sube fotos claras y con buena luz. La primera es la principal: es la que ven los compradores en el listado."
        />
        <p className="rounded-badge border border-cloud bg-snow px-2.5 py-1 text-[13px] text-steel">
          <span className="font-medium text-obsidian">{product.media.length}</span> de {max}{' '}
          imágenes
        </p>
      </div>

      {error ? (
        <Alert tone="err" title="No se pudo subir la imagen">
          {error.message}
        </Alert>
      ) : null}
      {product.status === 'APPROVED' ? (
        <Alert tone="info">
          Si agregas imágenes a un producto ya aprobado, volverá a moderación.
        </Alert>
      ) : null}

      {!full || incoming.length > 0 ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!full) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!full) void upload(e.dataTransfer.files);
          }}
          className={`rounded-panel border-2 border-dashed px-4 py-8 text-center transition-colors ${
            dragging ? 'border-forest bg-lime-wash' : 'border-mist bg-snow'
          } ${full ? 'hidden' : ''}`}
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
          </label>
          <p className="mt-3 text-[13px] text-fog">
            JPEG, PNG o WebP · hasta 5 MB cada una · te quedan {Math.max(slotsLeft, 0)}
          </p>
        </div>
      ) : null}
      {full ? (
        <p className="flex items-center gap-2 text-[13px] text-steel">
          <Info className="size-4 shrink-0" aria-hidden="true" />
          Llegaste al máximo de {max} imágenes. Elimina alguna para subir otra.
        </p>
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
                {i === 0 ? (
                  <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-badge bg-lime px-2 py-1 text-[12px] font-semibold text-obsidian">
                    <Star className="size-3.5" aria-hidden="true" />
                    Principal
                  </span>
                ) : null}
                <div className="absolute right-2 top-2 flex gap-1.5">
                  {i > 0 ? (
                    <button
                      type="button"
                      disabled={pending}
                      title="Hacer principal"
                      aria-label={`Hacer principal la imagen ${i + 1}`}
                      className={iconButton}
                      onClick={() =>
                        void run(() =>
                          api.seller.reorderImages(product.id, [
                            m.id,
                            ...product.media.filter((x) => x.id !== m.id).map((x) => x.id),
                          ]),
                        )
                      }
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
                    onClick={() => void run(() => api.seller.deleteImage(product.id, m.id))}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="space-y-2 p-3">
                <input
                  defaultValue={m.altText ?? ''}
                  maxLength={160}
                  disabled={pending}
                  aria-label={`Texto alternativo de la imagen ${i + 1}`}
                  placeholder="Describe la foto (ayuda en las búsquedas)"
                  onBlur={(e) => {
                    const next = e.target.value.trim();
                    if (next !== (m.altText ?? '')) {
                      void run(() =>
                        api.seller.updateImage(product.id, m.id, { altText: next || null }),
                      );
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
                        api.seller.updateImage(product.id, m.id, {
                          variantId: e.target.value || null,
                        }),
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
              </div>
            </li>
          ))}

          {incoming.map((item) => (
            <li
              key={item.key}
              className="overflow-hidden rounded-card border border-cloud bg-snow"
              aria-label={`Subiendo ${item.name}`}
            >
              <div className="relative aspect-square bg-paper">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.url}
                  alt=""
                  className={`size-full object-cover ${item.state === 'error' ? 'opacity-40' : 'opacity-70'}`}
                />
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center">
                  {item.state === 'error' ? (
                    <>
                      <TriangleAlert className="size-6 text-err-fg" aria-hidden="true" />
                      <p className="text-[12px] font-medium text-err-fg">
                        {item.message ?? 'No se pudo subir'}
                      </p>
                    </>
                  ) : (
                    <>
                      <LoaderCircle
                        className={`size-7 text-forest ${item.state === 'uploading' ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <p className="rounded-badge bg-snow px-2 py-0.5 text-[12px] font-medium text-forest">
                        {item.state === 'uploading' ? 'Subiendo…' : 'En cola'}
                      </p>
                    </>
                  )}
                </div>
                {item.state === 'error' ? (
                  <button
                    type="button"
                    title="Descartar"
                    aria-label={`Descartar ${item.name}`}
                    className={`${iconButton} absolute right-2 top-2`}
                    onClick={() => discard(item.key)}
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
              <p className="truncate p-3 text-[13px] text-steel">{item.name}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sr-only">Aún no hay imágenes.</p>
      )}

      <div aria-live="polite" className="sr-only">
        {uploading ? 'Subiendo imágenes…' : ''}
      </div>
    </section>
  );
}
