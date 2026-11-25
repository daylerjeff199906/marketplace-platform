'use client';

import { useId, useState } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { ALLOWED_IMAGE_MIME, CATALOG_LIMITS, type ProductDto } from '@marketplace/contracts';
import { Alert, Button, StatusBadge } from '@marketplace/ui';
import { Thumb } from '../lib/catalog';
import { toApiError } from '../lib/client';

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
  const [progress, setProgress] = useState<string | null>(null);

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setPending(true);
    setError(null);
    let latest = product;
    try {
      const list = Array.from(files);
      for (const [i, file] of list.entries()) {
        setProgress(`Subiendo ${i + 1} de ${list.length}: ${file.name}`);
        if (file.size > CATALOG_LIMITS.maxImageBytes) {
          throw new ApiError(400, 'UPLOAD_INVALID', `«${file.name}» supera los 5 MB permitidos.`);
        }
        latest = await api.seller.uploadImage(product.id, file);
        onChange(latest);
      }
    } catch (e) {
      setError(toApiError(e));
    } finally {
      setPending(false);
      setProgress(null);
    }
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

  return (
    <section aria-labelledby="imagenes" className="space-y-4">
      <h3 id="imagenes" className="text-lg font-semibold">
        Imágenes
      </h3>
      <p className="text-steel">
        Hasta {CATALOG_LIMITS.maxImagesPerProduct} imágenes (JPEG, PNG o WebP, máx. 5 MB). La
        primera es la principal. Si tu producto tiene variantes, puedes asignar fotos a cada una
        (por ejemplo, un color) y el comprador verá esas primero al elegirla. Describe cada foto en
        el texto alternativo: ayuda a la accesibilidad y a las búsquedas.
        {product.status === 'APPROVED'
          ? ' Al agregar imágenes a una ficha aprobada, volverá a moderación.'
          : ''}
      </p>
      {error ? (
        <Alert tone="err" title="No se pudo subir la imagen">
          {error.message}
        </Alert>
      ) : null}
      <div aria-live="polite" className="text-[13px] text-fog">
        {progress}
      </div>

      {product.media.length > 0 ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {product.media.map((m, i) => (
            <li key={m.id} className="space-y-2 rounded-panel border border-cloud bg-snow p-3">
              <Thumb
                mediaId={m.id}
                alt={m.altText ?? `${product.name}, imagen ${i + 1}`}
                size={140}
              />
              {i === 0 ? <StatusBadge tone="ok">Principal</StatusBadge> : null}
              <label className="block text-[12px] text-fog">
                Texto alternativo
                <input
                  defaultValue={m.altText ?? ''}
                  maxLength={160}
                  disabled={pending}
                  placeholder="Describe la foto"
                  onBlur={(e) => {
                    const next = e.target.value.trim();
                    if (next !== (m.altText ?? '')) {
                      void run(() =>
                        api.seller.updateImage(product.id, m.id, { altText: next || null }),
                      );
                    }
                  }}
                  className="mt-0.5 block w-full rounded-input border border-mist bg-snow px-2 py-1.5 text-[13px] text-obsidian"
                />
              </label>
              {product.variants.length > 1 ? (
                <label className="block text-[12px] text-fog">
                  Se muestra con
                  <select
                    value={m.variantId ?? ''}
                    disabled={pending}
                    onChange={(e) =>
                      void run(() =>
                        api.seller.updateImage(product.id, m.id, {
                          variantId: e.target.value || null,
                        }),
                      )
                    }
                    className="mt-0.5 block w-full rounded-input border border-mist bg-snow px-2 py-1.5 text-[13px] text-obsidian"
                  >
                    <option value="">Todas las variantes</option>
                    {product.variants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {Object.values(v.attributes).join(' / ') || 'Variante única'}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <div className="flex flex-wrap gap-1">
                {i > 0 ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() =>
                      void run(() =>
                        api.seller.reorderImages(product.id, [
                          m.id,
                          ...product.media.filter((x) => x.id !== m.id).map((x) => x.id),
                        ]),
                      )
                    }
                  >
                    Hacer principal
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="danger"
                  disabled={pending}
                  aria-label={`Eliminar imagen ${i + 1}`}
                  onClick={() => void run(() => api.seller.deleteImage(product.id, m.id))}
                >
                  Eliminar
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-panel border border-dashed border-mist bg-snow px-4 py-6 text-center text-steel">
          Aún no hay imágenes.
        </p>
      )}

      {product.media.length < CATALOG_LIMITS.maxImagesPerProduct ? (
        <div>
          <label htmlFor={inputId} className="mb-1 block text-sm font-medium">
            Agregar imágenes
          </label>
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
            className="block w-full text-sm file:mr-3 file:rounded-button file:border file:border-cloud file:bg-snow file:px-4 file:py-2.5"
          />
        </div>
      ) : null}
    </section>
  );
}
