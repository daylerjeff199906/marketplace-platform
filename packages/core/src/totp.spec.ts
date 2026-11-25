import { describe, expect, it } from 'vitest';
import {
  base32Decode,
  base32Encode,
  generateRecoveryCode,
  generateTotpSecret,
  hotp,
  normalizeRecoveryCode,
  otpauthUri,
  totpCode,
  verifyTotp,
} from './totp.js';

// Secreto ASCII "12345678901234567890" de los vectores de la RFC 4226/6238 (SHA-1).
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('totp', () => {
  it('HOTP coincide con los vectores de la RFC 4226', () => {
    const secret = Buffer.from('12345678901234567890');
    const expected = [
      '755224',
      '287082',
      '359152',
      '969429',
      '338314',
      '254676',
      '287922',
      '162583',
    ];
    expected.forEach((code, counter) => expect(hotp(secret, counter)).toBe(code));
  });

  it('TOTP coincide con los vectores de la RFC 6238 (6 dígitos)', () => {
    expect(totpCode(RFC_SECRET, 59_000)).toBe('287082');
    expect(totpCode(RFC_SECRET, 1_111_111_109_000)).toBe('081804');
    expect(totpCode(RFC_SECRET, 1_234_567_890_000)).toBe('005924');
  });

  it('base32 es reversible y tolera espacios y minúsculas', () => {
    const raw = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 7, 8, 9]);
    expect(base32Decode(base32Encode(raw)).equals(raw)).toBe(true);
    expect(
      base32Decode(
        base32Encode(raw)
          .toLowerCase()
          .replace(/(.{4})/g, '$1 '),
      ).equals(raw),
    ).toBe(true);
    expect(() => base32Decode('no*es*base32')).toThrow();
  });

  it('el secreto generado son 160 bits', () => {
    const s = generateTotpSecret();
    expect(s).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(s)).toHaveLength(20);
  });

  it('acepta ±1 paso, rechaza más y rechaza formatos inválidos', () => {
    const now = 1_700_000_000_000;
    const code = totpCode(RFC_SECRET, now);
    expect(verifyTotp(RFC_SECRET, code, now)).not.toBeNull();
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now - 30_000), now)).not.toBeNull();
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now + 30_000), now)).not.toBeNull();
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now - 90_000), now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, '12345', now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, 'abcdef', now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, code.slice(0, 3) + ' ' + code.slice(3), now)).not.toBeNull();
  });

  it('un código no se puede reutilizar (ni uno anterior al último usado)', () => {
    const now = 1_700_000_000_000;
    const step = verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now), now)!;
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now), now, step)).toBeNull();
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now - 30_000), now, step)).toBeNull();
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now + 30_000), now, step)).toBe(step + 1);
  });

  it('otpauth incluye emisor, cuenta y parámetros', () => {
    const uri = otpauthUri({
      issuer: 'Ayni',
      account: 'admin@example.test',
      secretBase32: RFC_SECRET,
    });
    expect(uri.startsWith('otpauth://totp/Ayni:admin%40example.test?')).toBe(true);
    expect(uri).toContain(`secret=${RFC_SECRET}`);
    expect(uri).toContain('issuer=Ayni');
    expect(uri).toContain('digits=6');
    expect(uri).toContain('period=30');
  });

  it('los códigos de recuperación son legibles y se normalizan', () => {
    const code = generateRecoveryCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
    expect(normalizeRecoveryCode(` ${code.toLowerCase()} `)).toBe(code.replace('-', ''));
  });
});
