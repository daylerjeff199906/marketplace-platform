import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { assertOnlineSales } from '../../shared/http/sales-mode.js';
import type { PrismaClient } from '@marketplace/database';
import {
  CHECKOUT_LIMITS,
  ErrorCode,
  type CartDto,
  type CartGroupDto,
  type CartLineDto,
} from '@marketplace/contracts';
import { PRISMA, type DbClient } from '../../shared/prisma/prisma.module.js';
import { AppError, notFound, validationFailed } from '../../shared/http/app-error.js';
import { isUniqueViolation } from '../../shared/prisma/errors.js';
import { PurchasableService } from './purchasable.service.js';

/** Carrito del comprador autenticado. Guarda solo listingId + cantidad; precios y stock se leen del servidor. */
@Injectable()
export class CartService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly purchasable: PurchasableService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Carrito ACTIVO del usuario (se crea si no existe; el índice único parcial evita duplicados). */
  async getOrCreateActive(userId: string, db: DbClient = this.prisma) {
    const existing = await db.cart.findFirst({ where: { userId, status: 'ACTIVE' } });
    if (existing) return existing;
    try {
      return await db.cart.create({ data: { userId } });
    } catch (e) {
      if (isUniqueViolation(e)) {
        return db.cart.findFirstOrThrow({ where: { userId, status: 'ACTIVE' } });
      }
      throw e;
    }
  }

  async get(userId: string): Promise<CartDto> {
    const cart = await this.getOrCreateActive(userId);
    const items = await this.prisma.cartItem.findMany({
      where: { cartId: cart.id },
      orderBy: { createdAt: 'asc' },
    });
    const info = await this.purchasable.load(items.map((i) => i.listingId));

    const groups = new Map<string, CartGroupDto>();
    let itemCount = 0;
    let subtotal = 0n;
    let hasUnavailable = false;
    for (const item of items) {
      const p = info.get(item.listingId);
      if (!p) continue; // oferta inexistente: no debería ocurrir (FK), se ignora
      const effectiveQty = p.reason ? item.quantity : Math.min(item.quantity, p.available);
      const lineTotal = p.unitPriceMinor * BigInt(item.quantity);
      let reason = p.reason;
      if (!reason && item.quantity > p.available) {
        reason = `Solo hay ${p.available} disponible${p.available === 1 ? '' : 's'}`;
      }
      const line: CartLineDto = {
        id: item.id,
        listingId: item.listingId,
        quantity: item.quantity,
        productName: p.productName,
        productSlug: p.productSlug,
        variantAttributes: p.variantAttributes,
        coverMediaId: p.coverMediaId,
        unitPriceMinor: p.unitPriceMinor.toString(),
        lineTotalMinor: lineTotal.toString(),
        available: p.available,
        unavailableReason: reason,
      };
      let group = groups.get(p.merchant.id);
      if (!group) {
        group = {
          merchant: p.merchant,
          lines: [],
          subtotalMinor: '0',
        };
        groups.set(p.merchant.id, group);
      }
      group.lines.push(line);
      if (reason) hasUnavailable = true;
      else {
        subtotal += lineTotal;
        group.subtotalMinor = (BigInt(group.subtotalMinor) + lineTotal).toString();
        itemCount += effectiveQty;
      }
    }
    return {
      id: cart.id,
      groups: [...groups.values()],
      itemCount,
      subtotalMinor: subtotal.toString(),
      currency: 'PEN',
      hasUnavailable,
    };
  }

  /** Cantidad total de unidades comprables (insignia del encabezado). */
  async summary(userId: string): Promise<{ itemCount: number }> {
    const cart = await this.prisma.cart.findFirst({ where: { userId, status: 'ACTIVE' } });
    if (!cart) return { itemCount: 0 };
    const agg = await this.prisma.cartItem.aggregate({
      where: { cartId: cart.id },
      _sum: { quantity: true },
    });
    return { itemCount: agg._sum.quantity ?? 0 };
  }

  private async assertAddable(listingId: string, totalQuantity: number) {
    const info = (await this.purchasable.load([listingId])).get(listingId);
    // Oferta no visible/comprable: 404 (igual que para quien no la conoce).
    if (!info || info.reason === 'La oferta ya no está disponible')
      throw notFound('Oferta no encontrada');
    if (info.reason) {
      throw new AppError(ErrorCode.INVALID_STATE, info.reason, 409);
    }
    if (totalQuantity > CHECKOUT_LIMITS.maxQuantityPerLine) {
      throw validationFailed(`Máximo ${CHECKOUT_LIMITS.maxQuantityPerLine} unidades por producto`);
    }
    if (totalQuantity > info.available) {
      throw new AppError(
        ErrorCode.STOCK_INSUFFICIENT,
        `Solo hay ${info.available} unidad${info.available === 1 ? '' : 'es'} disponible${info.available === 1 ? '' : 's'}`,
        409,
        { available: info.available },
      );
    }
  }

  async addItem(userId: string, listingId: string, quantity: number): Promise<CartDto> {
    assertOnlineSales(this.config);
    const cart = await this.getOrCreateActive(userId);
    const existing = await this.prisma.cartItem.findUnique({
      where: { cartId_listingId: { cartId: cart.id, listingId } },
    });
    await this.assertAddable(listingId, (existing?.quantity ?? 0) + quantity);
    if (existing) {
      await this.prisma.cartItem.update({
        where: { id: existing.id },
        data: { quantity: existing.quantity + quantity },
      });
    } else {
      const lines = await this.prisma.cartItem.count({ where: { cartId: cart.id } });
      if (lines >= CHECKOUT_LIMITS.maxCartLines) {
        throw validationFailed(
          `Máximo ${CHECKOUT_LIMITS.maxCartLines} productos distintos en el carrito`,
        );
      }
      try {
        await this.prisma.cartItem.create({ data: { cartId: cart.id, listingId, quantity } });
      } catch (e) {
        // Dos clics simultáneos sobre el mismo producto: se suma sobre la fila que ganó.
        if (!isUniqueViolation(e)) throw e;
        await this.prisma.cartItem.update({
          where: { cartId_listingId: { cartId: cart.id, listingId } },
          data: { quantity: { increment: quantity } },
        });
      }
    }
    return this.get(userId);
  }

  async setQuantity(userId: string, itemId: string, quantity: number): Promise<CartDto> {
    const item = await this.ownedItem(userId, itemId);
    await this.assertAddable(item.listingId, quantity);
    await this.prisma.cartItem.update({ where: { id: item.id }, data: { quantity } });
    return this.get(userId);
  }

  async removeItem(userId: string, itemId: string): Promise<CartDto> {
    const item = await this.ownedItem(userId, itemId);
    await this.prisma.cartItem.delete({ where: { id: item.id } });
    return this.get(userId);
  }

  /** Línea del carrito ACTIVO del propio usuario; las de otros compradores responden 404. */
  private async ownedItem(userId: string, itemId: string) {
    const item = await this.prisma.cartItem.findFirst({
      where: { id: itemId, cart: { userId, status: 'ACTIVE' } },
    });
    if (!item) throw notFound('Producto no encontrado en tu carrito');
    return item;
  }
}
