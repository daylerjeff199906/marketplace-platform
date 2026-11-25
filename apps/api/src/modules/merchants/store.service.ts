import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@marketplace/database';
import { ErrorCode, effectiveWhatsapp, type StoreSettingsDto } from '@marketplace/contracts';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { AppError, conflict, notFound } from '../../shared/http/app-error.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { sniffImage } from '../../shared/storage/image-sniff.js';
import { ObjectStorage, type StoredObject } from '../../shared/storage/storage.module.js';

const MAX_LOGO_BYTES = 1_048_576;

/** Presencia pública de la tienda: logo, descripción, políticas y horario. */
@Injectable()
export class StoreService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly storage: ObjectStorage,
    private readonly audit: AuditService,
  ) {}

  private toDto(m: {
    lowStockThreshold: number;
    whatsappNumber: string | null;
    contactPhone: string;
    pickupEnabled: boolean;
    publicStoreEnabled: boolean;
    pickupInstructions: string | null;
    defaultItemWeightGrams: number;
    slug: string;
    description: string | null;
    logoSha256: string | null;
    shippingPolicy: string | null;
    returnPolicy: string | null;
    businessHours: string | null;
  }): StoreSettingsDto {
    return {
      lowStockThreshold: m.lowStockThreshold,
      whatsappNumber: m.whatsappNumber,
      publicWhatsapp: effectiveWhatsapp(m),
      pickupEnabled: m.pickupEnabled,
      publicStoreEnabled: m.publicStoreEnabled,
      pickupInstructions: m.pickupInstructions,
      defaultItemWeightGrams: m.defaultItemWeightGrams,
      slug: m.slug,
      description: m.description,
      logoSha256: m.logoSha256,
      shippingPolicy: m.shippingPolicy,
      returnPolicy: m.returnPolicy,
      businessHours: m.businessHours,
    };
  }

  private async load(ctx: MerchantContext) {
    return this.prisma.merchant.findUniqueOrThrow({ where: { id: ctx.merchantId } });
  }

  async get(ctx: MerchantContext): Promise<StoreSettingsDto> {
    return this.toDto(await this.load(ctx));
  }

  async update(
    auth: AuthContext,
    ctx: MerchantContext,
    input: {
      description?: string | null;
      shippingPolicy?: string | null;
      returnPolicy?: string | null;
      businessHours?: string | null;
      lowStockThreshold?: number;
      whatsappNumber?: string | null;
      pickupEnabled?: boolean;
      publicStoreEnabled?: boolean;
      pickupInstructions?: string | null;
      defaultItemWeightGrams?: number;
    },
    meta: RequestMeta,
  ): Promise<StoreSettingsDto> {
    const m = await this.load(ctx);
    if (m.status === 'REJECTED')
      throw conflict(
        'Tu solicitud fue rechazada: no puedes editar la tienda.',
        ErrorCode.INVALID_STATE,
      );
    // El recojo exige una dirección de tienda registrada: es a donde irá el comprador.
    if (input.pickupEnabled === true) {
      const hasAddress = await this.prisma.merchantAddress.count({
        where: { merchantId: ctx.merchantId, kind: 'STORE' },
      });
      if (hasAddress === 0)
        throw conflict(
          'Para ofrecer recojo en tienda primero registra la dirección de tu tienda.',
          ErrorCode.INVALID_STATE,
        );
    }
    const data = Object.fromEntries(
      Object.entries(input).map(([k, v]) => [k, v === '' ? null : v]),
    );
    const row = await this.prisma.$transaction(async (tx) => {
      const r = await tx.merchant.update({ where: { id: ctx.merchantId }, data });
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: ctx.merchantId,
          action: 'store.update',
          resourceType: 'Merchant',
          resourceId: ctx.merchantId,
          metadata: { fields: Object.keys(input) },
          meta,
        },
        tx,
      );
      return r;
    });
    return this.toDto(row);
  }

  async setLogo(
    auth: AuthContext,
    ctx: MerchantContext,
    file: { buffer: Buffer; size: number } | undefined,
    meta: RequestMeta,
  ): Promise<StoreSettingsDto> {
    if (!file || file.size === 0)
      throw new AppError(ErrorCode.UPLOAD_INVALID, 'Adjunta una imagen en el campo "file".', 400);
    if (file.size > MAX_LOGO_BYTES)
      throw new AppError(ErrorCode.UPLOAD_INVALID, 'El logo supera 1 MB.', 400);
    const kind = sniffImage(file.buffer); // tipo REAL por firma (no se confía en el Content-Type)
    if (!kind)
      throw new AppError(
        ErrorCode.UPLOAD_INVALID,
        'Formato no admitido. Usa JPEG, PNG o WebP.',
        400,
      );
    const m = await this.load(ctx);
    if (m.status === 'REJECTED')
      throw conflict(
        'Tu solicitud fue rechazada: no puedes editar la tienda.',
        ErrorCode.INVALID_STATE,
      );
    const sha = createHash('sha256').update(file.buffer).digest('hex');
    const key = `merchants/${ctx.merchantId}/logo-${sha.slice(0, 16)}.${kind.ext}`;
    await this.storage.put(key, file.buffer, kind.mime);
    const row = await this.prisma.$transaction(async (tx) => {
      const r = await tx.merchant.update({
        where: { id: ctx.merchantId },
        data: { logoKey: key, logoMime: kind.mime, logoSha256: sha },
      });
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: ctx.merchantId,
          action: 'store.logo_set',
          resourceType: 'Merchant',
          resourceId: ctx.merchantId,
          metadata: { mime: kind.mime, sizeBytes: file.size },
          meta,
        },
        tx,
      );
      return r;
    });
    return this.toDto(row);
  }

  async removeLogo(
    auth: AuthContext,
    ctx: MerchantContext,
    meta: RequestMeta,
  ): Promise<StoreSettingsDto> {
    const row = await this.prisma.$transaction(async (tx) => {
      const r = await tx.merchant.update({
        where: { id: ctx.merchantId },
        data: { logoKey: null, logoMime: null, logoSha256: null },
      });
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: ctx.merchantId,
          action: 'store.logo_remove',
          resourceType: 'Merchant',
          resourceId: ctx.merchantId,
          meta,
        },
        tx,
      );
      return r;
    });
    return this.toDto(row);
  }

  /** Logo público: solo de tiendas aprobadas (suspendidas/borradores no se exponen). */
  async publicLogo(slug: string): Promise<StoredObject & { sha: string }> {
    const m = await this.prisma.merchant.findFirst({
      where: { slug: slug.toLowerCase(), status: 'APPROVED', publicStoreEnabled: true },
      select: { logoKey: true, logoSha256: true },
    });
    if (!m?.logoKey || !m.logoSha256) throw notFound('Esta tienda no tiene logo');
    return { ...(await this.storage.get(m.logoKey)), sha: m.logoSha256 };
  }
}
