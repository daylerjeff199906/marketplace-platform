/**
 * Teléfono con selector de país. Funciones puras: el campo de las apps separa el número en país + número local y lo
 * vuelve a unir como «+51999888777», que es lo que entienden los validadores y `normalizeWhatsapp`.
 */
export const PHONE_COUNTRIES = [
  { iso: 'PE', name: 'Perú', dial: '51' },
  { iso: 'CO', name: 'Colombia', dial: '57' },
  { iso: 'BR', name: 'Brasil', dial: '55' },
  { iso: 'EC', name: 'Ecuador', dial: '593' },
  { iso: 'BO', name: 'Bolivia', dial: '591' },
  { iso: 'CL', name: 'Chile', dial: '56' },
  { iso: 'AR', name: 'Argentina', dial: '54' },
  { iso: 'VE', name: 'Venezuela', dial: '58' },
  { iso: 'MX', name: 'México', dial: '52' },
  { iso: 'US', name: 'Estados Unidos', dial: '1' },
  { iso: 'ES', name: 'España', dial: '34' },
] as const;

export type PhoneCountryIso = (typeof PHONE_COUNTRIES)[number]['iso'];

export interface PhoneParts {
  /** null: país fuera de la lista; `number` lleva entonces el código de país. */
  iso: PhoneCountryIso | null;
  number: string;
}

/** Separa un número guardado o pegado («+51 999 888 777», «51999888777», «999888777»). Sin código de país, es de Perú. */
export function splitPhone(value: string): PhoneParts {
  let digits = value.replace(/\D/g, '');
  const international =
    value.trim().startsWith('+') || digits.startsWith('00') || digits.length > 9;
  if (!international) return { iso: 'PE', number: digits };
  if (digits.startsWith('00')) digits = digits.slice(2);
  const country = PHONE_COUNTRIES.find((c) => digits.startsWith(c.dial));
  return country
    ? { iso: country.iso, number: digits.slice(country.dial.length) }
    : { iso: null, number: digits };
}

/** Une país y número: «+<código><número>», o cadena vacía si no hay número. */
export function joinPhone({ iso, number }: PhoneParts): string {
  const digits = number.replace(/\D/g, '');
  if (!digits) return '';
  const country = PHONE_COUNTRIES.find((c) => c.iso === iso);
  // Un «+» escrito a mano significa que el número ya trae su código de país.
  if (!country || number.startsWith('+')) return `+${digits}`;
  return `+${country.dial}${digits.replace(/^0+/, '')}`;
}
