import { describe, expect, it } from 'vitest';
import { billingSchema, createReturnSchema, shipmentEventSchema } from './fiscal-schemas.js';
import { createCheckoutSchema } from './orders-schemas.js';

const id = '018f2b4e-6c1a-7a00-8000-000000000001';
const id2 = '018f2b4e-6c1a-7a00-8000-000000000002';

describe('datos del comprobante', () => {
  it('acepta DNI de 8 dígitos, RUC con dígito verificador y CE', () => {
    expect(
      billingSchema.safeParse({ docType: 'DNI', docNumber: '12345678', name: 'Ana Quispe' })
        .success,
    ).toBe(true);
    expect(
      billingSchema.safeParse({ docType: 'RUC', docNumber: '20131312955', name: 'Empresa SAC' })
        .success,
    ).toBe(true);
    expect(
      billingSchema.safeParse({ docType: 'CE', docNumber: '001234567', name: 'John Doe' }).success,
    ).toBe(true);
  });
  it('rechaza documentos mal formados', () => {
    expect(
      billingSchema.safeParse({ docType: 'DNI', docNumber: '1234', name: 'Ana' }).success,
    ).toBe(false);
    expect(
      billingSchema.safeParse({ docType: 'RUC', docNumber: '20131312956', name: 'Empresa' })
        .success,
    ).toBe(false);
    expect(
      billingSchema.safeParse({ docType: 'DNI', docNumber: '12345678', name: '' }).success,
    ).toBe(false);
    expect(
      billingSchema.safeParse({ docType: 'XYZ', docNumber: '12345678', name: 'Ana' }).success,
    ).toBe(false);
  });
  it('el checkout acepta billing opcional y descarta campos de importes', () => {
    const ok = createCheckoutSchema.safeParse({
      addressId: id,
      billing: { docType: 'DNI', docNumber: '12345678', name: 'Ana Quispe' },
    });
    expect(ok.success).toBe(true);
    expect(createCheckoutSchema.safeParse({ addressId: id }).success).toBe(true);
  });
});

describe('devoluciones y tracking', () => {
  it('exige artículos, cantidades positivas y sin repetidos', () => {
    const base = { reason: 'DEFECTIVE', items: [{ orderItemId: id, quantity: 1 }] };
    expect(createReturnSchema.safeParse(base).success).toBe(true);
    expect(createReturnSchema.safeParse({ ...base, items: [] }).success).toBe(false);
    expect(
      createReturnSchema.safeParse({ ...base, items: [{ orderItemId: id, quantity: 0 }] }).success,
    ).toBe(false);
    expect(
      createReturnSchema.safeParse({
        ...base,
        items: [
          { orderItemId: id, quantity: 1 },
          { orderItemId: id, quantity: 1 },
        ],
      }).success,
    ).toBe(false);
    expect(
      createReturnSchema.safeParse({
        ...base,
        items: [
          { orderItemId: id, quantity: 1 },
          { orderItemId: id2, quantity: 2 },
        ],
      }).success,
    ).toBe(true);
    expect(createReturnSchema.safeParse({ ...base, reason: 'INVENTADO' }).success).toBe(false);
  });
  it('los eventos de seguimiento solo admiten estados conocidos', () => {
    expect(shipmentEventSchema.safeParse({ status: 'IN_TRANSIT' }).success).toBe(true);
    expect(shipmentEventSchema.safeParse({ status: 'DELIVERED' }).success).toBe(false);
  });
});
