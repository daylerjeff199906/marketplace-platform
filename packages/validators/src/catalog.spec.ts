import { describe, expect, it } from 'vitest';
import {
  adjustStockSchema,
  attributesField,
  brandSchema,
  categorySchema,
  createListingSchema,
  gtinField,
  priceMinorField,
  publicProductsQuerySchema,
  sellerSkuField,
  transferStockSchema,
  updateBrandSchema,
  updateCategorySchema,
  updateListingSchema,
} from './catalog-schemas.js';

const id = '018f2b4e-6c1a-7a00-8000-000000000001';
const id2 = '018f2b4e-6c1a-7a00-8000-000000000002';

describe('precio', () => {
  it('acepta céntimos enteros positivos hasta el máximo', () => {
    for (const ok of ['1', '19990', '100000000'])
      expect(priceMinorField.safeParse(ok).success, ok).toBe(true);
  });
  it('rechaza cero, negativos, decimales, texto y sobre el máximo (sin lanzar excepciones)', () => {
    for (const bad of ['0', '00', '-1', '12.5', 'abc', '', '100000001', '9'.repeat(13)]) {
      expect(priceMinorField.safeParse(bad).success, bad).toBe(false);
    }
  });
});

describe('SKU, GTIN y atributos', () => {
  it('SKU: letras, números, punto, guion y guion bajo', () => {
    expect(sellerSkuField.safeParse('LAP-AND_16.v2').success).toBe(true);
    for (const bad of ['', ' ', '-inicio', 'con espacio', 'ñandú', 'x'.repeat(41), "a'b"]) {
      expect(sellerSkuField.safeParse(bad).success, bad).toBe(false);
    }
  });
  it('GTIN de 8, 12, 13 o 14 dígitos', () => {
    for (const ok of ['12345678', '123456789012', '1234567890123', '12345678901234']) {
      expect(gtinField.safeParse(ok).success, ok).toBe(true);
    }
    for (const bad of ['1234567', '123456789', '12345678901234567', 'ABCDEFGH']) {
      expect(gtinField.safeParse(bad).success, bad).toBe(false);
    }
  });
  it('máximo 4 atributos por variante', () => {
    expect(attributesField.safeParse({ a: '1', b: '2', c: '3', d: '4' }).success).toBe(true);
    expect(attributesField.safeParse({ a: '1', b: '2', c: '3', d: '4', e: '5' }).success).toBe(
      false,
    );
  });
});

describe('ofertas y stock', () => {
  it('crear una oferta exige variante, SKU y precio válidos', () => {
    expect(
      createListingSchema.safeParse({ variantId: id, sellerSku: 'A-1', priceMinor: '1000' })
        .success,
    ).toBe(true);
    expect(
      createListingSchema.safeParse({ variantId: 'no-uuid', sellerSku: 'A-1', priceMinor: '1000' })
        .success,
    ).toBe(false);
  });
  it('editar exige la versión vista y al menos un cambio', () => {
    expect(updateListingSchema.safeParse({ priceMinor: '2000' }).success).toBe(false); // sin versión
    expect(updateListingSchema.safeParse({ version: 1 }).success).toBe(false); // sin cambios
    expect(updateListingSchema.safeParse({ priceMinor: '2000', version: 1 }).success).toBe(true);
  });
  it('los ajustes solo admiten enteros', () => {
    const base = { listingId: id, warehouseId: id2, type: 'RECEIPT' as const };
    expect(adjustStockSchema.safeParse({ ...base, quantity: 5 }).success).toBe(true);
    expect(adjustStockSchema.safeParse({ ...base, quantity: 1.5 }).success).toBe(false);
    expect(adjustStockSchema.safeParse({ ...base, quantity: 2_000_000 }).success).toBe(false);
  });
  it('una transferencia exige almacenes distintos', () => {
    const base = { listingId: id, quantity: 1 };
    expect(
      transferStockSchema.safeParse({ ...base, fromWarehouseId: id, toWarehouseId: id2 }).success,
    ).toBe(true);
    expect(
      transferStockSchema.safeParse({ ...base, fromWarehouseId: id, toWarehouseId: id }).success,
    ).toBe(false);
  });
});

describe('los PATCH no heredan valores por defecto', () => {
  // Si los .default() se aplicaran en una actualización parcial, editar solo el nombre pondría
  // isActive=true / parentId=null y pisaría datos que el cliente no envió.
  it('categoría', () => {
    const parsed = updateCategorySchema.parse({ name: 'Nuevo nombre' });
    expect(parsed).toEqual({ name: 'Nuevo nombre' });
    expect(categorySchema.parse({ name: 'Ab', slug: 'abc' })).toMatchObject({
      parentId: null,
      sortOrder: 0,
      isActive: true,
    });
  });
  it('marca', () => {
    expect(updateBrandSchema.parse({ name: 'X' })).toEqual({ name: 'X' });
    expect(brandSchema.parse({ name: 'X', slug: 'xxx' }).isActive).toBe(true);
  });
});

describe('consulta pública', () => {
  it('aplica valores por defecto y topes de paginación', () => {
    const q = publicProductsQuerySchema.parse({});
    expect(q).toMatchObject({ page: 1, pageSize: 12, sort: 'newest' });
    expect(publicProductsQuerySchema.safeParse({ pageSize: '49' }).success).toBe(false);
    expect(publicProductsQuerySchema.safeParse({ sort: 'rating' }).success).toBe(false);
    expect(publicProductsQuerySchema.safeParse({ minPrice: '-1' }).success).toBe(false);
  });
  it('convierte precios y paginación de texto a número', () => {
    const q = publicProductsQuerySchema.parse({ minPrice: '10.5', page: '3' });
    expect(q.minPrice).toBe(10.5);
    expect(q.page).toBe(3);
  });
});
