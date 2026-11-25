import { describe, expect, it } from 'vitest';
import {
  addCartItemSchema,
  addressSchema,
  createCheckoutSchema,
  shipOrderSchema,
  shippingRateSchema,
  updateAddressSchema,
} from './orders-schemas.js';

const id = '018f2b4e-6c1a-7a00-8000-000000000001';
const address = {
  recipientName: 'Ana Quispe',
  phone: '+51 987 654 321',
  ubigeo: '150101',
  addressLine: 'Av. Arequipa 1234, Lima',
};

describe('dirección de entrega', () => {
  it('acepta un ubigeo de un departamento existente', () => {
    expect(addressSchema.safeParse(address).success).toBe(true);
  });
  it('rechaza ubigeo mal formado, departamento inexistente, teléfono y nombre inválidos', () => {
    for (const bad of [
      { ubigeo: '15' },
      { ubigeo: '99XXXX' },
      { ubigeo: '990101' }, // departamento 99 no existe
      { phone: 'abc' },
      { recipientName: 'A' },
      { addressLine: 'x' },
    ]) {
      expect(addressSchema.safeParse({ ...address, ...bad }).success, JSON.stringify(bad)).toBe(
        false,
      );
    }
  });
  it('el PATCH no hereda valores por defecto (no pisa isDefault ni reference)', () => {
    expect(updateAddressSchema.parse({ addressLine: 'Nueva dirección 123' })).toEqual({
      addressLine: 'Nueva dirección 123',
    });
    expect(updateAddressSchema.safeParse({}).success).toBe(false);
  });
});

describe('carrito y checkout', () => {
  it('cantidad entera entre 1 y 20 con 1 por defecto', () => {
    expect(addCartItemSchema.parse({ listingId: id })).toMatchObject({ quantity: 1 });
    for (const q of [0, -1, 21, 1.5]) {
      expect(addCartItemSchema.safeParse({ listingId: id, quantity: q }).success, String(q)).toBe(
        false,
      );
    }
  });
  it('el checkout ignora cualquier importe enviado por el cliente (solo acepta el total esperado)', () => {
    const parsed = createCheckoutSchema.parse({
      addressId: id,
      expectedTotalMinor: '27500',
      totalMinor: '1', // descartado
      items: [{ unitPriceMinor: '1' }], // descartado
    });
    // `pickup` (comercios donde se elige recojo en tienda) vale [] por defecto; los importes se descartan.
    expect(parsed).toEqual({ addressId: id, expectedTotalMinor: '27500', pickup: [] });
    expect(
      createCheckoutSchema.safeParse({ addressId: id, expectedTotalMinor: '-5' }).success,
    ).toBe(false);
    expect(
      createCheckoutSchema.safeParse({ addressId: id, expectedTotalMinor: '12.5' }).success,
    ).toBe(false);
  });
});

describe('despacho y tarifas', () => {
  it('el transportista, si se indica, es válido; en envíos a domicilio lo exige el servicio (recojo no lo pide)', () => {
    expect(shipOrderSchema.safeParse({ carrier: 'x' }).success).toBe(false);
    expect(shipOrderSchema.safeParse({}).success).toBe(true);
    expect(shipOrderSchema.safeParse({ carrier: 'Olva' }).data).toEqual({
      carrier: 'Olva',
      trackingCode: null,
    });
  });
  it('tarifa: departamento válido o "*", importes enteros acotados (sin lanzar con basura)', () => {
    expect(shippingRateSchema.safeParse({ department: '15', priceMinor: '1500' }).success).toBe(
      true,
    );
    expect(shippingRateSchema.safeParse({ department: '*', priceMinor: '0' }).success).toBe(true);
    for (const bad of [
      { department: '99', priceMinor: '100' },
      { department: '15', priceMinor: '-1' },
      { department: '15', priceMinor: '12.5' },
      { department: '15', priceMinor: '100001' }, // > S/ 1 000
      { department: '15', priceMinor: 'abc' },
      { department: '15', priceMinor: '100', freeOverMinor: 'x' },
    ]) {
      expect(shippingRateSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});
