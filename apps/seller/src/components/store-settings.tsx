'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import type { StoreSettingsDto } from '@marketplace/contracts';
import {
  Alert,
  Button,
  CheckboxField,
  ConfirmDialog,
  TextareaField,
  TextField,
} from '@marketplace/ui';

const msg = (e: unknown) => (e instanceof ApiError ? e.message : 'Ocurrió un error inesperado.');

/** Logo y datos públicos de la tienda: lo que ven los compradores en tu ficha. */
export function StoreSettings({
  store,
  name,
  canEdit,
  catalogMode = false,
}: {
  store: StoreSettingsDto;
  name: string;
  canEdit: boolean;
  /** Modo vitrina: sin umbral de stock; el WhatsApp es el canal de pedido. */
  catalogMode?: boolean;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'seller' }).seller;
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<'logo' | 'save' | 'visibility' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmLogo, setConfirmLogo] = useState(false);

  async function uploadLogo(file: File | undefined) {
    if (!file) return;
    if (file.size > 1_048_576) {
      setError('El logo supera 1 MB.');
      return;
    }
    setPending('logo');
    setError(null);
    setNotice(null);
    try {
      await api.setLogo(file);
      setNotice('Logo actualizado.');
      router.refresh();
    } catch (e) {
      setError(msg(e));
    } finally {
      setPending(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function removeLogo() {
    setPending('logo');
    setError(null);
    try {
      await api.removeLogo();
      setNotice('Logo eliminado.');
      router.refresh();
    } catch (e) {
      setError(msg(e));
    } finally {
      setPending(null);
    }
  }

  async function setVisibility(enabled: boolean) {
    setPending('visibility');
    setError(null);
    setNotice(null);
    try {
      await api.updateStore({ publicStoreEnabled: enabled });
      setNotice(
        enabled
          ? 'Tu negocio vuelve a mostrarse en la tienda pública.'
          : 'Tu negocio ya no se muestra al público. Sigues usando todo tu panel.',
      );
      router.refresh();
    } catch (err) {
      setError(msg(err));
    } finally {
      setPending(null);
    }
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const val = (k: string) => String(d.get(k) ?? '').trim() || null;
    setPending('save');
    setError(null);
    setNotice(null);
    try {
      await api.updateStore({
        description: val('description'),
        shippingPolicy: val('shippingPolicy'),
        returnPolicy: val('returnPolicy'),
        businessHours: val('businessHours'),
        whatsappNumber: val('whatsappNumber'),
        lowStockThreshold: Math.max(
          0,
          Math.min(1000, Number(d.get('lowStockThreshold') ?? store.lowStockThreshold) || 0),
        ),
      });
      setNotice('Cambios guardados.');
      router.refresh();
    } catch (err) {
      setError(msg(err));
    } finally {
      setPending(null);
    }
  }

  const logoUrl = store.logoSha256
    ? `/api/v1/merchants/${store.slug}/logo?v=${store.logoSha256.slice(0, 12)}`
    : null;
  return (
    <div className="space-y-6">
      {error ? <Alert tone="err">{error}</Alert> : null}
      {notice ? <Alert tone="ok">{notice}</Alert> : null}
      {!canEdit ? (
        <Alert tone="info">
          Tu rol puede ver estos datos; solo propietarios y gerentes los editan.
        </Alert>
      ) : null}

      <section
        className="rounded-panel border border-cloud bg-snow p-5"
        aria-labelledby="visibilidad"
      >
        <h2 id="visibilidad" className="text-lg font-semibold">
          Visibilidad
        </h2>
        <CheckboxField
          className="mt-3"
          label={
            <span>
              <span className="block font-medium">Mostrar mi negocio en la tienda pública</span>
              <span className="block text-[13px] text-fog">
                Apágalo si solo quieres usar el panel para llevar tu inventario, clientes y compras.
              </span>
            </span>
          }
          checked={store.publicStoreEnabled}
          disabled={!canEdit || pending !== null}
          onChange={(e) => void setVisibility(e.target.checked)}
        />
        {store.publicStoreEnabled ? null : (
          <Alert tone="info" className="mt-4" title="Modo interno activado">
            Tu tienda y tus productos no aparecen en el catálogo, la búsqueda ni las páginas
            públicas, y nadie puede consultarte desde la web. Los datos de abajo se guardan, pero no
            se muestran.
          </Alert>
        )}
      </section>

      <section className="rounded-panel border border-cloud bg-snow p-5" aria-labelledby="logo">
        <h2 id="logo" className="text-lg font-semibold">
          Logo
        </h2>
        <div className="mt-4 flex flex-wrap items-center gap-5">
          <span className="flex size-24 items-center justify-center overflow-hidden rounded-input border border-cloud bg-paper">
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logoUrl} alt={`Logo de ${name}`} className="size-full object-cover" />
            ) : (
              <span className="px-2 text-center text-[12px] text-fog">Sin logo</span>
            )}
          </span>
          <div className="space-y-2 text-[14px] text-steel">
            <p>JPEG, PNG o WebP, hasta 1 MB. Se recomienda una imagen cuadrada.</p>
            {canEdit ? (
              <div className="flex flex-wrap gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  id="logo-file"
                  onChange={(e) => void uploadLogo(e.target.files?.[0])}
                />
                <Button
                  variant="secondary"
                  loading={pending === 'logo'}
                  onClick={() => fileRef.current?.click()}
                >
                  {logoUrl ? 'Cambiar logo' : 'Subir logo'}
                </Button>
                {logoUrl ? (
                  <Button
                    variant="ghost"
                    onClick={() => setConfirmLogo(true)}
                    disabled={pending !== null}
                  >
                    Quitar
                  </Button>
                ) : null}
              </div>
            ) : null}
            <p className="text-[13px] text-fog">
              El logo se muestra solo cuando tu tienda está aprobada.
            </p>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={confirmLogo}
        onClose={() => setConfirmLogo(false)}
        onConfirm={() => void removeLogo().then(() => setConfirmLogo(false))}
        title="¿Quitar el logo?"
        description="Tu tienda se mostrará sin logo hasta que subas otro."
        confirmLabel="Sí, quitar"
        pending={pending === 'logo'}
      />

      <form
        noValidate
        onSubmit={(e) => void save(e)}
        className="space-y-4 rounded-panel border border-cloud bg-snow p-5"
      >
        <h2 className="text-lg font-semibold">Datos públicos</h2>
        <TextField
          label="WhatsApp para pedidos"
          name="whatsappNumber"
          type="tel"
          defaultValue={store.whatsappNumber ? `+${store.whatsappNumber}` : ''}
          placeholder="+51 999 888 777"
          hint={
            store.publicWhatsapp && !store.whatsappNumber
              ? `Si lo dejas vacío usamos tu teléfono de contacto (+${store.publicWhatsapp}).`
              : 'Los clientes te escriben a este número desde el botón «Pedir por WhatsApp».'
          }
          disabled={!canEdit}
        />
        <TextareaField
          label="Descripción de la tienda"
          name="description"
          defaultValue={store.description ?? ''}
          maxLength={600}
          disabled={!canEdit}
        />
        <TextField
          label="Horario de atención"
          name="businessHours"
          defaultValue={store.businessHours ?? ''}
          maxLength={300}
          placeholder="Lun a Vie 9:00–18:00"
          disabled={!canEdit}
        />
        <TextareaField
          label="Política de envíos"
          name="shippingPolicy"
          defaultValue={store.shippingPolicy ?? ''}
          maxLength={2000}
          disabled={!canEdit}
        />
        <TextareaField
          label="Política de cambios y devoluciones"
          name="returnPolicy"
          defaultValue={store.returnPolicy ?? ''}
          maxLength={2000}
          disabled={!canEdit}
        />
        {catalogMode ? null : (
          <TextField
            label="Umbral de stock crítico (unidades)"
            name="lowStockThreshold"
            type="number"
            min={0}
            max={1000}
            defaultValue={store.lowStockThreshold}
            hint="Una oferta con esta cantidad disponible o menos se marca como crítica en el inventario y el dashboard."
            disabled={!canEdit}
          />
        )}
        {canEdit ? (
          <Button type="submit" loading={pending === 'save'}>
            Guardar cambios
          </Button>
        ) : null}
      </form>
    </div>
  );
}
