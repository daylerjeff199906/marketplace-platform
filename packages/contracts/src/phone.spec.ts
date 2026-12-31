import { describe, expect, it } from 'vitest';
import { joinPhone, splitPhone } from './phone.js';
import { normalizeWhatsapp } from './whatsapp.js';

describe('teléfono con país', () => {
  it('separa los formatos que ya hay guardados', () => {
    const peru = { iso: 'PE', number: '999888777' };
    expect(splitPhone('+51 999 888 777')).toEqual(peru);
    expect(splitPhone('51999888777')).toEqual(peru);
    expect(splitPhone('999 888 777')).toEqual(peru);
    expect(splitPhone('0051999888777')).toEqual(peru);
    expect(splitPhone('+593 99 123 4567')).toEqual({ iso: 'EC', number: '991234567' });
    expect(splitPhone('')).toEqual({ iso: 'PE', number: '' });
  });

  it('conserva un código de país que no está en la lista', () => {
    const parts = splitPhone('+380622888662');
    expect(parts).toEqual({ iso: null, number: '380622888662' });
    expect(joinPhone(parts)).toBe('+380622888662');
  });

  it('une el número como lo esperan los validadores', () => {
    expect(joinPhone({ iso: 'PE', number: '999 888 777' })).toBe('+51999888777');
    expect(joinPhone({ iso: 'BR', number: '92 99123-4567' })).toBe('+5592991234567');
    expect(joinPhone({ iso: 'PE', number: '' })).toBe('');
    expect(joinPhone({ iso: 'PE', number: '+35' })).toBe('+35');
    expect(normalizeWhatsapp(joinPhone({ iso: 'PE', number: '999888777' }))).toBe('51999888777');
  });
});
