import { Inject, Injectable } from '@nestjs/common';
import { Prisma as P, closeUnpaidCheckout } from '@marketplace/database';
import type { PrismaClient } from '@marketplace/database';
import {
  CHECKOUT_LIMITS,
  FISCAL_LIMITS,
  ErrorCode,
  billableGrams,
  departmentOfUbigeo,
  formatWeight,
  includedIgvMinor,
  shippingCost,
  type AddressDto,
  type CheckoutDto,
  type FulfillmentMethod,
  type PickupInfoDto,
  type QuoteDto,
  type QuoteGroupDto,
} from '@marketplace/contracts';
import type { CreateCheckoutInput } from '@marketplace/validators';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { PRISMA, type DbClient } from '../../shared/prisma/prisma.module.js';
import { assertOnlineSales } from '../../shared/http/sales-mode.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { AppError, conflict, notFound, validationFailed } from '../../shared/http/app-error.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';
import { ReservationsService } from '../inventory/reservations.service.js';
import { AddressesService } from './addresses.service.js';
import { CartService } from './cart.service.js';
import { checkoutInclude, toCheckoutDto } from './order.mappers.js';
import { PurchasableService, type PurchasableInfo } from './purchasable.service.js';
import { ShippingService } from './shipping.service.js';

interface PlanLine {
  info: PurchasableInfo;
  quantity: number;
  lineTotal: bigint;
}
interface PlanGroup {
  merchantId: string;
  merchantName: string;
  merchantSlug: string;
  lines: PlanLine[];
  subtotal: bigint;
  shipping: bigint;
  tax: bigint;
  total: bigint;
  fulfillment: FulfillmentMethod;
  billableGrams: number;
  options: QuoteGroupDto['options'];
  /** Datos de retiro (solo si el comprador eligió recojo y el comercio lo ofrece). */
  pickup: PickupInfoDto | null;
}

/**
 * Cotización y creación del checkout multivendedor (docs/02 y docs/05):
 *  - todos los importes se calculan EN EL SERVIDOR con precios vigentes; el cliente solo puede enviar el total
 *    que vio para detectar cambios (409 PRICE_CHANGED);
 *  - el checkout reserva stock de forma atómica (todo o nada) antes de cualquier cobro (invariante 5);
 *  - se crea un SellerOrder por comercio (invariante 3), con snapshots de cada línea.
 */
@Injectable()
export class CheckoutService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly cart: CartService,
    private readonly purchasable: PurchasableService,
    private readonly shipping: ShippingService,
    private readonly addresses: AddressesService,
    private readonly reservations: ReservationsService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  /** Arma el plan por comercio y los problemas que impedirían confirmar. */
  private async plan(
    db: DbClient,
    userId: string,
    address: AddressDto,
    hasBilling = false,
    pickupWanted: ReadonlySet<string> = new Set(),
  ) {
    const cart = await db.cart.findFirst({ where: { userId, status: 'ACTIVE' } });
    const items = cart
      ? await db.cartItem.findMany({ where: { cartId: cart.id }, orderBy: { createdAt: 'asc' } })
      : [];
    const info = await this.purchasable.load(
      items.map((i) => i.listingId),
      db,
    );
    const problems: QuoteDto['problems'] = [];
    const groups = new Map<string, PlanGroup>();
    const unavailable: PlanGroup[] = [];
    const department = departmentOfUbigeo(address.ubigeo);

    for (const item of items) {
      const p = info.get(item.listingId);
      if (!p) {
        problems.push({
          listingId: item.listingId,
          merchantName: null,
          message: 'Un producto ya no existe',
        });
        continue;
      }
      if (p.reason) {
        problems.push({
          listingId: p.listingId,
          merchantName: p.merchant.name,
          message: `${p.productName}: ${p.reason}`,
        });
        continue;
      }
      if (item.quantity > p.available) {
        problems.push({
          listingId: p.listingId,
          merchantName: p.merchant.name,
          message: `${p.productName}: solo hay ${p.available} disponible${p.available === 1 ? '' : 's'} (pediste ${item.quantity})`,
        });
        continue;
      }
      let group = groups.get(p.merchant.id);
      if (!group) {
        group = {
          merchantId: p.merchant.id,
          merchantName: p.merchant.name,
          merchantSlug: p.merchant.slug,
          lines: [],
          subtotal: 0n,
          shipping: 0n,
          tax: 0n,
          total: 0n,
          fulfillment: 'DELIVERY',
          billableGrams: 0,
          options: { delivery: { available: false, costMinor: null, reason: null }, pickup: null },
          pickup: null,
        };
        groups.set(p.merchant.id, group);
      }
      const lineTotal = p.unitPriceMinor * BigInt(item.quantity);
      group.lines.push({ info: p, quantity: item.quantity, lineTotal });
      group.subtotal += lineTotal;
    }

    // Un comercio sin cuenta de cobro vigente no puede recibir pagos: no se le puede comprar (invariante 5).
    const connected = new Set(
      (
        await db.providerConnection.findMany({
          where: {
            merchantId: { in: [...groups.keys()] },
            provider: this.config.PAYMENT_PROVIDER,
            status: 'CONNECTED',
          },
          select: { merchantId: true },
        })
      ).map((c) => c.merchantId),
    );
    for (const group of [...groups.values()]) {
      if (!connected.has(group.merchantId)) {
        problems.push({
          listingId: null,
          merchantName: group.merchantName,
          message: `${group.merchantName} aún no puede recibir pagos. Quita sus productos para continuar.`,
        });
        groups.delete(group.merchantId);
        continue;
      }
      // Peso facturable (real o volumétrico, el mayor) y opciones de entrega del comercio.
      const store = await db.merchant.findUniqueOrThrow({
        where: { id: group.merchantId },
        select: {
          pickupEnabled: true,
          pickupInstructions: true,
          businessHours: true,
          defaultItemWeightGrams: true,
          addresses: { where: { kind: 'STORE' }, take: 1 },
        },
      });
      group.billableGrams = billableGrams(
        group.lines.map((l) => ({ quantity: l.quantity, ...l.info.ship })),
        store.defaultItemWeightGrams,
      );
      const rule = await this.shipping.ruleFor(db, group.merchantId, department);
      let deliveryCost: bigint | null = null;
      let deliveryReason: string | null = null;
      if (!rule) {
        deliveryReason = `${group.merchantName} no despacha a ${address.department}.`;
      } else {
        const c = shippingCost(rule, group.subtotal, group.billableGrams);
        if (c.ok) deliveryCost = c.costMinor;
        else
          deliveryReason = `Tu pedido a ${group.merchantName} pesa ${formatWeight(group.billableGrams)} y despachan hasta ${formatWeight(c.maxWeightGrams)} a ${address.department}.`;
      }
      const storeAddress = store.addresses[0];
      const pickupInfo: PickupInfoDto | null =
        store.pickupEnabled && storeAddress
          ? {
              addressLine: storeAddress.addressLine,
              ubigeo: storeAddress.ubigeo,
              reference: storeAddress.reference,
              instructions: store.pickupInstructions,
              hours: store.businessHours,
            }
          : null;
      group.options = {
        delivery: {
          available: deliveryCost !== null,
          costMinor: deliveryCost?.toString() ?? null,
          reason: deliveryReason,
        },
        pickup: pickupInfo,
      };
      const wantsPickup = pickupWanted.has(group.merchantId);
      if (wantsPickup && !pickupInfo) {
        problems.push({
          listingId: null,
          merchantName: group.merchantName,
          message: `${group.merchantName} ya no ofrece recojo en tienda. Elige envío a domicilio.`,
        });
      }
      group.fulfillment = wantsPickup && pickupInfo ? 'PICKUP' : 'DELIVERY';
      if (group.fulfillment === 'PICKUP') {
        group.pickup = pickupInfo;
      } else if (deliveryCost === null) {
        // Sin envío posible: se informa y, si el comercio ofrece recojo, el comprador puede elegirlo.
        problems.push({
          listingId: null,
          merchantName: group.merchantName,
          message: `${deliveryReason} ${
            pickupInfo
              ? 'Elige recojo en tienda o quita sus productos.'
              : 'Quita sus productos o elige otra dirección.'
          }`,
        });
      }
      if (group.fulfillment === 'DELIVERY' && deliveryCost === null) {
        // No entra en totales ni se puede comprar así; se muestra aparte para ofrecer el recojo.
        unavailable.push(group);
        groups.delete(group.merchantId);
        continue;
      }
      const cost = group.fulfillment === 'PICKUP' ? 0n : (deliveryCost ?? 0n);
      group.shipping = cost;
      group.total = group.subtotal + cost;
      group.tax = includedIgvMinor(group.total);
      // Una boleta por un total mayor al umbral exige documento de identidad del comprador (validar con contador).
      if (!hasBilling && group.total > FISCAL_LIMITS.boletaWithoutIdMaxMinor) {
        problems.push({
          listingId: null,
          merchantName: group.merchantName,
          message: `El pedido de ${group.merchantName} supera S/ 700: indica tu DNI o RUC para el comprobante.`,
        });
      }
    }

    const planGroups = [...groups.values()];
    const subtotal = planGroups.reduce((s, g) => s + g.subtotal, 0n);
    const shipping = planGroups.reduce((s, g) => s + g.shipping, 0n);
    const toQuoteGroup = (g: PlanGroup): QuoteGroupDto => ({
      merchant: { id: g.merchantId, slug: g.merchantSlug, name: g.merchantName },
      lines: g.lines.map((l) => ({
        listingId: l.info.listingId,
        productName: l.info.productName,
        variantAttributes: l.info.variantAttributes,
        quantity: l.quantity,
        unitPriceMinor: l.info.unitPriceMinor.toString(),
        lineTotalMinor: l.lineTotal.toString(),
      })),
      subtotalMinor: g.subtotal.toString(),
      shippingMinor: g.shipping.toString(),
      taxMinor: g.tax.toString(),
      totalMinor: g.total.toString(),
      fulfillment: g.fulfillment,
      billableGrams: g.billableGrams,
      options: g.options,
    });
    const quote: QuoteDto = {
      currency: 'PEN',
      groups: planGroups.map(toQuoteGroup),
      unavailable: unavailable.map(toQuoteGroup),
      subtotalMinor: subtotal.toString(),
      shippingMinor: shipping.toString(),
      totalMinor: (subtotal + shipping).toString(),
      problems,
    };
    return { cartId: cart?.id ?? null, quote, planGroups };
  }

  async quote(
    userId: string,
    addressId: string,
    hasBilling = false,
    pickup: readonly string[] = [],
  ): Promise<QuoteDto> {
    assertOnlineSales(this.config);
    const address = await this.addresses.getOwned(userId, addressId);
    return (await this.plan(this.prisma, userId, address, hasBilling, new Set(pickup))).quote;
  }

  async create(
    auth: AuthContext,
    input: CreateCheckoutInput,
    idempotencyKey: string | undefined,
    meta: RequestMeta,
  ): Promise<CheckoutDto> {
    assertOnlineSales(this.config);
    const userId = auth.user.id;
    if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 100) {
      throw validationFailed('Falta la cabecera Idempotency-Key (8 a 100 caracteres)');
    }
    const existing = await this.prisma.checkout.findUnique({
      where: { buyerId_idempotencyKey: { buyerId: userId, idempotencyKey } },
      select: { id: true },
    });
    if (existing) return this.get(userId, existing.id);

    if (!auth.user.emailVerifiedAt) {
      throw new AppError(
        ErrorCode.EMAIL_NOT_VERIFIED,
        'Confirma tu correo electrónico para poder comprar.',
        403,
      );
    }
    const address = await this.addresses.getOwned(userId, input.addressId);

    try {
      const checkoutId = await this.prisma.$transaction(
        async (tx) => {
          // Serializa checkouts simultáneos del mismo carrito (doble clic, dos pestañas).
          const locked = await tx.$queryRaw<{ id: string }[]>(
            P.sql`SELECT id FROM "Cart" WHERE "userId" = ${userId}::uuid AND status = 'ACTIVE' FOR UPDATE`,
          );
          if (locked.length === 0)
            throw new AppError(ErrorCode.CART_EMPTY, 'Tu carrito está vacío.', 409);

          const { cartId, quote, planGroups } = await this.plan(
            tx,
            userId,
            address,
            Boolean(input.billing),
            new Set(input.pickup),
          );
          if (quote.problems.length > 0) {
            throw new AppError(
              ErrorCode.CHECKOUT_PROBLEMS,
              'Algunos productos no se pueden comprar. Revisa tu carrito.',
              409,
              { problems: quote.problems, quote },
            );
          }
          if (planGroups.length === 0)
            throw new AppError(ErrorCode.CART_EMPTY, 'Tu carrito está vacío.', 409);
          if (
            input.expectedTotalMinor !== undefined &&
            input.expectedTotalMinor !== quote.totalMinor
          ) {
            throw new AppError(
              ErrorCode.PRICE_CHANGED,
              'El total cambió desde que lo revisaste. Confirma el nuevo importe para continuar.',
              409,
              { quote },
            );
          }

          const expiresAt = new Date(Date.now() + CHECKOUT_LIMITS.reservationTtlSeconds * 1000);
          const checkout = await tx.checkout.create({
            data: {
              buyerId: userId,
              cartId,
              subtotalMinor: BigInt(quote.subtotalMinor),
              shippingMinor: BigInt(quote.shippingMinor),
              totalMinor: BigInt(quote.totalMinor),
              expiresAt,
              ...(input.billing
                ? {
                    billingDocType: input.billing.docType,
                    billingDocNumber: input.billing.docNumber,
                    billingName: input.billing.name,
                  }
                : {}),
              addressSnapshot: {
                recipientName: address.recipientName,
                phone: address.phone,
                ubigeo: address.ubigeo,
                addressLine: address.addressLine,
                reference: address.reference,
              },
              idempotencyKey,
            },
          });

          // Reserva ANTES de crear pedidos; si falta stock revierte toda la transacción (sin reservas parciales).
          await this.reservations.reserveWithin(tx, {
            checkoutId: checkout.id,
            items: planGroups.flatMap((g) =>
              g.lines.map((l) => ({ listingId: l.info.listingId, quantity: l.quantity })),
            ),
            ttlSeconds: CHECKOUT_LIMITS.reservationTtlSeconds,
          });

          for (const g of planGroups) {
            const order = await tx.sellerOrder.create({
              data: {
                checkoutId: checkout.id,
                merchantId: g.merchantId,
                subtotalMinor: g.subtotal,
                shippingMinor: g.shipping,
                taxMinor: g.tax,
                totalMinor: g.total,
                fulfillment: g.fulfillment,
                billableGrams: g.billableGrams,
                // Snapshot del lugar de retiro: si la tienda cambia de dirección, este pedido conserva la suya.
                ...(g.fulfillment === 'PICKUP' && g.pickup
                  ? { pickupSnapshot: g.pickup as object }
                  : {}),
                items: {
                  create: g.lines.map((l) => ({
                    listingId: l.info.listingId,
                    variantId: l.info.variantId,
                    quantity: l.quantity,
                    unitPriceMinor: l.info.unitPriceMinor,
                    totalMinor: l.lineTotal,
                    taxMinor: includedIgvMinor(l.lineTotal),
                    // Snapshot de la compra: nombre, atributos, SKU, imagen y precio vigentes AHORA.
                    snapshot: {
                      productName: l.info.productName,
                      productSlug: l.info.productSlug,
                      variantAttributes: l.info.variantAttributes,
                      sellerSku: l.info.sellerSku,
                      coverMediaId: l.info.coverMediaId,
                      merchantName: g.merchantName,
                      currency: 'PEN',
                      unitPriceMinor: l.info.unitPriceMinor.toString(),
                    },
                  })),
                },
                history: {
                  create: { fromStatus: null, toStatus: 'PENDING_PAYMENT', actorId: userId },
                },
              },
            });
            void order;
          }
          await tx.cart.update({ where: { id: cartId! }, data: { status: 'CONVERTED' } });
          await this.audit.record(
            {
              actorId: userId,
              action: 'checkout.create',
              resourceType: 'Checkout',
              resourceId: checkout.id,
              metadata: { totalMinor: quote.totalMinor, orders: planGroups.length },
              meta,
            },
            tx,
          );
          await this.outbox.enqueue(
            {
              eventType: 'CheckoutCreated',
              aggregateType: 'Checkout',
              aggregateId: checkout.id,
              payload: { checkoutId: checkout.id, buyerId: userId, totalMinor: quote.totalMinor },
              correlationId: meta.requestId,
              dedupeKey: `checkout-created:${checkout.id}`,
            },
            tx,
          );
          return checkout.id;
        },
        { timeout: 20_000, maxWait: 10_000 },
      );
      return this.get(userId, checkoutId);
    } catch (e) {
      // Reintento concurrente con la misma Idempotency-Key: si otra petición ya creó el checkout con esta clave
      // (la primera consumió el carrito), se devuelve ese resultado en lugar de un error espurio.
      const winner = await this.prisma.checkout.findUnique({
        where: { buyerId_idempotencyKey: { buyerId: userId, idempotencyKey } },
        select: { id: true },
      });
      if (winner) return this.get(userId, winner.id);
      throw e;
    }
  }

  async get(userId: string, id: string): Promise<CheckoutDto> {
    const row = await this.prisma.checkout.findFirst({
      where: { id, buyerId: userId },
      include: checkoutInclude,
    });
    // Un checkout ajeno responde 404: no se revela su existencia (IDOR).
    if (!row) throw notFound('Checkout no encontrado');
    return toCheckoutDto(row);
  }

  async cancel(auth: AuthContext, id: string, meta: RequestMeta): Promise<CheckoutDto> {
    const userId = auth.user.id;
    const current = await this.prisma.checkout.findFirst({ where: { id, buyerId: userId } });
    if (!current) throw notFound('Checkout no encontrado');
    if (current.status === 'CANCELED') return this.get(userId, id); // idempotente
    // Con pagos parciales solo se cancelan los pedidos SIN pagar; los pagados siguen su curso (invariante 12).
    if (current.status !== 'PAYMENT_PENDING' && current.status !== 'PARTIALLY_PAID') {
      throw conflict(
        'Este checkout ya no puede cancelarse (ya está pagado o venció).',
        ErrorCode.INVALID_STATE,
      );
    }
    const closed = await closeUnpaidCheckout(this.prisma, id, 'CANCELED', { actorId: userId });
    if (!closed) {
      throw conflict(
        'Este checkout ya no puede cancelarse (tiene pagos).',
        ErrorCode.INVALID_STATE,
      );
    }
    await this.audit.record({
      actorId: userId,
      action: 'checkout.cancel',
      resourceType: 'Checkout',
      resourceId: id,
      meta,
    });
    return this.get(userId, id);
  }
}
