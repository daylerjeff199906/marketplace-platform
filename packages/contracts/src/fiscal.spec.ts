import { describe, expect, it } from 'vitest';
import {
  RETURN_TRANSITIONS,
  buildInvoiceLines,
  canTransitionReturn,
  creditNoteSeriesFor,
  documentTypeFor,
  formatInvoiceNumber,
  returnableQuantity,
  type ReturnStatus,
} from './fiscal.js';

describe('líneas del comprobante (IGV incluido, BigInt)', () => {
  it('base = total − IGV y los totales del documento son la suma de las líneas', () => {
    const r = buildInvoiceLines([
      { description: 'A', quantity: 2, unitPriceMinor: 10_000n },
      { description: 'Servicio de envío', quantity: 1, unitPriceMinor: 1_500n },
    ]);
    expect(r.lines[0]).toMatchObject({
      totalMinor: 20_000n,
      taxMinor: 3_051n,
      taxableBaseMinor: 16_949n,
    });
    expect(r.totalMinor).toBe(21_500n);
    expect(r.subtotalMinor + r.taxMinor).toBe(r.totalMinor); // nunca descuadra por redondeo
  });

  it('sin descuadres con importes que redondean mal', () => {
    for (const price of [1n, 7n, 99n, 333n, 12_345n, 99_999n]) {
      const r = buildInvoiceLines([
        { description: 'x', quantity: 3, unitPriceMinor: price },
        { description: 'y', quantity: 1, unitPriceMinor: price + 1n },
      ]);
      expect(r.subtotalMinor + r.taxMinor).toBe(r.totalMinor);
      for (const l of r.lines) expect(l.taxableBaseMinor + l.taxMinor).toBe(l.totalMinor);
    }
  });
});

describe('tipo de documento y numeración', () => {
  it('RUC → factura; DNI, CE o sin documento → boleta', () => {
    expect(documentTypeFor('RUC')).toBe('FACTURA');
    expect(documentTypeFor('DNI')).toBe('BOLETA');
    expect(documentTypeFor('CE')).toBe('BOLETA');
    expect(documentTypeFor('NONE')).toBe('BOLETA');
  });
  it('la nota de crédito sigue la serie del documento original', () => {
    expect(creditNoteSeriesFor('FACTURA')).toBe('FC01');
    expect(creditNoteSeriesFor('BOLETA')).toBe('BC01');
  });
  it('formatea serie-correlativo y devuelve null sin numeración', () => {
    expect(formatInvoiceNumber('F001', 12)).toBe('F001-00000012');
    expect(formatInvoiceNumber(null, null)).toBeNull();
  });
});

describe('devoluciones', () => {
  it('máquina de estados: los estados finales no avanzan y no se salta la recepción', () => {
    for (const s of ['REJECTED', 'CANCELED', 'REFUNDED', 'CLOSED'] as ReturnStatus[]) {
      expect(RETURN_TRANSITIONS[s]).toHaveLength(0);
    }
    expect(canTransitionReturn('REQUESTED', 'APPROVED')).toBe(true);
    expect(canTransitionReturn('REQUESTED', 'RECEIVED')).toBe(false);
    expect(canTransitionReturn('APPROVED', 'REFUNDED')).toBe(false); // primero se recibe
    expect(canTransitionReturn('RECEIVED', 'REFUNDED')).toBe(true);
  });
  it('unidades devolvibles nunca son negativas', () => {
    expect(returnableQuantity(3, 1)).toBe(2);
    expect(returnableQuantity(3, 3)).toBe(0);
    expect(returnableQuantity(3, 5)).toBe(0);
  });
});
