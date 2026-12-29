'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Archive, Rocket, Save, Trash2 } from 'lucide-react';
import { createApiClient, type ApiError } from '@marketplace/api-client';
import type { ProductDto } from '@marketplace/contracts';
import {
  Alert,
  Button,
  ConfirmDialog,
  ProductStatusBadge,
  SelectField,
  TextField,
  TextareaField,
} from '@marketplace/ui';
import { fieldError, toApiError } from '../lib/client';
import { MediaManager } from './media-manager';
import { VariantEditor } from './variant-editor';

/** Edición de la ficha GLOBAL (solo si pertenece al comercio). Editar contenido de una ficha aprobada la re-modera. */
export function ProductContentEditor({
  initial,
  categories,
  brands,
  directPublish = false,
  publishedFromOffer = false,
  offer,
}: {
  initial: ProductDto;
  categories: { id: string; label: string }[];
  brands: { id: string; name: string }[];
  directPublish?: boolean;
  /** El botón «Publicar producto» de la oferta ya envía la ficha: no se repite aquí. */
  publishedFromOffer?: boolean;
  /** Precio, oferta y stock: van en la columna principal, debajo de la información general. */
  offer?: ReactNode;
}) {
  const api = createApiClient({ app: 'seller' });
  const router = useRouter();
  const [product, setProduct] = useState(initial);
  // Si la oferta cambia la ficha (p. ej. al publicar), se toma la versión del servidor sin
  // volver a montar la pantalla: así no se pierden los avisos.
  const [seen, setSeen] = useState(initial);
  if (initial !== seen) {
    setSeen(initial);
    if (initial.status !== seen.status || initial.version !== seen.version) setProduct(initial);
  }
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<'archive' | 'delete' | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const archived = product.status === 'ARCHIVED';

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await api.seller.updateProduct(product.id, {
        name: String(d.get('name') ?? '').trim(),
        description: String(d.get('description') ?? '').trim(),
        categoryId: String(d.get('categoryId') ?? ''),
        brandId: String(d.get('brandId') ?? '') || null,
        version: product.version,
      });
      setProduct(saved);
      setNotice(
        saved.status === 'PENDING_REVIEW' && product.status === 'APPROVED'
          ? 'Cambios guardados. La ficha volvió a moderación y no será visible hasta que se apruebe.'
          : 'Cambios guardados.',
      );
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setPending(false);
    }
  }

  async function submit() {
    setPending(true);
    setError(null);
    try {
      setProduct(await api.seller.submitProduct(product.id));
      setNotice(directPublish ? 'Ficha publicada.' : 'Ficha enviada a moderación.');
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setPending(false);
    }
  }

  function closeConfirm() {
    setConfirming(null);
    setDialogError(null);
  }

  async function confirmAction() {
    if (!confirming) return;
    setPending(true);
    setDialogError(null);
    try {
      if (confirming === 'archive') {
        setProduct(await api.seller.archiveProduct(product.id));
        setNotice('Producto archivado: ya no se muestra en la tienda.');
        setConfirming(null);
        router.refresh();
      } else {
        await api.seller.deleteProduct(product.id);
        router.push('/products');
        router.refresh();
      }
    } catch (err) {
      setDialogError(toApiError(err).message);
    } finally {
      setPending(false);
    }
  }

  const canSubmit =
    !publishedFromOffer && (product.status === 'DRAFT' || product.status === 'REJECTED');

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-6">
        {archived ? (
          <Alert tone="warn" title="Este producto está archivado">
            Ya no se muestra en la tienda y no admite cambios. Su historial de ventas se conserva.
          </Alert>
        ) : null}
        {product.status === 'REJECTED' && product.statusReason ? (
          <Alert tone="err" title="La plataforma rechazó esta ficha">
            {product.statusReason}
          </Alert>
        ) : null}

        <section
          aria-labelledby="ficha"
          className="space-y-4 rounded-panel border border-cloud bg-snow p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="ficha" className="text-lg font-semibold">
              Información general
            </h2>
            <ProductStatusBadge status={product.status} />
          </div>
          {product.status === 'APPROVED' && !directPublish ? (
            <p className="text-[13px] text-steel">
              Cambiar nombre, descripción, categoría, marca o imágenes devuelve la ficha a
              moderación.
            </p>
          ) : null}
          <div aria-live="polite" className="space-y-3">
            {error ? (
              <Alert
                tone="err"
                title={
                  error.code === 'VERSION_CONFLICT' ? 'Cambios simultáneos' : 'No se pudo guardar'
                }
              >
                {error.message}
              </Alert>
            ) : null}
            {notice ? <Alert tone="ok">{notice}</Alert> : null}
          </div>

          <form noValidate onSubmit={save} className="space-y-4" key={product.version}>
            <TextField
              label="Nombre"
              name="name"
              required
              defaultValue={product.name}
              maxLength={160}
              error={fieldError(error, 'name')}
            />
            <TextareaField
              label="Descripción"
              name="description"
              required
              rows={6}
              defaultValue={product.description}
              maxLength={5000}
              error={fieldError(error, 'description')}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                label="Categoría"
                name="categoryId"
                required
                defaultValue={product.category.id}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </SelectField>
              <SelectField label="Marca" name="brandId" defaultValue={product.brand?.id ?? ''}>
                <option value="">Sin marca</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </SelectField>
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-cloud pt-4">
              {canSubmit ? (
                <Button variant="secondary" onClick={() => void submit()} disabled={pending}>
                  <Rocket className="size-4" aria-hidden="true" />
                  {directPublish ? 'Publicar ficha' : 'Enviar ficha a moderación'}
                </Button>
              ) : null}
              <Button type="submit" loading={pending} disabled={archived}>
                <Save className="size-4" aria-hidden="true" />
                Guardar ficha
              </Button>
            </div>
          </form>
        </section>

        {offer}

        <div className="rounded-panel border border-cloud bg-snow p-5">
          <VariantEditor product={product} onChange={setProduct} />
        </div>
      </div>

      <div className="min-w-0 space-y-6">
        <div className="rounded-panel border border-cloud bg-snow p-5">
          <MediaManager product={product} onChange={setProduct} layout="panel" />
        </div>

        <section
          aria-labelledby="peligro"
          className="space-y-3 rounded-panel border border-cloud bg-snow p-5"
        >
          <h2 id="peligro" className="text-lg font-semibold">
            Retirar o eliminar
          </h2>
          <p className="text-[13px] text-steel">
            <strong>Archivar</strong> lo saca de la tienda y conserva su historial.{' '}
            <strong>Eliminar</strong> borra ficha, variantes e imágenes, y solo es posible si nunca
            tuvo ofertas, stock ni ventas.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={archived || pending}
              onClick={() => setConfirming('archive')}
            >
              <Archive className="size-4" aria-hidden="true" />
              {archived ? 'Ya está archivado' : 'Archivar producto'}
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={pending}
              onClick={() => setConfirming('delete')}
            >
              <Trash2 className="size-4" aria-hidden="true" />
              Eliminar producto
            </Button>
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={confirming === 'archive'}
        onClose={closeConfirm}
        onConfirm={() => void confirmAction()}
        title="¿Archivar este producto?"
        description={`«${product.name}» dejará de mostrarse en la tienda.`}
        confirmLabel="Sí, archivar"
        tone="neutral"
        pending={pending}
        error={dialogError}
      >
        <p>El historial de ventas, el stock y los reportes se conservan.</p>
        <p>Un producto archivado no se puede volver a publicar.</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirming === 'delete'}
        onClose={closeConfirm}
        onConfirm={() => void confirmAction()}
        title="¿Eliminar definitivamente?"
        description={`Se borrará «${product.name}» con sus variantes e imágenes.`}
        confirmLabel="Sí, eliminar"
        pending={pending}
        error={dialogError}
      >
        <p>Esta acción no se puede deshacer.</p>
        <p>Si el producto ya tuvo ofertas, stock o ventas no se podrá eliminar: archívalo.</p>
      </ConfirmDialog>
    </div>
  );
}
