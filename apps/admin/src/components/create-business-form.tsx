'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import {
  Alert,
  Button,
  Card,
  SelectField,
  TextField,
  buttonClasses,
  PhoneField,
} from '@marketplace/ui';
import { SetupLinkShare } from './setup-link-share';

type Created = {
  merchantId: string;
  name: string;
  ownerEmail: string;
  ownerHadAccount: boolean;
  setupUrl: string | null;
  ownerName: string;
  phone: string;
};

/** Alta de un negocio por el administrador: crea el comercio aprobado y su titular; el titular activa su cuenta con un enlace. */
export function CreateBusinessForm() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [created, setCreated] = useState<Created | null>(null);
  const [formKey, setFormKey] = useState(0);
  const fieldError = (name: string) => error?.fieldErrors[name]?.[0];

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const text = (k: string) => String(data.get(k) ?? '').trim();
    const whatsapp = text('whatsappNumber');
    const slug = text('slug');
    setPending(true);
    setError(null);
    try {
      const result = await createApiClient({ app: 'admin' }).admin.createBusiness({
        name: text('name'),
        ownerName: text('ownerName'),
        ownerEmail: text('ownerEmail'),
        contactPhone: text('contactPhone'),
        sellerKind: text('sellerKind') as 'INDIVIDUAL' | 'BUSINESS' | 'ONLINE_STORE',
        ...(whatsapp ? { whatsappNumber: whatsapp } : {}),
        ...(slug ? { slug } : {}),
      });
      setCreated({
        ...result,
        ownerName: text('ownerName'),
        phone: whatsapp || text('contactPhone'),
      });
    } catch (err) {
      setError(
        err instanceof ApiError ? err : new ApiError(0, 'NETWORK', 'Ocurrió un error inesperado.'),
      );
    } finally {
      setPending(false);
    }
  }

  if (created) {
    return (
      <Card className="max-w-[640px] space-y-5">
        <Alert tone="ok" title={`Negocio «${created.name}» creado`}>
          {created.setupUrl
            ? `Enviamos un correo de activación a ${created.ownerEmail}. También puedes compartir el enlace por WhatsApp.`
            : `${created.ownerEmail} ya tenía una cuenta: le avisamos por correo y entra con su contraseña de siempre.`}
        </Alert>
        {created.setupUrl ? (
          <SetupLinkShare
            url={created.setupUrl}
            ownerName={created.ownerName}
            merchantName={created.name}
            phone={created.phone}
          />
        ) : null}
        <div className="flex flex-wrap gap-2 border-t border-cloud pt-4">
          <Link href={`/merchants/${created.merchantId}`} className={buttonClasses('primary')}>
            Ver el negocio
          </Link>
          <Button
            variant="secondary"
            onClick={() => {
              setCreated(null);
              setFormKey((k) => k + 1);
            }}
          >
            Crear otro negocio
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <Card className="max-w-[640px]">
      <form key={formKey} method="post" noValidate onSubmit={onSubmit} className="space-y-5">
        {error ? (
          <Alert tone="err" title="No pudimos crear el negocio">
            {error.message}
          </Alert>
        ) : null}
        <fieldset className="space-y-4">
          <legend className="mb-1 text-[15px] font-semibold">Negocio</legend>
          <TextField label="Nombre del negocio" name="name" required error={fieldError('name')} />
          <SelectField label="Tipo de vendedor" name="sellerKind" defaultValue="INDIVIDUAL">
            <option value="INDIVIDUAL">Persona natural</option>
            <option value="BUSINESS">Empresa</option>
            <option value="ONLINE_STORE">Tienda en línea</option>
          </SelectField>
          <TextField
            label="Dirección de su tienda (opcional)"
            name="slug"
            hint="Solo minúsculas, números y guiones. Si lo dejas vacío se genera del nombre."
            error={fieldError('slug')}
          />
        </fieldset>
        <fieldset className="space-y-4">
          <legend className="mb-1 text-[15px] font-semibold">Titular</legend>
          <TextField
            label="Nombre del titular"
            name="ownerName"
            required
            error={fieldError('ownerName')}
          />
          <TextField
            label="Correo del titular"
            name="ownerEmail"
            type="email"
            required
            hint="Aquí llega el enlace para activar su cuenta."
            error={fieldError('ownerEmail')}
          />
          <PhoneField
            label="Teléfono de contacto"
            name="contactPhone"
            required
            error={fieldError('contactPhone')}
            autoComplete="off"
          />
          <PhoneField
            label="WhatsApp para pedidos (opcional)"
            name="whatsappNumber"
            hint="Si lo dejas vacío se usa el teléfono de contacto."
            error={fieldError('whatsappNumber')}
            autoComplete="off"
          />
        </fieldset>
        <Button type="submit" loading={pending}>
          Crear negocio y enviar activación
        </Button>
      </form>
    </Card>
  );
}
