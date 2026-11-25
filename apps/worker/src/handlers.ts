import type { PrismaClient, OutboxEvent } from '@marketplace/database';
import { Prisma } from '@marketplace/database';
import type { Logger, SecretBox, WorkerEnv } from '@marketplace/core';
import {
  FISCAL_DOC_LABELS,
  SELLER_DOCUMENT_KINDS,
  minorToDecimalString,
} from '@marketplace/contracts';
import { templates, type EmailContent } from './templates.js';

export interface Mailer {
  send(to: string, content: EmailContent): Promise<void>;
}

export interface HandlerDeps {
  prisma: PrismaClient;
  mailer: Mailer;
  secretBox: SecretBox;
  env: WorkerEnv;
  logger: Logger;
}

type Audience = 'STOREFRONT' | 'SELLER' | 'ADMIN';
const baseUrl = (env: WorkerEnv, audience: Audience) =>
  ({ STOREFRONT: env.STOREFRONT_URL, SELLER: env.SELLER_URL, ADMIN: env.ADMIN_URL })[audience];

/**
 * Envía un correo exactamente-una-vez a nivel lógico: la fila Notification (única por
 * evento+plantilla+usuario) hace idempotente el consumidor ante reentregas del outbox.
 */
async function notifyUser(
  deps: HandlerDeps,
  event: OutboxEvent,
  userId: string,
  template: string,
  build: (user: { displayName: string }) => EmailContent,
): Promise<void> {
  const user = await deps.prisma.user.findUnique({ where: { id: userId } });
  if (!user) return;
  let notification;
  try {
    notification = await deps.prisma.notification.create({
      data: { userId, channel: 'EMAIL', template, sourceEventId: event.id },
    });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'))
      throw error;
    notification = await deps.prisma.notification.findFirstOrThrow({
      where: { userId, channel: 'EMAIL', template, sourceEventId: event.id },
    });
    if (notification.status === 'SENT') return;
  }
  try {
    await deps.mailer.send(user.email, build(user));
    await deps.prisma.notification.update({
      where: { id: notification.id },
      data: { status: 'SENT', sentAt: new Date(), error: null },
    });
  } catch (error) {
    await deps.prisma.notification.update({
      where: { id: notification.id },
      data: {
        status: 'FAILED',
        error: error instanceof Error ? error.message.slice(0, 300) : 'error',
      },
    });
    throw error; // el outbox reintenta con backoff
  }
}

async function ownersOf(deps: HandlerDeps, merchantId: string): Promise<string[]> {
  const members = await deps.prisma.merchantMember.findMany({
    where: { merchantId, role: 'OWNER', status: 'ACTIVE' },
    select: { userId: true },
  });
  return members.map((m) => m.userId);
}

type Handler = (deps: HandlerDeps, event: OutboxEvent) => Promise<void>;

interface TokenPayload {
  userId: string;
  audience: Audience;
  tokenEnc: string;
}
interface MerchantPayload {
  merchantId: string;
  merchantName: string;
  reason?: string;
}

interface ProductPayload {
  merchantId: string;
  productName: string;
  reason?: string;
}
interface ListingPayload extends ProductPayload {
  sellerSku: string;
}

const app = (d: HandlerDeps) => d.env.APP_NAME;

export const handlers: Record<string, Handler> = {
  async EmailVerificationRequested(deps, event) {
    const p = event.payload as unknown as TokenPayload;
    const token = deps.secretBox.decrypt(p.tokenEnc);
    const url = `${baseUrl(deps.env, p.audience)}/verificar-correo?token=${encodeURIComponent(token)}`;
    await notifyUser(deps, event, p.userId, 'email-verification', (u) =>
      templates.emailVerification(app(deps), u.displayName, url),
    );
  },
  async PasswordResetRequested(deps, event) {
    const p = event.payload as unknown as TokenPayload;
    const token = deps.secretBox.decrypt(p.tokenEnc);
    const url = `${baseUrl(deps.env, p.audience)}/restablecer?token=${encodeURIComponent(token)}`;
    await notifyUser(deps, event, p.userId, 'password-reset', (u) =>
      templates.passwordReset(app(deps), u.displayName, url),
    );
  },
  async AccountSetupRequested(deps, event) {
    const p = event.payload as unknown as {
      userId: string;
      merchantName: string;
      tokenEnc: string;
    };
    const token = deps.secretBox.decrypt(p.tokenEnc);
    const url = `${deps.env.SELLER_URL}/activar?token=${encodeURIComponent(token)}`;
    await notifyUser(deps, event, p.userId, 'account-setup', (u) =>
      templates.accountSetup(app(deps), u.displayName, p.merchantName, url),
    );
  },
  async MerchantAssignedToUser(deps, event) {
    const p = event.payload as unknown as { userId: string; merchantName: string };
    await notifyUser(deps, event, p.userId, 'merchant-assigned', (u) =>
      templates.merchantAssigned(
        app(deps),
        u.displayName,
        p.merchantName,
        `${deps.env.SELLER_URL}/ingresar`,
      ),
    );
  },
  async AccountAlreadyExists(deps, event) {
    const p = event.payload as unknown as { userId: string; audience: Audience };
    const url = `${baseUrl(deps.env, p.audience)}/ingresar`;
    await notifyUser(deps, event, p.userId, 'account-exists', (u) =>
      templates.accountExists(app(deps), u.displayName, url),
    );
  },
  async MerchantSubmitted(deps, event) {
    const p = event.payload as unknown as MerchantPayload;
    for (const userId of await ownersOf(deps, p.merchantId)) {
      await notifyUser(deps, event, userId, 'merchant-submitted', () =>
        templates.merchantSubmitted(app(deps), p.merchantName),
      );
    }
  },
  async MerchantApproved(deps, event) {
    const p = event.payload as unknown as MerchantPayload;
    for (const userId of await ownersOf(deps, p.merchantId)) {
      await notifyUser(deps, event, userId, 'merchant-approved', () =>
        templates.merchantApproved(app(deps), p.merchantName, `${deps.env.SELLER_URL}/dashboard`),
      );
    }
  },
  async MerchantChangesRequested(deps, event) {
    const p = event.payload as unknown as MerchantPayload;
    for (const userId of await ownersOf(deps, p.merchantId)) {
      await notifyUser(deps, event, userId, 'merchant-changes-requested', () =>
        templates.merchantChangesRequested(
          app(deps),
          p.merchantName,
          p.reason ?? '',
          `${deps.env.SELLER_URL}/onboarding/status`,
        ),
      );
    }
  },
  async MerchantRejected(deps, event) {
    const p = event.payload as unknown as MerchantPayload;
    for (const userId of await ownersOf(deps, p.merchantId)) {
      await notifyUser(deps, event, userId, 'merchant-rejected', () =>
        templates.merchantRejected(app(deps), p.merchantName, p.reason ?? ''),
      );
    }
  },
  async MerchantSuspended(deps, event) {
    const p = event.payload as unknown as MerchantPayload;
    for (const userId of await ownersOf(deps, p.merchantId)) {
      await notifyUser(deps, event, userId, 'merchant-suspended', () =>
        templates.merchantSuspended(app(deps), p.merchantName, p.reason ?? ''),
      );
    }
  },
  async ProductApproved(deps, event) {
    const p = event.payload as unknown as ProductPayload;
    for (const userId of await ownersOf(deps, p.merchantId)) {
      await notifyUser(deps, event, userId, 'product-approved', () =>
        templates.productApproved(app(deps), p.productName, `${deps.env.SELLER_URL}/products`),
      );
    }
  },
  async ProductRejected(deps, event) {
    const p = event.payload as unknown as ProductPayload;
    for (const userId of await ownersOf(deps, p.merchantId)) {
      await notifyUser(deps, event, userId, 'product-rejected', () =>
        templates.productRejected(
          app(deps),
          p.productName,
          p.reason ?? '',
          `${deps.env.SELLER_URL}/products?view=products`,
        ),
      );
    }
  },
  async ListingApproved(deps, event) {
    const p = event.payload as unknown as ListingPayload;
    for (const userId of await ownersOf(deps, p.merchantId)) {
      await notifyUser(deps, event, userId, 'listing-approved', () =>
        templates.listingApproved(
          app(deps),
          p.productName,
          p.sellerSku,
          `${deps.env.SELLER_URL}/products`,
        ),
      );
    }
  },
  async ListingRejected(deps, event) {
    const p = event.payload as unknown as ListingPayload;
    for (const userId of await ownersOf(deps, p.merchantId)) {
      await notifyUser(deps, event, userId, 'listing-rejected', () =>
        templates.listingRejected(
          app(deps),
          p.productName,
          p.sellerSku,
          p.reason ?? '',
          `${deps.env.SELLER_URL}/products`,
        ),
      );
    }
  },
  async ListingPausedByAdmin(deps, event) {
    const p = event.payload as unknown as ListingPayload;
    for (const userId of await ownersOf(deps, p.merchantId)) {
      await notifyUser(deps, event, userId, 'listing-paused-admin', () =>
        templates.listingPausedByAdmin(app(deps), p.productName, p.sellerSku, p.reason ?? ''),
      );
    }
  },
  async SellerOrderShipped(deps, event) {
    const p = event.payload as unknown as {
      buyerId: string;
      orderNumber: number;
      merchantName: string;
      carrier: string;
      trackingCode?: string;
      pickup?: { addressLine: string; instructions: string | null; hours: string | null } | null;
    };
    await notifyUser(deps, event, p.buyerId, 'order-shipped', (u) =>
      templates.orderShipped(
        app(deps),
        u.displayName,
        p.orderNumber,
        p.merchantName,
        p.carrier,
        p.trackingCode,
        `${deps.env.STOREFRONT_URL}/cuenta/pedidos`,
        p.pickup ?? null,
      ),
    );
  },
  async OrderPaid(deps, event) {
    const p = event.payload as unknown as { sellerOrderId: string };
    const order = await deps.prisma.sellerOrder.findUnique({
      where: { id: p.sellerOrderId },
      include: { merchant: { select: { name: true } }, checkout: { select: { buyerId: true } } },
    });
    if (!order) return;
    const total = minorToDecimalString(order.totalMinor);
    await notifyUser(deps, event, order.checkout.buyerId, 'order-paid-buyer', (u) =>
      templates.orderPaidBuyer(
        app(deps),
        u.displayName,
        order.number,
        order.merchant.name,
        total,
        `${deps.env.STOREFRONT_URL}/cuenta/pedidos`,
      ),
    );
    for (const userId of await ownersOf(deps, order.merchantId)) {
      await notifyUser(deps, event, userId, 'order-paid-seller', () =>
        templates.orderPaidSeller(
          app(deps),
          order.number,
          total,
          `${deps.env.SELLER_URL}/orders/${order.id}`,
        ),
      );
    }
  },
  async RefundProcessed(deps, event) {
    const p = event.payload as unknown as {
      buyerId: string;
      orderNumber: number;
      amountMinor: string;
      total: boolean;
    };
    await notifyUser(deps, event, p.buyerId, 'refund-processed', (u) =>
      templates.refundProcessed(
        app(deps),
        u.displayName,
        p.orderNumber,
        minorToDecimalString(BigInt(p.amountMinor)),
        p.total,
      ),
    );
  },
  async InvoiceIssued(deps, event) {
    const p = event.payload as unknown as {
      buyerId: string;
      orderNumber: number;
      type: 'FACTURA' | 'BOLETA' | 'NOTA_CREDITO';
      simulated: boolean;
    };
    await notifyUser(deps, event, p.buyerId, 'invoice-issued', (u) =>
      templates.invoiceIssued(
        app(deps),
        u.displayName,
        p.orderNumber,
        FISCAL_DOC_LABELS[p.type],
        p.simulated,
        `${deps.env.STOREFRONT_URL}/cuenta/pedidos`,
      ),
    );
  },
  async ReturnRequested(deps, event) {
    const p = event.payload as unknown as {
      merchantId: string;
      orderNumber: number;
      returnNumber: number;
    };
    for (const userId of await ownersOf(deps, p.merchantId)) {
      await notifyUser(deps, event, userId, 'return-requested', () =>
        templates.returnRequested(
          app(deps),
          p.orderNumber,
          p.returnNumber,
          `${deps.env.SELLER_URL}/returns`,
        ),
      );
    }
  },
  async ReturnDecided(deps, event) {
    const p = event.payload as unknown as {
      buyerId: string;
      orderNumber: number;
      returnNumber: number;
      approved: boolean;
      note: string | null;
    };
    await notifyUser(deps, event, p.buyerId, 'return-decided', (u) =>
      templates.returnDecided(
        app(deps),
        u.displayName,
        p.orderNumber,
        p.returnNumber,
        p.approved,
        p.note,
        `${deps.env.STOREFRONT_URL}/cuenta/devoluciones`,
      ),
    );
  },
  /** La persona invitada puede no tener cuenta aún: se escribe al correo de la invitación (sin Notification por usuario). */
  async TeamInvitationCreated(deps, event) {
    const p = event.payload as unknown as {
      email: string;
      merchantName: string;
      role: 'MANAGER' | 'STAFF';
      inviter: string;
      tokenEnc: string;
    };
    const token = deps.secretBox.decrypt(p.tokenEnc);
    const url = `${deps.env.SELLER_URL}/invitacion?token=${encodeURIComponent(token)}`;
    await deps.mailer.send(
      p.email,
      templates.teamInvitation(
        app(deps),
        p.inviter,
        p.merchantName,
        p.role === 'MANAGER' ? 'gerente' : 'personal de bodega',
        url,
      ),
    );
  },
  async DocumentReviewed(deps, event) {
    const p = event.payload as unknown as {
      merchantId: string;
      kind: keyof typeof SELLER_DOCUMENT_KINDS;
      accepted: boolean;
      note: string | null;
    };
    for (const userId of await ownersOf(deps, p.merchantId)) {
      await notifyUser(deps, event, userId, 'document-reviewed', () =>
        templates.documentReviewed(
          app(deps),
          SELLER_DOCUMENT_KINDS[p.kind] ?? p.kind,
          p.accepted,
          p.note,
          `${deps.env.SELLER_URL}/settings/documents`,
        ),
      );
    }
  },
  async MerchantChangeDecided(deps, event) {
    const p = event.payload as unknown as {
      merchantName: string;
      kind: 'TAX_PROFILE' | 'OWNERSHIP';
      approved: boolean;
      note: string | null;
      requestedById: string;
      newOwnerUserId?: string;
    };
    const url = `${deps.env.SELLER_URL}/settings/changes`;
    // Quien lo pidió recibe el resultado.
    await notifyUser(deps, event, p.requestedById, 'merchant-change-decided', () =>
      templates.merchantChangeDecided(app(deps), p.merchantName, p.kind, p.approved, p.note, url),
    );
    // Y, si se aprobó el traspaso, la persona que ahora es titular.
    if (
      p.approved &&
      p.kind === 'OWNERSHIP' &&
      p.newOwnerUserId &&
      p.newOwnerUserId !== p.requestedById
    ) {
      await notifyUser(deps, event, p.newOwnerUserId, 'merchant-change-new-owner', () =>
        templates.merchantNewOwner(app(deps), p.merchantName, `${deps.env.SELLER_URL}/dashboard`),
      );
    }
  },
  async MerchantIdentityReviewed(deps, event) {
    const p = event.payload as unknown as {
      merchantId: string;
      merchantName: string;
      verified: boolean;
      note: string | null;
    };
    for (const userId of await ownersOf(deps, p.merchantId)) {
      await notifyUser(deps, event, userId, 'identity-reviewed', () =>
        templates.identityReviewed(
          app(deps),
          p.merchantName,
          p.verified,
          p.note,
          `${deps.env.SELLER_URL}/settings/verification`,
        ),
      );
    }
  },
  async MerchantReactivated(deps, event) {
    const p = event.payload as unknown as MerchantPayload;
    for (const userId of await ownersOf(deps, p.merchantId)) {
      await notifyUser(deps, event, userId, 'merchant-reactivated', () =>
        templates.merchantReactivated(
          app(deps),
          p.merchantName,
          `${deps.env.SELLER_URL}/dashboard`,
        ),
      );
    }
  },
};
