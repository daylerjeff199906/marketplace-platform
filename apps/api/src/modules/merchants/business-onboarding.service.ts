import { Inject, Injectable } from '@nestjs/common';
import { Prisma, type PrismaClient } from '@marketplace/database';
import { ErrorCode } from '@marketplace/contracts';
import { SecretBox, randomToken, sha256 } from '@marketplace/core';
import { normalizeEmail, type CreateBusinessInput } from '@marketplace/validators';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { conflict, notFound } from '../../shared/http/app-error.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';
import { PasswordService } from '../identity/password.service.js';

const SETUP_TTL_MS = 7 * 24 * 3_600_000;

export interface BusinessCreated {
  merchantId: string;
  name: string;
  slug: string;
  ownerEmail: string;
  /** true = el titular ya tenía contraseña: recibe un aviso para ingresar, no un enlace de activación. */
  ownerHadAccount: boolean;
  /** Enlace de activación (solo cuando hace falta). Se muestra una vez; el administrador puede enviarlo por WhatsApp. */
  setupUrl: string | null;
}

const slugify = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

/**
 * Alta de negocios por el administrador (registro cerrado): crea el comercio YA aprobado, a su titular (cuenta sin
 * contraseña) y un enlace de activación de un solo uso. El titular define su contraseña, completa sus configuraciones
 * previas, sube sus productos con precios y publica. Todo queda auditado.
 */
@Injectable()
export class BusinessOnboardingService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly secretBox: SecretBox,
    private readonly passwords: PasswordService,
  ) {}

  private async uniqueSlug(base: string): Promise<string> {
    const root = slugify(base) || 'negocio';
    for (let i = 0; i < 6; i++) {
      const candidate =
        i === 0
          ? root
          : `${root}-${randomToken(3)
              .toLowerCase()
              .replace(/[^a-z0-9]/g, '')}`;
      if ((await this.prisma.merchant.count({ where: { slug: candidate } })) === 0)
        return candidate;
    }
    return `${root}-${Date.now().toString(36)}`;
  }

  private setupUrl(token: string): string {
    return `${this.config.SELLER_URL}/activar?token=${encodeURIComponent(token)}`;
  }

  /** Invalida enlaces de activación anteriores y crea uno nuevo; encola el correo si se pide. */
  private async issueSetupToken(
    tx: Prisma.TransactionClient,
    userId: string,
    merchantName: string,
    sendEmail: boolean,
    correlationId: string,
  ): Promise<string> {
    const token = randomToken(32);
    await tx.userToken.updateMany({
      where: { userId, purpose: 'ACCOUNT_SETUP', usedAt: null },
      data: { usedAt: new Date() },
    });
    await tx.userToken.create({
      data: {
        userId,
        purpose: 'ACCOUNT_SETUP',
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + SETUP_TTL_MS),
      },
    });
    if (sendEmail) {
      await this.outbox.enqueue(
        {
          eventType: 'AccountSetupRequested',
          aggregateType: 'User',
          aggregateId: userId,
          payload: { userId, merchantName, tokenEnc: this.secretBox.encrypt(token) },
          correlationId,
          dedupeKey: `account-setup:${sha256(token)}`,
        },
        tx,
      );
    }
    return token;
  }

  async create(
    auth: AuthContext,
    input: CreateBusinessInput,
    meta: RequestMeta,
  ): Promise<BusinessCreated> {
    const emailNormalized = normalizeEmail(input.ownerEmail);
    const slug = input.slug ?? (await this.uniqueSlug(input.name));
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        let user = await tx.user.findUnique({ where: { emailNormalized } });
        const hadAccount = Boolean(user?.hasPassword);
        if (user && user.status !== 'ACTIVE') {
          throw conflict('La cuenta de ese correo está deshabilitada.', ErrorCode.INVALID_STATE);
        }
        user ??= await tx.user.create({
          data: {
            email: input.ownerEmail.trim(),
            emailNormalized,
            // Sin contraseña propia hasta activar: el hash es de un valor aleatorio que nadie conoce.
            passwordHash: await this.passwords.hash(randomToken(32)),
            hasPassword: false,
            displayName: input.ownerName,
          },
        });
        const now = new Date();
        const merchant = await tx.merchant.create({
          data: {
            type: 'THIRD_PARTY',
            name: input.name,
            slug,
            contactEmail: input.ownerEmail.trim(),
            contactPhone: input.contactPhone,
            whatsappNumber: input.whatsappNumber,
            sellerKind: input.sellerKind,
            status: 'APPROVED',
            statusReason: null,
            submittedAt: now,
            approvedAt: now,
            onboardingStep: 4,
            createdById: auth.user.id,
          },
        });
        await tx.merchantMember.create({
          data: {
            merchantId: merchant.id,
            userId: user.id,
            role: 'OWNER',
            invitedById: auth.user.id,
          },
        });
        await tx.merchantStatusEvent.create({
          data: {
            merchantId: merchant.id,
            fromStatus: null,
            toStatus: 'APPROVED',
            actorId: auth.user.id,
            reason: 'Negocio creado por la plataforma',
          },
        });
        let token: string | null = null;
        if (hadAccount) {
          await this.outbox.enqueue(
            {
              eventType: 'MerchantAssignedToUser',
              aggregateType: 'Merchant',
              aggregateId: merchant.id,
              payload: { userId: user.id, merchantName: merchant.name },
              correlationId: meta.requestId,
              dedupeKey: `merchant-assigned:${merchant.id}`,
            },
            tx,
          );
        } else {
          token = await this.issueSetupToken(tx, user.id, merchant.name, true, meta.requestId);
        }
        await this.audit.record(
          {
            actorId: auth.user.id,
            merchantId: merchant.id,
            action: 'merchant.created_by_admin',
            resourceType: 'Merchant',
            resourceId: merchant.id,
            metadata: { slug, ownerHadAccount: hadAccount },
            meta,
          },
          tx,
        );
        return { merchant, hadAccount, token };
      });
      return {
        merchantId: result.merchant.id,
        name: result.merchant.name,
        slug: result.merchant.slug,
        ownerEmail: input.ownerEmail.trim(),
        ownerHadAccount: result.hadAccount,
        setupUrl: result.token ? this.setupUrl(result.token) : null,
      };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw conflict('Ese identificador de negocio ya está en uso.', ErrorCode.SLUG_TAKEN);
      }
      throw e;
    }
  }

  /** Genera un enlace de activación nuevo para el titular (el anterior deja de valer). */
  async resendSetup(
    auth: AuthContext,
    merchantId: string,
    sendEmail: boolean,
    meta: RequestMeta,
  ): Promise<{ setupUrl: string }> {
    const owner = await this.prisma.merchantMember.findFirst({
      where: { merchantId, role: 'OWNER', status: 'ACTIVE', merchant: { type: 'THIRD_PARTY' } },
      include: { user: true, merchant: { select: { name: true } } },
    });
    if (!owner) throw notFound('Negocio no encontrado');
    if (owner.user.hasPassword) {
      throw conflict(
        'El titular ya activó su cuenta. Si olvidó su contraseña puede recuperarla desde el ingreso.',
        ErrorCode.INVALID_STATE,
      );
    }
    const token = await this.prisma.$transaction(async (tx) => {
      const t = await this.issueSetupToken(
        tx,
        owner.userId,
        owner.merchant.name,
        sendEmail,
        meta.requestId,
      );
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId,
          action: 'merchant.setup_link_issued',
          resourceType: 'Merchant',
          resourceId: merchantId,
          metadata: { sendEmail },
          meta,
        },
        tx,
      );
      return t;
    });
    return { setupUrl: this.setupUrl(token) };
  }
}
