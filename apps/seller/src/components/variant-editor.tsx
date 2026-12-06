'use client';

import { useState, type FormEvent } from 'react';
import { Layers, Plus, Power, Ruler, Trash2 } from 'lucide-react';
import { createApiClient, type ApiError } from '@marketplace/api-client';
import { CATALOG_LIMITS, describeAttributes, type ProductDto } from '@marketplace/contracts';
import { formatWeight } from '@marketplace/contracts';
import {
  Alert,
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  SectionHeading,
  StatusBadge,
  TextField,
} from '@marketplace/ui';
import { fieldError, toApiError } from '../lib/client';

const ATTRIBUTE_ROWS = 3;

/** Variantes de una ficha PROPIA: combinaciones de atributos (talla, color…) con GTIN opcional. */
export function VariantEditor({
  product,
  onChange,
}: {
  product: ProductDto;
  onChange: (p: ProductDto) => void;
}) {
  const api = createApiClient({ app: 'seller' });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<ProductDto['variants'][number] | null>(null);

  /** Devuelve `true` si la acción terminó bien (para cerrar el modal solo entonces). */
  async function run(action: () => Promise<ProductDto>): Promise<boolean> {
    setPending(true);
    setError(null);
    try {
      onChange(await action());
      return true;
    } catch (e) {
      setError(toApiError(e));
      return false;
    } finally {
      setPending(false);
    }
  }

  function openAdd() {
    setError(null);
    setAdding(true);
  }

  function closeAdd() {
    setAdding(false);
    setError(null);
  }

  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const attributes: Record<string, string> = {};
    for (let i = 0; i < ATTRIBUTE_ROWS; i++) {
      const k = String(d.get(`k${i}`) ?? '').trim();
      const v = String(d.get(`v${i}`) ?? '').trim();
      if (k && v) attributes[k] = v;
    }
    const gtin = String(d.get('gtin') ?? '').trim();
    void run(() => api.seller.addVariant(product.id, { attributes, gtin: gtin || null })).then(
      (ok) => {
        if (ok) {
          setFormKey((n) => n + 1);
          setAdding(false);
        }
      },
    );
  }

  const full = product.variants.length >= CATALOG_LIMITS.maxVariantsPerProduct;

  return (
    <section aria-labelledby="variantes" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionHeading
          as="h3"
          id="variantes"
          icon={<Layers />}
          title="Variantes"
          description="Cada variante es una combinación de opciones, por ejemplo «Talla M · Color azul». Si tu producto es único y no tiene opciones, usa «Producto sin variantes»."
        />
        {!full ? (
          <Button variant="secondary" onClick={openAdd} disabled={pending}>
            <Plus className="size-4" aria-hidden="true" />
            Agregar variante
          </Button>
        ) : (
          <p className="text-[13px] text-fog">
            Llegaste al máximo de {CATALOG_LIMITS.maxVariantsPerProduct} variantes.
          </p>
        )}
      </div>
      {error && !adding && !removing ? (
        <Alert tone="err" title="No se pudo actualizar las variantes">
          {error.message}
        </Alert>
      ) : null}

      {product.variants.length === 0 ? (
        <EmptyState
          title="Aún no hay variantes"
          description="Si tu producto no tiene opciones (talla, color…), usa «Producto sin variantes». Si las tiene, usa «Agregar variante» para crear cada combinación."
          action={
            <Button
              variant="secondary"
              loading={pending}
              onClick={() =>
                void run(() => api.seller.addVariant(product.id, { attributes: {}, gtin: null }))
              }
            >
              Producto sin variantes
            </Button>
          }
        />
      ) : (
        <ul className="divide-y divide-cloud rounded-panel border border-cloud bg-snow">
          {product.variants.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <span>
                <span className="block font-medium">{describeAttributes(v.attributes)}</span>
                <span className="block text-[13px] text-fog">
                  {v.gtin ? `GTIN ${v.gtin}` : 'Sin código de barras'}
                </span>
              </span>
              <details className="w-full text-[13px]">
                <summary className="flex cursor-pointer items-center gap-1.5 text-steel">
                  <Ruler className="size-4" aria-hidden="true" />
                  {v.weightGrams
                    ? `Peso ${formatWeight(v.weightGrams)}${v.lengthCm && v.widthCm && v.heightCm ? ` · ${v.lengthCm}×${v.widthCm}×${v.heightCm} cm` : ''}`
                    : 'Agregar peso y medidas (para calcular el envío)'}
                </summary>
                <form
                  noValidate
                  className="mt-2 grid gap-2 sm:grid-cols-5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const d = new FormData(e.currentTarget);
                    const n = (k: string) => {
                      const t = String(d.get(k) ?? '').trim();
                      return t === '' ? null : Number(t);
                    };
                    void run(() =>
                      api.seller.updateVariant(product.id, v.id, {
                        weightGrams: n('w'),
                        lengthCm: n('l'),
                        widthCm: n('a'),
                        heightCm: n('h'),
                      }),
                    );
                  }}
                >
                  <TextField
                    label="Peso (g)"
                    name="w"
                    inputMode="numeric"
                    defaultValue={v.weightGrams ?? ''}
                  />
                  <TextField
                    label="Largo (cm)"
                    name="l"
                    inputMode="numeric"
                    defaultValue={v.lengthCm ?? ''}
                  />
                  <TextField
                    label="Ancho (cm)"
                    name="a"
                    inputMode="numeric"
                    defaultValue={v.widthCm ?? ''}
                  />
                  <TextField
                    label="Alto (cm)"
                    name="h"
                    inputMode="numeric"
                    defaultValue={v.heightCm ?? ''}
                  />
                  <div className="flex items-end">
                    <Button type="submit" size="sm" variant="secondary" loading={pending}>
                      Guardar
                    </Button>
                  </div>
                  <p className="text-fog sm:col-span-5">
                    Con las tres medidas, el envío usa el mayor entre el peso real y el volumétrico
                    (L × A × H ÷ 5 000 kg). Sin peso se usa el predeterminado de tu tienda.
                  </p>
                </form>
              </details>
              <span className="flex items-center gap-2">
                {!v.isActive ? <StatusBadge tone="info">Desactivada</StatusBadge> : null}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() =>
                    void run(() =>
                      api.seller.updateVariant(product.id, v.id, { isActive: !v.isActive }),
                    )
                  }
                >
                  <Power className="size-4" aria-hidden="true" />
                  {v.isActive ? 'Desactivar' : 'Activar'}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={pending}
                  aria-label={`Eliminar variante ${describeAttributes(v.attributes)}`}
                  onClick={() => {
                    setError(null);
                    setRemoving(v);
                  }}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                  Eliminar
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={removing !== null}
        onClose={() => {
          setRemoving(null);
          setError(null);
        }}
        onConfirm={() => {
          const target = removing;
          if (!target) return;
          void run(() => api.seller.deleteVariant(product.id, target.id)).then((ok) => {
            if (ok) setRemoving(null);
          });
        }}
        title="¿Eliminar esta variante?"
        description={removing ? describeAttributes(removing.attributes) : undefined}
        confirmLabel="Sí, eliminar"
        pending={pending}
        error={error?.message ?? null}
      >
        <p>Esta acción no se puede deshacer.</p>
        <p>Si la variante ya tiene ofertas no se puede eliminar: desactívala.</p>
      </ConfirmDialog>

      <Dialog
        open={adding}
        onClose={closeAdd}
        size="lg"
        title="Agregar una variante"
        description="Escribe el nombre de cada opción y su valor, por ejemplo «Talla» → «M». Puedes combinar hasta 3 opciones."
      >
        <form key={formKey} noValidate onSubmit={add} className="space-y-4">
          {error ? (
            <Alert tone="err" title="No se pudo agregar la variante">
              {error.message}
            </Alert>
          ) : null}
          {Array.from({ length: ATTRIBUTE_ROWS }, (_, i) => (
            <div key={i} className="grid gap-3 sm:grid-cols-2">
              <TextField
                label={`Opción ${i + 1}`}
                name={`k${i}`}
                placeholder="Ej.: Talla"
                maxLength={30}
              />
              <TextField label="Valor" name={`v${i}`} placeholder="Ej.: M" maxLength={60} />
            </div>
          ))}
          <TextField
            label="GTIN / código de barras (opcional)"
            name="gtin"
            inputMode="numeric"
            maxLength={14}
            error={fieldError(error, 'gtin')}
          />
          <div className="flex justify-end gap-3 border-t border-cloud pt-4">
            <Button variant="secondary" onClick={closeAdd} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" loading={pending}>
              <Plus className="size-4" aria-hidden="true" />
              Agregar variante
            </Button>
          </div>
        </form>
      </Dialog>
    </section>
  );
}
