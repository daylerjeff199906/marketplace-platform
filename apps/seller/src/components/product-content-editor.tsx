'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Archive, Trash2 } from 'lucide-react';
import { createApiClient, type ApiError } from '@marketplace/api-client';
import type { ProductDto } from '@marketplace/contracts';
import {
  Alert,
  Button,
  ConfirmDialog,
  ProductStatusBadge,
  SectionHeading,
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
}: {
  initial: ProductDto;
  categories: { id: string; label: string }[];
  brands: { id: string; name: string }[];
  directPublish?: boolean;
  /** El botón «Publicar producto» de la oferta ya envía la ficha: no se repite aquí. */
  publishedFromOffer?: boolean;
}) {
  const api = createApiClient({ app: 'seller' });
  const router = useRouter();
  const [product, setProduct] = useState(initial);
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

  return (
    <section
      aria-labelledby="ficha"
      className="space-y-6 rounded-panel border border-cloud bg-snow p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="ficha" className="text-lg font-semibold">
          Ficha del producto (global)
        </h2>
        <ProductStatusBadge status={product.status} />
      </div>
      <p className="text-steel">
        Esta ficha la ven todos los comercios que ofrecen el mismo artículo. Solo tú puedes
        editarla.
        {product.status === 'APPROVED'
          ? ' Cambiar nombre, descripción, categoría, marca o imágenes la devuelve a moderación.'
          : ''}
      </p>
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
      <div aria-live="polite" className="space-y-3">
        {error ? (
          <Alert
            tone="err"
            title={error.code === 'VERSION_CONFLICT' ? 'Cambios simultáneos' : 'No se pudo guardar'}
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
        <TextareaField
          label="Descripción"
          name="description"
          required
          rows={6}
          defaultValue={product.description}
          maxLength={5000}
          error={fieldError(error, 'description')}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={pending} disabled={archived}>
            Guardar ficha
          </Button>
          {!publishedFromOffer && (product.status === 'DRAFT' || product.status === 'REJECTED') ? (
            <Button variant="secondary" onClick={() => void submit()} disabled={pending}>
              {directPublish ? 'Publicar ficha' : 'Enviar ficha a moderación'}
            </Button>
          ) : null}
        </div>
      </form>

      <VariantEditor product={product} onChange={setProduct} />
      <MediaManager product={product} onChange={setProduct} />

      <section aria-labelledby="peligro" className="space-y-4 border-t border-cloud pt-6">
        <SectionHeading
          as="h3"
          id="peligro"
          icon={<Archive />}
          title="Retirar o eliminar"
          description="Archiva el producto para sacarlo de la tienda conservando su historial, o elimínalo por completo si nunca se vendió."
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2 rounded-panel border border-cloud p-4">
            <p className="font-medium">Archivar</p>
            <p className="text-[13px] text-steel">
              Deja de mostrarse en la tienda. Los pedidos, el stock y los reportes siguen intactos.
              No se puede volver a publicar.
            </p>
            <Button
              variant="secondary"
              size="sm"
              disabled={archived || pending}
              onClick={() => setConfirming('archive')}
            >
              <Archive className="size-4" aria-hidden="true" />
              {archived ? 'Ya está archivado' : 'Archivar producto'}
            </Button>
          </div>
          <div className="space-y-2 rounded-panel border border-err-fg/30 p-4">
            <p className="font-medium text-err-fg">Eliminar definitivamente</p>
            <p className="text-[13px] text-steel">
              Borra la ficha, sus variantes e imágenes. Solo es posible si nunca tuvo ofertas, stock
              ni ventas; si no, archívalo.
            </p>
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
        </div>
      </section>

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
    </section>
  );
}
