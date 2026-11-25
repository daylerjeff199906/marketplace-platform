import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@marketplace/database';
import {
  variantKeyOf,
  type BulkProductRowDto,
  type BulkProductsResultDto,
} from '@marketplace/contracts';
import { attributesField, createProductSchema, sellerSkuField } from '@marketplace/validators';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { AppError, notFound, validationFailed } from '../../shared/http/app-error.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { ListingsService } from '../catalog/listings.service.js';
import { ProductsService } from '../catalog/products.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { decimalToMinor, minorToDecimal, parseCsv, toCsv } from './csv.js';
import { BULK_LIMITS } from './bulk-listings.service.js';
import type { CsvFile } from './reports.service.js';

const norm = (h: string) =>
  h
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

type Col = 'name' | 'category' | 'brand' | 'description' | 'sku' | 'price' | 'variant' | 'stock';
const HEADER_ALIASES: Record<string, Col> = {
  nombre: 'name',
  producto: 'name',
  nombredelproducto: 'name',
  categoria: 'category',
  marca: 'brand',
  descripcion: 'description',
  sku: 'sku',
  skuvendedor: 'sku',
  precio: 'price',
  preciosoles: 'price',
  variante: 'variant',
  variantes: 'variant',
  stock: 'stock',
  stockfisico: 'stock',
};
const REQUIRED: Col[] = ['name', 'category', 'description', 'sku', 'price'];

/** «Talla: M, Color: Rojo» → { Talla: 'M', Color: 'Rojo' }; null si el formato no es válido. */
function parseVariant(text: string): Record<string, string> | null {
  const attrs: Record<string, string> = {};
  for (const part of text.split(/[,|]/)) {
    const [k, ...rest] = part.split(':');
    const key = (k ?? '').trim();
    const value = rest.join(':').trim();
    if (!key || !value) return null;
    attrs[key] = value;
  }
  return attrs;
}

interface ParsedRow {
  row: BulkProductRowDto;
  group: string;
  name: string;
  description: string;
  categoryId: string;
  brandId: string | null;
  attributes: Record<string, string>;
  priceMinor: bigint;
  stock: number | null;
}

/**
 * Carga masiva de productos NUEVOS desde un CSV (plantilla descargable). Cada fila es una variante con su SKU y su
 * precio; las filas con el mismo nombre forman un solo producto con varias variantes. Primero se valida en seco (cada
 * fila con su resultado) y al aplicar los productos quedan en BORRADOR: falta la imagen, que se sube desde la ficha
 * (no se descargan imágenes de direcciones externas). Un producto solo se crea si TODAS sus filas son válidas.
 */
@Injectable()
export class BulkProductsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly products: ProductsService,
    private readonly listings: ListingsService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
  ) {}

  /** Lista de categorías válidas (nombre exacto que se escribe en la columna «categoria»). */
  async categoriesCsv(): Promise<CsvFile> {
    const rows = await this.prisma.category.findMany({
      where: { isActive: true },
      select: { id: true, name: true, parentId: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    const byId = new Map(rows.map((c) => [c.id, c]));
    const out = rows.map((c) => [c.name, c.parentId ? (byId.get(c.parentId)?.name ?? '') : '']);
    return { filename: 'categorias-validas.csv', csv: toCsv(['categoria', 'dentro de'], out) };
  }

  async import(
    auth: AuthContext,
    ctx: MerchantContext,
    input: { csv: string; warehouseId?: string | undefined; dryRun: boolean },
    meta: RequestMeta,
  ): Promise<BulkProductsResultDto> {
    if (Buffer.byteLength(input.csv, 'utf8') > BULK_LIMITS.maxBytes) {
      throw validationFailed('El archivo es demasiado grande (máximo 200 KB).');
    }
    const table = parseCsv(input.csv);
    const header = (table[0] ?? []).map((h) => HEADER_ALIASES[norm(h)]);
    const col = (k: Col) => header.indexOf(k);
    const missing = REQUIRED.filter((k) => col(k) < 0);
    if (missing.length > 0) {
      throw validationFailed(
        'Faltan columnas en la primera fila. Usa la plantilla: nombre, categoria, descripcion, sku y precio son obligatorias.',
      );
    }
    const data = table.slice(1);
    if (data.length === 0) throw validationFailed('El archivo no tiene filas de datos.');
    if (data.length > BULK_LIMITS.maxRows) {
      throw validationFailed(`Máximo ${BULK_LIMITS.maxRows} filas por importación.`);
    }

    // Almacén: solo si se carga stock.
    let warehouseId: string | null = null;
    if (col('stock') >= 0) {
      const warehouses = await this.prisma.warehouse.findMany({
        where: { merchantId: ctx.merchantId, isActive: true },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      if (input.warehouseId) {
        warehouseId = warehouses.find((w) => w.id === input.warehouseId)?.id ?? null;
        if (!warehouseId) throw notFound('Almacén no encontrado o inactivo');
      } else if (warehouses.length === 1) warehouseId = warehouses[0]!.id;
    }

    const [categories, brands, existingSkus] = await Promise.all([
      this.prisma.category.findMany({
        where: { isActive: true },
        select: { id: true, name: true, parentId: true },
      }),
      this.prisma.brand.findMany({ where: { isActive: true }, select: { id: true, name: true } }),
      this.prisma.listing.findMany({
        where: { merchantId: ctx.merchantId },
        select: { sellerSku: true },
      }),
    ]);
    const catById = new Map(categories.map((c) => [c.id, c]));
    const catKeys = new Map<string, string[]>();
    for (const c of categories) {
      const parent = c.parentId ? catById.get(c.parentId) : undefined;
      for (const key of [norm(c.name), ...(parent ? [norm(parent.name + c.name)] : [])]) {
        catKeys.set(key, [...(catKeys.get(key) ?? []), c.id]);
      }
    }
    const brandKeys = new Map(brands.map((b) => [norm(b.name), b.id]));
    const usedSkus = new Set(existingSkus.map((l) => l.sellerSku.toLowerCase()));
    const seenSkus = new Set<string>();
    const seenVariants = new Set<string>();

    const get = (raw: string[], k: Col) => (col(k) >= 0 ? (raw[col(k)] ?? '').trim() : '');
    const parsed: ParsedRow[] = [];
    const results: BulkProductRowDto[] = [];

    for (const [i, raw] of data.entries()) {
      const row: BulkProductRowDto = {
        line: i + 2,
        product: get(raw, 'name'),
        sku: get(raw, 'sku'),
        variant: get(raw, 'variant') || null,
        price: null,
        stock: null,
        status: 'ERROR',
        error: null,
      };
      results.push(row);
      const fail = (msg: string) => {
        row.error = msg;
      };

      const name = createProductSchema.shape.name.safeParse(row.product);
      if (!name.success) {
        fail(`Nombre: ${name.error.issues[0]?.message ?? 'no válido'}.`);
        continue;
      }
      const description = createProductSchema.shape.description.safeParse(get(raw, 'description'));
      if (!description.success) {
        fail(`Descripción: ${description.error.issues[0]?.message ?? 'no válida'}.`);
        continue;
      }
      const catText = get(raw, 'category');
      const catIds = catKeys.get(norm(catText)) ?? [];
      if (catIds.length === 0) {
        fail(`La categoría «${catText}» no existe. Revisa la lista de categorías válidas.`);
        continue;
      }
      if (catIds.length > 1) {
        fail(`La categoría «${catText}» es ambigua; escribe «Padre ${catText}» o elige otra.`);
        continue;
      }
      const brandText = get(raw, 'brand');
      let brandId: string | null = null;
      if (brandText) {
        brandId = brandKeys.get(norm(brandText)) ?? null;
        if (!brandId) {
          fail(`La marca «${brandText}» no existe. Déjala vacía o usa una marca registrada.`);
          continue;
        }
      }
      const sku = sellerSkuField.safeParse(row.sku);
      if (!sku.success) {
        fail(`SKU: ${sku.error.issues[0]?.message ?? 'no válido'}.`);
        continue;
      }
      const skuKey = sku.data.toLowerCase();
      if (seenSkus.has(skuKey)) {
        fail('SKU repetido en el archivo.');
        continue;
      }
      seenSkus.add(skuKey);
      if (usedSkus.has(skuKey)) {
        fail('Ya tienes una oferta con ese SKU.');
        continue;
      }
      const priceMinor = decimalToMinor(get(raw, 'price'));
      if (priceMinor === null) {
        fail('Precio no válido (use 19.90 o 19,90; mayor que cero).');
        continue;
      }
      row.price = minorToDecimal(priceMinor);
      const stockText = get(raw, 'stock');
      let stock: number | null = null;
      if (stockText !== '') {
        if (!/^\d{1,7}$/.test(stockText)) {
          fail('Stock no válido (entero de 0 en adelante).');
          continue;
        }
        stock = Number(stockText);
        row.stock = stock;
        if (stock > 0 && !warehouseId) {
          fail('Para cargar stock elige un almacén (o crea uno en Almacenes).');
          continue;
        }
      }
      let attributes: Record<string, string> = {};
      if (row.variant) {
        const attrs = parseVariant(row.variant);
        const ok = attrs ? attributesField.safeParse(attrs) : null;
        if (!attrs || !ok?.success) {
          fail('Variante no válida. Usa el formato «Talla: M» o «Talla: M, Color: Rojo» (máx. 4).');
          continue;
        }
        attributes = ok.data;
      }
      const group = norm(row.product);
      const variantKey = `${group}|${variantKeyOf(attributes)}`;
      if (seenVariants.has(variantKey)) {
        fail(
          row.variant
            ? 'Esa variante está repetida para el mismo producto.'
            : 'Un producto con varias filas necesita la columna «variante» en todas (p. ej. Talla: M).',
        );
        continue;
      }
      seenVariants.add(variantKey);
      row.error = null;
      row.status = 'OK';
      parsed.push({
        row,
        group,
        name: name.data,
        description: description.data,
        categoryId: catIds[0]!,
        brandId,
        attributes,
        priceMinor,
        stock,
      });
    }

    // Un producto con varias filas necesita variante en todas; y solo se crea si TODAS sus filas son válidas.
    const groups = new Map<string, ParsedRow[]>();
    for (const p of parsed) groups.set(p.group, [...(groups.get(p.group) ?? []), p]);
    const groupSizes = new Map<string, number>();
    for (const r of results) {
      const key = norm(r.product);
      groupSizes.set(key, (groupSizes.get(key) ?? 0) + 1);
    }
    for (const [key, members] of [...groups.entries()]) {
      const total = groupSizes.get(key) ?? members.length;
      let problem: string | null = null;
      if (total > members.length) {
        problem = 'Otra fila del mismo producto tiene un error: corrígela para crear el producto.';
      } else if (members.some((m) => m.categoryId !== members[0]!.categoryId)) {
        problem = 'Las filas de un mismo producto deben tener la misma categoría.';
      } else if (
        members.length > 1 &&
        members.some((m) => Object.keys(m.attributes).length === 0)
      ) {
        problem =
          'Un producto con varias filas necesita la columna «variante» en todas (p. ej. Talla: M).';
      }
      if (problem) {
        for (const m of members) {
          m.row.status = 'ERROR';
          m.row.error = problem;
        }
        groups.delete(key);
      }
    }

    const importId = randomUUID();
    let created = 0;
    if (!input.dryRun) {
      let g = 0;
      for (const members of groups.values()) {
        const first = members[0]!;
        try {
          const product = await this.products.create(
            auth,
            ctx,
            {
              name: first.name,
              description: first.description,
              categoryId: first.categoryId,
              brandId: first.brandId,
            },
            `bulkp-${importId}-${g}`,
            meta,
          );
          for (const m of members) {
            await this.products.addVariant(
              auth,
              ctx,
              product.id,
              { attributes: m.attributes, gtin: null },
              meta,
            );
            const variant = await this.prisma.productVariant.findFirstOrThrow({
              where: { productId: product.id, variantKey: variantKeyOf(m.attributes) },
              select: { id: true },
            });
            const listing = await this.listings.create(
              auth,
              ctx,
              { variantId: variant.id, sellerSku: m.row.sku, priceMinor: m.priceMinor.toString() },
              `bulkl-${importId}-${m.row.line}`,
              meta,
            );
            if (m.stock && m.stock > 0 && warehouseId) {
              await this.inventory.adjust(
                auth,
                ctx,
                {
                  listingId: listing.id,
                  warehouseId,
                  type: 'RECEIPT',
                  quantity: m.stock,
                  reason: 'Carga masiva de productos',
                },
                `bulks-${importId}-${m.row.line}`,
                meta,
              );
            }
          }
          created += 1;
        } catch (e) {
          const msg = e instanceof AppError ? e.message : 'No se pudo crear este producto.';
          for (const m of members) {
            m.row.status = 'ERROR';
            m.row.error = msg;
          }
        }
        g += 1;
      }
    }

    const ok = results.filter((r) => r.status === 'OK').length;
    const summary = {
      total: results.length,
      ok,
      errors: results.length - ok,
      products: input.dryRun ? groups.size : created,
    };
    if (!input.dryRun) {
      await this.audit.record({
        actorId: auth.user.id,
        merchantId: ctx.merchantId,
        action: 'product.bulk_import',
        resourceType: 'Merchant',
        resourceId: ctx.merchantId,
        metadata: { importId, ...summary },
        meta,
      });
    }
    return { dryRun: input.dryRun, ...summary, rows: results };
  }
}
