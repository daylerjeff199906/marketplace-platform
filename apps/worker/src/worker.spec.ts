import { describe, expect, it } from 'vitest';
import { backoffMs } from './outbox.js';
import { templates } from './templates.js';

describe('backoff', () => {
  it('crece exponencialmente con tope de 15 minutos', () => {
    expect(backoffMs(1)).toBe(5_000);
    expect(backoffMs(2)).toBe(10_000);
    expect(backoffMs(3)).toBe(20_000);
    expect(backoffMs(30)).toBe(15 * 60_000);
  });
});

describe('plantillas', () => {
  it('escapan HTML en datos del usuario', () => {
    const mail = templates.merchantRejected('App', '<script>alert(1)</script>', 'motivo "x"');
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
  });
  it('las plantillas de catálogo escapan nombre y motivo', () => {
    const mail = templates.productRejected(
      'App',
      '<b>Zapatilla</b>',
      'Imagen "borrosa" <x>',
      'https://example.test',
    );
    expect(mail.html).not.toContain('<b>Zapatilla</b>');
    expect(mail.html).toContain('&lt;b&gt;Zapatilla&lt;/b&gt;');
    expect(mail.text).toContain('Motivo: Imagen "borrosa" <x>');
    const listing = templates.listingApproved(
      'App',
      'Zapatilla',
      'SKU-1',
      'https://example.test/products',
    );
    expect(listing.subject).toBe('Tu oferta fue aprobada');
    expect(listing.text).toContain('SKU-1');
  });
  it('incluyen el enlace en texto plano y HTML', () => {
    const mail = templates.passwordReset(
      'App',
      'Ana',
      'https://example.test/restablecer?token=abc',
    );
    expect(mail.text).toContain('https://example.test/restablecer?token=abc');
    expect(mail.html).toContain('href="https://example.test/restablecer?token=abc"');
  });
});
