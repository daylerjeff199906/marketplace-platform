'use client';

import { useState, type FormEvent } from 'react';
import { createApiClient } from '@marketplace/api-client';
import { normalizeWhatsapp, whatsappLink } from '@marketplace/contracts';
import { Button, Dialog, TextField, buttonClasses } from '@marketplace/ui';

/**
 * «Pedir por WhatsApp». Antes de abrir el chat se piden nombre y teléfono para que el negocio sepa quién consulta y
 * pueda responder (queda en su libreta de clientes). Es opcional: se puede seguir sin dejar datos.
 * El mensaje puede llevar `{url}`: se reemplaza por la dirección de la página al abrir (así el negocio recibe el enlace
 * exacto del producto sin que el servidor deba conocer el dominio público).
 */
export function WhatsAppButton({
  number,
  message,
  merchantSlug,
  productSlug,
  label = 'Pedir por WhatsApp',
  variant = 'primary',
  className = '',
}: {
  number: string;
  message: string;
  /** Tienda a la que se registra la consulta. */
  merchantSlug: string;
  productSlug?: string;
  label?: string;
  variant?: 'primary' | 'secondary';
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<{ name?: string; phone?: string }>({});

  function openChat() {
    window.open(
      whatsappLink(number, message.replace('{url}', window.location.href)),
      '_blank',
      'noopener,noreferrer',
    );
    setOpen(false);
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const name = String(d.get('name') ?? '').trim();
    const phone = String(d.get('phone') ?? '').trim();
    const next: { name?: string; phone?: string } = {};
    if (name.length < 2) next.name = 'Ingresa tu nombre';
    if (!normalizeWhatsapp(phone)) next.phone = 'Ingresa un teléfono válido (ej. 987654321)';
    setError(next);
    if (next.name || next.phone) return;
    // El registro no bloquea la consulta: si falla, el chat se abre igual.
    createApiClient({ app: 'storefront' })
      .public.inquire(merchantSlug, { name, phone, ...(productSlug ? { productSlug } : {}) })
      .catch(() => undefined);
    openChat();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError({});
          setOpen(true);
        }}
        className={buttonClasses(variant, 'md', `gap-2 ${className}`)}
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden="true">
          <path d="M12.04 2a9.9 9.9 0 0 0-8.5 14.9L2 22l5.25-1.5A9.9 9.9 0 1 0 12.04 2Zm0 18.1a8.2 8.2 0 0 1-4.2-1.15l-.3-.18-3.1.89.9-3.02-.2-.31A8.2 8.2 0 1 1 12.04 20.1Zm4.5-6.1c-.25-.12-1.46-.72-1.69-.8-.23-.09-.39-.12-.56.12-.17.25-.64.8-.78.97-.14.17-.29.19-.54.06a6.7 6.7 0 0 1-3.34-2.92c-.25-.43.25-.4.72-1.34.08-.17.04-.31-.02-.43-.06-.12-.56-1.35-.77-1.85-.2-.48-.4-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.23.25-.87.85-.87 2.07s.89 2.4 1.01 2.57c.12.17 1.75 2.67 4.23 3.74 1.57.68 2.19.74 2.98.62.48-.07 1.46-.6 1.67-1.17.2-.58.2-1.07.14-1.17-.06-.1-.23-.17-.48-.29Z" />
        </svg>
        {label}
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Antes de escribir al negocio"
        description="Déjanos tu nombre y teléfono para que puedan responderte. Solo los ve este negocio."
      >
        <form noValidate onSubmit={submit} className="space-y-4">
          <TextField
            label="Tu nombre"
            name="name"
            required
            maxLength={120}
            autoComplete="name"
            error={error.name}
          />
          <TextField
            label="Tu teléfono"
            name="phone"
            type="tel"
            inputMode="tel"
            required
            maxLength={30}
            autoComplete="tel"
            error={error.phone}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={openChat}>
              Escribir sin dejar datos
            </Button>
            <Button type="submit">Continuar a WhatsApp</Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
