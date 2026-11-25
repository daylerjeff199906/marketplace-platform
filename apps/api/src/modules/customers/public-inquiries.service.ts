import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@marketplace/database';
import type { PublicInquiryResultDto } from '@marketplace/contracts';
import type { publicInquirySchema, z } from '@marketplace/validators';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { notFound } from '../../shared/http/app-error.js';
import { isUniqueViolation } from '../../shared/prisma/errors.js';

/**
 * Consulta pública: antes de abrir WhatsApp el visitante deja nombre y teléfono. Se crea (o reutiliza, por teléfono)
 * el cliente del comercio y se anota qué producto miró. Nunca devuelve datos del cliente ni del negocio.
 */
@Injectable()
export class PublicInquiriesService {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  async record(
    slug: string,
    input: z.infer<typeof publicInquirySchema>,
  ): Promise<PublicInquiryResultDto> {
    const merchant = await this.prisma.merchant.findFirst({
      where: { slug, status: 'APPROVED', publicStoreEnabled: true },
      select: { id: true },
    });
    if (!merchant) throw notFound('Tienda no encontrada');

    // El producto debe ser una oferta de ESTE comercio; si no, se ignora (no se confía en el cliente).
    let productId: string | null = null;
    let productName: string | null = null;
    if (input.productSlug) {
      const listing = await this.prisma.listing.findFirst({
        where: { merchantId: merchant.id, variant: { product: { slug: input.productSlug } } },
        select: { variant: { select: { product: { select: { id: true, name: true } } } } },
      });
      if (listing) {
        productId = listing.variant.product.id;
        productName = listing.variant.product.name;
      }
    }

    const now = new Date();
    const find = () =>
      this.prisma.customer.findUnique({
        where: { merchantId_phone: { merchantId: merchant.id, phone: input.phone } },
        select: { id: true },
      });
    let customer = await find();
    if (customer) {
      // Reaparece: se desarchiva y sube en la lista; el nombre que el negocio ya corrigió no se pisa.
      await this.prisma.customer.update({
        where: { id: customer.id },
        data: { lastContactAt: now, archivedAt: null },
      });
    } else {
      try {
        customer = await this.prisma.customer.create({
          data: {
            merchantId: merchant.id,
            name: input.name,
            phone: input.phone,
            source: 'PUBLIC_INQUIRY',
            lastContactAt: now,
          },
          select: { id: true },
        });
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
        customer = await find(); // carrera: otra consulta lo creó un instante antes
      }
    }
    if (customer) {
      await this.prisma.customerInquiry.create({
        data: { merchantId: merchant.id, customerId: customer.id, productId, productName },
      });
    }
    return { ok: true };
  }
}
