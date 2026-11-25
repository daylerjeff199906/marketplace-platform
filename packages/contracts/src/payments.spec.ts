import { describe, expect, it } from 'vitest';
import {
  PAYMENT_TRANSITIONS,
  canTransitionPayment,
  commissionReversalMinor,
  computeCommissionMinor,
  decimalStringToMinor,
  minorToDecimalString,
  type PaymentIntentStatus,
} from './payments.js';

describe('comisión del marketplace (BigInt, half-up)', () => {
  it('aplica tasa en puntos básicos con redondeo half-up', () => {
    expect(computeCommissionMinor(10_000n, 1000)).toBe(1_000n); // 10 % de S/ 100,00
    expect(computeCommissionMinor(999n, 1000)).toBe(100n); // 99,9 → 100 (half-up)
    expect(computeCommissionMinor(995n, 1000)).toBe(100n); // 99,5 → 100
    expect(computeCommissionMinor(994n, 1000)).toBe(99n); // 99,4 → 99
    expect(computeCommissionMinor(1n, 5000)).toBe(1n); // 0,5 → 1
  });

  it('suma el cargo fijo y nunca supera la base', () => {
    expect(computeCommissionMinor(10_000n, 1000, 150n)).toBe(1_150n);
    expect(computeCommissionMinor(100n, 5000, 500n)).toBe(100n); // tope = base
    expect(computeCommissionMinor(0n, 1000, 100n)).toBe(0n);
    expect(computeCommissionMinor(-5n, 1000)).toBe(0n);
  });

  it('es exacto con importes enormes (sin floats)', () => {
    const base = 999_999_999_999n;
    expect(computeCommissionMinor(base, 1234)).toBe((base * 1234n + 5_000n) / 10_000n);
  });
});

describe('reversión proporcional de la comisión en reembolsos', () => {
  const base = {
    feeMinor: 1_000n,
    grossMinor: 10_000n,
    alreadyRefundedMinor: 0n,
    alreadyReversedMinor: 0n,
  };

  it('revierte en proporción al importe devuelto', () => {
    expect(commissionReversalMinor({ ...base, refundMinor: 2_500n })).toBe(250n);
  });

  it('el reembolso que completa el total devuelve EXACTAMENTE el resto (sin deriva de redondeo)', () => {
    // 3 reembolsos de 3 333 + 3 333 + 3 334 sobre 10 000 con comisión 1 000: la suma debe ser 1 000.
    let refunded = 0n;
    let reversed = 0n;
    for (const refund of [3_333n, 3_333n, 3_334n]) {
      reversed += commissionReversalMinor({
        feeMinor: 1_000n,
        grossMinor: 10_000n,
        refundMinor: refund,
        alreadyRefundedMinor: refunded,
        alreadyReversedMinor: reversed,
      });
      refunded += refund;
    }
    expect(reversed).toBe(1_000n);
  });

  it('nunca revierte más de lo pendiente ni con comisión cero', () => {
    expect(
      commissionReversalMinor({ ...base, refundMinor: 9_999n, alreadyReversedMinor: 995n }),
    ).toBe(5n);
    expect(commissionReversalMinor({ ...base, feeMinor: 0n, refundMinor: 5_000n })).toBe(0n);
    expect(
      commissionReversalMinor({ ...base, alreadyReversedMinor: 1_000n, refundMinor: 100n }),
    ).toBe(0n);
  });
});

describe('máquina de estados del pago', () => {
  const ALL = Object.keys(PAYMENT_TRANSITIONS) as PaymentIntentStatus[];

  it('FAILED y CANCELED son terminales: un rechazo nunca pasa a aprobado', () => {
    expect(canTransitionPayment('FAILED', 'APPROVED')).toBe(false);
    expect(canTransitionPayment('CANCELED', 'APPROVED')).toBe(false);
    expect(PAYMENT_TRANSITIONS.FAILED).toHaveLength(0);
  });

  it('un pago aprobado no retrocede a pendiente ni a creado', () => {
    for (const back of ['CREATED', 'PENDING', 'FAILED', 'CANCELED'] as const) {
      expect(canTransitionPayment('APPROVED', back), back).toBe(false);
    }
    expect(canTransitionPayment('APPROVED', 'PARTIALLY_REFUNDED')).toBe(true);
    expect(canTransitionPayment('PARTIALLY_REFUNDED', 'REFUNDED')).toBe(true);
  });

  it('ningún estado puede ir a sí mismo salvo el reembolso parcial repetido', () => {
    for (const s of ALL) {
      expect(canTransitionPayment(s, s), s).toBe(s === 'PARTIALLY_REFUNDED');
    }
  });
});

describe('conversión de importes', () => {
  it('minor → decimal y de vuelta, sin floats', () => {
    expect(minorToDecimalString(12_345n)).toBe('123.45');
    expect(minorToDecimalString(5n)).toBe('0.05');
    expect(decimalStringToMinor('123.45')).toBe('12345');
    expect(decimalStringToMinor('7')).toBe('700');
    expect(decimalStringToMinor('1.5')).toBe('150');
  });

  it('rechaza más de dos decimales y textos que no son importes', () => {
    expect(decimalStringToMinor('1.234')).toBeNull();
    expect(decimalStringToMinor('-1')).toBeNull();
    expect(decimalStringToMinor('abc')).toBeNull();
  });
});
