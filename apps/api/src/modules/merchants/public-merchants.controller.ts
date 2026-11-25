import { effectiveWhatsapp } from '@marketplace/contracts';
import { Controller, Get, Inject, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ApiTags } from '@nestjs/swagger';
import type { PrismaClient } from '@marketplace/database';
import type { PublicMerchantDto } from '@marketplace/contracts';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { notFound } from '../../shared/http/app-error.js';
import { Public } from '../access/access.decorators.js';
import { StoreService } from './store.service.js';

const PUBLIC_SELECT = {
  slug: true,
  name: true,
  description: true,
  type: true,
  verificationLevel: true,
  whatsappNumber: true,
  contactPhone: true,
  approvedAt: true,
  logoSha256: true,
  shippingPolicy: true,
  returnPolicy: true,
  businessHours: true,
} as const;

/** Datos públicos mínimos de comercios aprobados. Suspendidos/borradores no se exponen. */
@ApiTags('public')
@Public()
@Controller('merchants')
export class PublicMerchantsController {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly store: StoreService,
  ) {}

  private toDto(m: {
    slug: string;
    name: string;
    description: string | null;
    type: 'PLATFORM' | 'THIRD_PARTY';
    verificationLevel: 'UNVERIFIED' | 'IDENTITY_VERIFIED' | 'BUSINESS_VERIFIED';
    whatsappNumber: string | null;
    contactPhone: string;
    approvedAt: Date | null;
    logoSha256: string | null;
    shippingPolicy: string | null;
    returnPolicy: string | null;
    businessHours: string | null;
  }): PublicMerchantDto {
    return {
      slug: m.slug,
      name: m.name,
      description: m.description,
      type: m.type,
      verificationLevel: m.verificationLevel,
      acceptsOrders: m.type === 'PLATFORM' || m.verificationLevel !== 'UNVERIFIED',
      whatsapp: effectiveWhatsapp(m),
      approvedAt: m.approvedAt?.toISOString() ?? null,
      logoSha256: m.logoSha256,
      shippingPolicy: m.shippingPolicy,
      returnPolicy: m.returnPolicy,
      businessHours: m.businessHours,
    };
  }

  @Get('public')
  async list(): Promise<PublicMerchantDto[]> {
    const rows = await this.prisma.merchant.findMany({
      where: { status: 'APPROVED', publicStoreEnabled: true },
      orderBy: { name: 'asc' },
      take: 60,
      select: PUBLIC_SELECT,
    });
    return rows.map((r) => this.toDto(r));
  }

  /** Logo público e inmutable por huella (la URL cambia al cambiar el archivo). */
  @Get(':slug/logo')
  async logo(@Param('slug') slug: string, @Res() res: Response): Promise<void> {
    const logo = await this.store.publicLogo(slug);
    res.setHeader('Content-Type', logo.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('ETag', `"${logo.sha}"`);
    if (logo.contentLength !== undefined)
      res.setHeader('Content-Length', String(logo.contentLength));
    logo.body.pipe(res);
  }

  @Get(':slug/public')
  async bySlug(@Param('slug') slug: string): Promise<PublicMerchantDto> {
    const row = await this.prisma.merchant.findFirst({
      where: { slug: slug.toLowerCase(), status: 'APPROVED', publicStoreEnabled: true },
      select: PUBLIC_SELECT,
    });
    if (!row) throw notFound('Tienda no encontrada');
    return this.toDto(row);
  }
}
