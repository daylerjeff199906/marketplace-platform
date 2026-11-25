/**
 * WhatsApp como canal de pedido (modo vitrina). Funciones puras para que API, tienda y pruebas usen lo mismo.
 * Un número se guarda SOLO con dígitos y código de país (p. ej. 51999888777), el formato que pide wa.me.
 */

/**
 * Normaliza un teléfono escrito por una persona («+51 999 888 777», «999-888-777», «(01) 555 1234»…) a dígitos con
 * código de país. Un celular peruano de 9 dígitos (empieza con 9) recibe el 51. Devuelve null si no parece un número
 * (8 a 15 dígitos).
 */
export function normalizeWhatsapp(input: string | null | undefined): string | null {
  if (!input) return null;
  let digits = input.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2); // 0051… → 51…
  if (/^9\d{8}$/.test(digits)) digits = `51${digits}`;
  return /^\d{8,15}$/.test(digits) ? digits : null;
}

/** Número que se muestra al público: el WhatsApp propio del negocio o, si no tiene, su teléfono de contacto. */
export function effectiveWhatsapp(m: {
  whatsappNumber: string | null;
  contactPhone: string | null;
}): string | null {
  return m.whatsappNumber ?? normalizeWhatsapp(m.contactPhone);
}

/** Enlace de WhatsApp con el mensaje ya escrito. */
export function whatsappLink(number: string, text: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

/** Mensaje de pedido: producto, variante, precio y enlace a la ficha para que el negocio sepa exactamente qué es. */
export function orderMessage(input: {
  merchantName: string;
  productName: string;
  variant?: string | null;
  /** Precio ya formateado (p. ej. «S/ 129,90»). */
  price?: string | null;
  url: string;
}): string {
  const what = input.variant ? `${input.productName} (${input.variant})` : input.productName;
  return [
    `Hola ${input.merchantName}, quiero pedir: ${what}${input.price ? ` — ${input.price}` : ''}.`,
    `Lo vi aquí: ${input.url}`,
    '¿Está disponible?',
  ].join('\n');
}

/** Mensaje genérico para escribir a una tienda. */
export function storeMessage(merchantName: string, url: string): string {
  return `Hola ${merchantName}, vi su tienda en ${url} y quisiera hacer un pedido.`;
}
