import { describe, expect, it } from 'vitest';
import {
  effectiveWhatsapp,
  normalizeWhatsapp,
  orderMessage,
  storeMessage,
  whatsappLink,
} from './whatsapp.js';

describe('normalizeWhatsapp', () => {
  it('deja dígitos con código de país y agrega 51 a un celular peruano', () => {
    expect(normalizeWhatsapp('+51 999 888 777')).toBe('51999888777');
    expect(normalizeWhatsapp('999-888-777')).toBe('51999888777');
    expect(normalizeWhatsapp('51999888777')).toBe('51999888777');
    expect(normalizeWhatsapp('0051 999 888 777')).toBe('51999888777');
    expect(normalizeWhatsapp('+1 (415) 555-2671')).toBe('14155552671');
  });
  it('rechaza lo que no parece un número', () => {
    for (const bad of [null, undefined, '', 'abc', '12345', '+51 ', '1'.repeat(16)]) {
      expect(normalizeWhatsapp(bad as string)).toBeNull();
    }
  });
});

describe('WhatsApp público y enlaces', () => {
  it('usa el WhatsApp propio y, si no hay, el teléfono de contacto', () => {
    expect(
      effectiveWhatsapp({ whatsappNumber: '51911222333', contactPhone: '+51 900 000 000' }),
    ).toBe('51911222333');
    expect(effectiveWhatsapp({ whatsappNumber: null, contactPhone: '+51 900 111 222' })).toBe(
      '51900111222',
    );
    expect(effectiveWhatsapp({ whatsappNumber: null, contactPhone: 'sin teléfono' })).toBeNull();
  });
  it('arma un enlace wa.me con el mensaje codificado (sin inyectar parámetros)', () => {
    const msg = orderMessage({
      merchantName: 'Andina & Co',
      productName: 'Zapatilla 42',
      variant: 'Talla: 42',
      price: 'S/ 129,90',
      url: 'https://tienda.test/producto/zapatilla',
    });
    const link = whatsappLink('51999888777', msg);
    expect(link.startsWith('https://wa.me/51999888777?text=')).toBe(true);
    expect(new URL(link).searchParams.get('text')).toBe(msg);
    expect(link).not.toContain('&Co');
    expect(msg).toContain('Zapatilla 42 (Talla: 42) — S/ 129,90');
    expect(storeMessage('Mi tienda', 'https://t.test/tiendas/x')).toContain('Mi tienda');
  });
});
