import { describe, expect, it } from 'vitest';
import {
  SHIPPING_LIMITS,
  billableGrams,
  formatWeight,
  shippingCost,
  unitBillableGrams,
  type RateRule,
} from './shipping.js';

const none = { weightGrams: null, lengthCm: null, widthCm: null, heightCm: null };
const rule = (over: Partial<RateRule> = {}): RateRule => ({
  priceMinor: 1500n,
  freeOverMinor: null,
  baseWeightGrams: 1000,
  extraPerKgMinor: 400n,
  maxWeightGrams: null,
  ...over,
});

describe('peso facturable', () => {
  it('usa el peso real, o el predeterminado del comercio si la variante no lo declara', () => {
    expect(unitBillableGrams({ ...none, weightGrams: 250 })).toBe(250);
    expect(unitBillableGrams(none)).toBe(SHIPPING_LIMITS.defaultItemGrams);
    expect(unitBillableGrams(none, 800)).toBe(800);
  });
  it('toma el mayor entre el real y el volumétrico (5 000 cm³ = 1 kg)', () => {
    // 50 × 40 × 30 cm = 60 000 cm³ → 12 kg volumétricos; el real (2 kg) es menor.
    expect(unitBillableGrams({ weightGrams: 2000, lengthCm: 50, widthCm: 40, heightCm: 30 })).toBe(
      12_000,
    );
    // Caja chica y pesada: manda el peso real.
    expect(unitBillableGrams({ weightGrams: 3000, lengthCm: 10, widthCm: 10, heightCm: 10 })).toBe(
      3000,
    );
    // Medidas incompletas: el volumen no cuenta.
    expect(unitBillableGrams({ weightGrams: 300, lengthCm: 50, widthCm: 40, heightCm: null })).toBe(
      300,
    );
  });
  it('redondea el volumétrico hacia arriba por unidad y suma por cantidad', () => {
    // 7 × 7 × 7 = 343 cm³ → 68,6 g → 69 g; con peso real 10 g manda el volumétrico.
    expect(unitBillableGrams({ weightGrams: 10, lengthCm: 7, widthCm: 7, heightCm: 7 })).toBe(69);
    expect(
      billableGrams([
        { ...none, weightGrams: 400, quantity: 3 },
        { ...none, quantity: 2 }, // 2 × 500 predeterminado
      ]),
    ).toBe(400 * 3 + 500 * 2);
  });
});

describe('costo de envío por peso', () => {
  it('tarifa plana: el peso no encarece', () => {
    const flat = rule({ baseWeightGrams: null, extraPerKgMinor: 0n });
    expect(shippingCost(flat, 5000n, 50_000)).toEqual({ ok: true, costMinor: 1500n, extraKg: 0 });
  });
  it('cobra por kg adicional (o fracción) sobre el peso base', () => {
    expect(shippingCost(rule(), 5000n, 1000)).toMatchObject({
      ok: true,
      costMinor: 1500n,
      extraKg: 0,
    });
    expect(shippingCost(rule(), 5000n, 1001)).toMatchObject({
      ok: true,
      costMinor: 1900n,
      extraKg: 1,
    });
    expect(shippingCost(rule(), 5000n, 2000)).toMatchObject({
      ok: true,
      costMinor: 1900n,
      extraKg: 1,
    });
    expect(shippingCost(rule(), 5000n, 3500)).toMatchObject({
      ok: true,
      costMinor: 2700n,
      extraKg: 3,
    });
  });
  it('el envío gratis por monto prevalece sobre el recargo por peso', () => {
    const r = rule({ freeOverMinor: 10_000n });
    expect(shippingCost(r, 9999n, 3000)).toMatchObject({ costMinor: 2300n });
    expect(shippingCost(r, 10_000n, 30_000)).toEqual({ ok: true, costMinor: 0n, extraKg: 0 });
  });
  it('rechaza lo que supera el peso máximo del destino, aun con envío gratis', () => {
    const r = rule({ maxWeightGrams: 5000, freeOverMinor: 100n });
    expect(shippingCost(r, 99_999n, 5000)).toMatchObject({ ok: true });
    expect(shippingCost(r, 99_999n, 5001)).toEqual({
      ok: false,
      reason: 'TOO_HEAVY',
      maxWeightGrams: 5000,
    });
  });
});

describe('formato de peso', () => {
  it('muestra gramos o kilos', () => {
    expect(formatWeight(850)).toBe('850 g');
    expect(formatWeight(1000)).toBe('1 kg');
    expect(formatWeight(1250)).toBe('1,25 kg');
    expect(formatWeight(5600)).toBe('5,6 kg');
    expect(formatWeight(2000)).toBe('2 kg');
  });
});
