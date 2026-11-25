'use client';

import { useState } from 'react';
import { normalizeWhatsapp, whatsappLink } from '@marketplace/contracts';
import { Button, buttonClasses } from '@marketplace/ui';

/**
 * Enlace de activación recién generado: se muestra una sola vez. El administrador puede copiarlo o mandarlo
 * por WhatsApp (mensaje ya escrito) cuando el correo no es el canal adecuado.
 */
export function SetupLinkShare({
  url,
  ownerName,
  merchantName,
  phone,
}: {
  url: string;
  ownerName: string;
  merchantName: string;
  /** Teléfono / WhatsApp del titular, si se conoce. */
  phone?: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const number = normalizeWhatsapp(phone);
  const message = `Hola ${ownerName}, ya creamos tu negocio "${merchantName}". Activa tu cuenta aquí (el enlace es personal y vence en 7 días): ${url}`;
  const href = number
    ? whatsappLink(number, message)
    : `https://wa.me/?text=${encodeURIComponent(message)}`;

  return (
    <div className="space-y-3">
      <label htmlFor="setup-url" className="block text-sm font-medium">
        Enlace de activación
      </label>
      <input
        id="setup-url"
        readOnly
        value={url}
        onFocus={(e) => e.currentTarget.select()}
        className="block w-full rounded-input border border-mist bg-paper px-3.5 py-2.5 text-[13px]"
      />
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onClick={() => {
            void navigator.clipboard.writeText(url).then(() => setCopied(true));
          }}
        >
          {copied ? 'Copiado' : 'Copiar enlace'}
        </Button>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClasses('secondary')}
        >
          Enviar por WhatsApp
        </a>
      </div>
      <p className="text-[13px] text-steel">
        Solo se muestra ahora. Si lo pierdes, genera uno nuevo desde el detalle del negocio; el
        anterior queda sin efecto.
      </p>
    </div>
  );
}
