import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@marketplace/database';
import type { BulkImportResultDto, BulkImportRowDto } from '@marketplace/contracts';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { AppError, notFound, validationFailed } from '../../shared/http/app-error.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { ListingsService } from '../catalog/listings.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { attributesOf } from '../catalog/catalog.mappers.js';
import { decimalToMinor, minorToDecimal, parseCsv, toCsv } from './csv.js';
import type { CsvFile } from './reports.service.js';

export const BULK_LIMITS = { maxRows: 500, maxBytes: 200_000 } as const;

const norm = (h: string) =>
  h
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
const HEADER_ALIASES: Record<string, 'sku' | 'price' | 'stock'> = {
  sku: 'sku',
  skuvendedor: 'sku',
  precio: 'price',
  preciosoles: 'price',
  price: 'price',
  stock: 'stock',
  stockfisico: 'stock',
};

/**
 * Actualización masiva por SKU (V6): exporta las ofertas del comercio y reimporta PRECIO y STOCK FÍSICO de un almacén.
 * Primero se valida en seco (cada fila con su resultado) y recién después se aplica fila por fila reutilizando las
 * reglas de los servicios (versionado optimista del precio, saldos con bloqueo, movimiento y auditoría). Una fila con
 * error no impide aplicar las demás; los cambios nunca tocan pedidos ya confirmados (snapshots).
 */
@Injectable()
export class BulkListingsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly listings: ListingsService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
  ) {}

  async export(ctx: MerchantContext, warehouseId?: string): Promise<CsvFile> {
    const warehouse = warehouseId
      ? await this.prisma.warehouse.findFirst({
          where: { id: warehouseId, merchantId: ctx.merchantId },
        })
      : null;
    if (warehouseId && !warehouse) throw notFound('Almacén no encontrado');
    const rows = await this.prisma.listing.findMany({
      where: { merchantId: ctx.merchantId },
      include: {
        variant: { include: { product: { select: { name: true } } } },
        balances: {
          where: { warehouse: { merchantId: ctx.merchantId, isActive: true } },
          select: { warehouseId: true, onHand: true, reserved: true },
        },
      },
      orderBy: { sellerSku: 'asc' },
      take: 20_000,
    });
    const out = rows.map((l) => {
      const mine = warehouse
        ? l.balances.filter((b) => b.warehouseId === warehouse.id)
        : l.balances;
      const onHand = mine.reduce((s, b) => s + b.onHand, 0);
      const reserved = mine.reduce((s, b) => s + b.reserved, 0);
      const attrs = Object.entries(attributesOf(l.variant.attributes))
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ');
      return [
        l.sellerSku,
        l.variant.product.name,
        attrs,
        minorToDecimal(l.priceMinor),
        onHand,
        reserved,
        l.status,
      ];
    });
    return {
      filename: `ofertas-${new Date().toISOString().slice(0, 10)}.csv`,
      csv: toCsv(
        ['sku', 'Producto', 'Variante', 'precio', 'stock', 'Reservado (solo lectura)', 'Estado'],
        out,
      ),
    };
  }

  async import(
    auth: AuthContext,
    ctx: MerchantContext,
    input: { csv: string; warehouseId?: string | undefined; dryRun: boolean },
    meta: RequestMeta,
  ): Promise<BulkImportResultDto> {
    if (Buffer.byteLength(input.csv, 'utf8') > BULK_LIMITS.maxBytes) {
      throw validationFailed('El archivo es demasiado grande (máximo 200 KB).');
    }
    const table = parseCsv(input.csv);
    const header = (table[0] ?? []).map((h) => HEADER_ALIASES[norm(h)]);
    const col = (k: 'sku' | 'price' | 'stock') => header.indexOf(k);
    if (col('sku') < 0 || (col('price') < 0 && col('stock') < 0)) {
      throw validationFailed(
        'El archivo debe tener la columna «sku» y al menos «precio» o «stock» en la primera fila.',
      );
    }
    const data = table.slice(1);
    if (data.length === 0) throw validationFailed('El archivo no tiene filas de datos.');
    if (data.length > BULK_LIMITS.maxRows) {
      throw validationFailed(`Máximo ${BULK_LIMITS.maxRows} filas por importación.`);
    }

    // Almacén: obligatorio solo si se actualiza stock.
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
      else {
        throw validationFailed(
          'Elige el almacén al que corresponde la columna «stock» (tienes más de uno o ninguno).',
        );
      }
    }

    const importId = randomUUID();
    const seen = new Set<string>();
    const results: BulkImportRowDto[] = [];

    for (const [i, raw] of data.entries()) {
      const line = i + 2;
      const sku = (raw[col('sku')] ?? '').trim();
      const row: BulkImportRowDto = {
        line,
        sku,
        status: 'ERROR',
        error: null,
        price: null,
        stock: null,
      };
      results.push(row);
      if (!sku) {
        row.error = 'Falta el SKU.';
        continue;
      }
      if (seen.has(sku.toLowerCase())) {
        row.error = 'SKU repetido en el archivo.';
        continue;
      }
      seen.add(sku.toLowerCase());

      const priceText = col('price') >= 0 ? (raw[col('price')] ?? '').trim() : '';
      const stockText = col('stock') >= 0 ? (raw[col('stock')] ?? '').trim() : '';
      let newPrice: bigint | null = null;
      let newStock: number | null = null;
      if (priceText !== '') {
        newPrice = decimalToMinor(priceText);
        if (newPrice === null) {
          row.error = 'Precio no válido (use 19.90 o 19,90; mayor que cero).';
          continue;
        }
      }
      if (stockText !== '') {
        if (!/^\d{1,7}$/.test(stockText)) {
          row.error = 'Stock no válido (entero de 0 en adelante).';
          continue;
        }
        newStock = Number(stockText);
      }
      if (newPrice === null && newStock === null) {
        row.status = 'UNCHANGED';
        continue;
      }

      // Siempre acotado al comercio del contexto: un SKU ajeno es «no encontrado» (anti-IDOR).
      const listing = await this.prisma.listing.findFirst({
        where: { merchantId: ctx.merchantId, sellerSku: sku },
        select: { id: true, priceMinor: true, version: true, status: true },
      });
      if (!listing) {
        row.error = 'No existe una oferta con ese SKU.';
        continue;
      }
      let balance: { onHand: number; reserved: number } | null = null;
      if (newStock !== null && warehouseId) {
        balance = (await this.prisma.inventoryBalance.findUnique({
          where: { listingId_warehouseId: { listingId: listing.id, warehouseId } },
          select: { onHand: true, reserved: true },
        })) ?? { onHand: 0, reserved: 0 };
        if (newStock < balance.reserved) {
          row.error = `El stock no puede ser menor que lo reservado (${balance.reserved}).`;
          continue;
        }
      }
      const priceChanges = newPrice !== null && newPrice !== listing.priceMinor;
      const stockChanges = newStock !== null && balance !== null && newStock !== balance.onHand;
      if (newPrice !== null)
        row.price = { from: minorToDecimal(listing.priceMinor), to: minorToDecimal(newPrice) };
      if (newStock !== null && balance) row.stock = { from: balance.onHand, to: newStock };
      if (!priceChanges && !stockChanges) {
        row.status = 'UNCHANGED';
        continue;
      }
      if (input.dryRun) {
        row.status = 'OK';
        continue;
      }

      try {
        if (priceChanges) {
          await this.listings.update(
            auth,
            ctx,
            listing.id,
            { priceMinor: newPrice!.toString(), version: listing.version },
            meta,
          );
        }
        if (stockChanges && warehouseId) {
          await this.inventory.adjust(
            auth,
            ctx,
            {
              listingId: listing.id,
              warehouseId,
              type: 'ADJUSTMENT',
              quantity: newStock! - balance!.onHand,
              reason: 'Importación CSV',
            },
            `bulk-${importId}-${i}`,
            meta,
          );
        }
        row.status = 'OK';
      } catch (e) {
        row.status = 'ERROR';
        row.error = e instanceof AppError ? e.message : 'No se pudo aplicar esta fila.';
      }
    }

    const summary = {
      total: results.length,
      ok: results.filter((r) => r.status === 'OK').length,
      unchanged: results.filter((r) => r.status === 'UNCHANGED').length,
      errors: results.filter((r) => r.status === 'ERROR').length,
    };
    if (!input.dryRun) {
      await this.audit.record({
        actorId: auth.user.id,
        merchantId: ctx.merchantId,
        action: 'listing.bulk_import',
        resourceType: 'Merchant',
        resourceId: ctx.merchantId,
        metadata: { importId, ...summary },
        meta,
      });
    }
    return { dryRun: input.dryRun, ...summary, rows: results };
  }
}
