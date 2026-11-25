import { Inject, Injectable } from '@nestjs/common';
import { Prisma, recomputeVerification, type PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  SELLER_DOCUMENT_KINDS,
  type MerchantChangeDto,
  type MerchantChangeKind,
  type MerchantChangeStatus,
  type Paginated,
  type SellerDocumentKind,
} from '@marketplace/contracts';
import { maskRuc } from '@marketplace/validators';
import type { OwnershipChangeInput, TaxChangeInput } from '@marketplace/validators';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { AppError, conflict, forbidden, notFound } from '../../shared/http/app-error.js';
import { paginated } from '../../shared/http/pagination.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { PasswordService } from '../identity/password.service.js';

interface TaxPayload {
  ruc: string;
  legalName: string;
  fiscalAddress: string;
  ubigeo: string;
}
interface OwnershipPayload {
  newOwnerUserId: string;
  /** Titular vigente al pedir el cambio: si cambió antes de decidir, la solicitud quedó vieja. */
  fromOwnerUserId: string;
}

const include = {
  merchant: { select: { id: true, name: true, slug: true } },
  requestedBy: { select: { displayName: true } },
} satisfies Prisma.MerchantChangeRequestInclude;
type Row = Prisma.MerchantChangeRequestGetPayload<{ include: typeof include }>;

/**
 * Cambios sensibles de un comercio ya aprobado: datos tributarios (RUC) y titular (propietario). Solo el titular los
 * pide, con su contraseña y un motivo; la plataforma los revisa con evidencia y, al decidir, la solicitud queda
 * inmutable. Nada se aplica por el solo hecho de pedirlo.
 *
 * Efectos de aprobar:
 *  - RUC distinto: el perfil anterior pasa a SUPERSEDED (se conserva: sus comprobantes ya emitidos no cambian) y nace
 *    uno nuevo «por verificar»; hasta verificarlo no se emiten comprobantes (invariante 9) y se baja el nivel de verificación.
 *  - Titular: el propietario pasa a gerente y el nuevo es propietario; se revoca la cuenta de cobro conectada (era del
 *    titular anterior: el nuevo debe conectar la suya) y se reinicia la verificación de identidad (era de otra persona).
 */
@Injectable()
export class MerchantChangesService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly passwords: PasswordService,
  ) {}

  /* ---------------- Mapeo ---------------- */

  private async toDtos(rows: Row[], opts: { revealRuc: boolean }): Promise<MerchantChangeDto[]> {
    const ownerIds = rows
      .filter((r) => r.kind === 'OWNERSHIP')
      .map((r) => (r.payload as unknown as OwnershipPayload).newOwnerUserId);
    const users = ownerIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: ownerIds } },
          select: { id: true, displayName: true, email: true },
        })
      : [];
    const docIds = [...new Set(rows.flatMap((r) => r.documentIds))];
    const docs = docIds.length
      ? await this.prisma.sellerDocument.findMany({
          where: { id: { in: docIds } },
          select: { id: true, kind: true, filename: true },
        })
      : [];
    const currentTax = new Map<string, string>();
    for (const r of rows.filter((x) => x.kind === 'TAX_PROFILE')) {
      if (currentTax.has(r.merchantId)) continue;
      const t = await this.prisma.merchantTaxProfile.findFirst({
        where: { merchantId: r.merchantId, status: { not: 'SUPERSEDED' } },
        orderBy: { createdAt: 'desc' },
        select: { ruc: true },
      });
      if (t) currentTax.set(r.merchantId, t.ruc);
    }
    return rows.map((r): MerchantChangeDto => {
      const tax = r.kind === 'TAX_PROFILE' ? (r.payload as unknown as TaxPayload) : null;
      const owner =
        r.kind === 'OWNERSHIP'
          ? users.find((u) => u.id === (r.payload as unknown as OwnershipPayload).newOwnerUserId)
          : undefined;
      const current = currentTax.get(r.merchantId);
      return {
        id: r.id,
        merchant: r.merchant,
        kind: r.kind,
        status: r.status,
        reason: r.reason,
        requestedByName: r.requestedBy.displayName,
        tax: tax
          ? {
              ruc: opts.revealRuc ? tax.ruc : null,
              rucMasked: maskRuc(tax.ruc),
              legalName: tax.legalName,
              fiscalAddress: tax.fiscalAddress,
              ubigeo: tax.ubigeo,
              currentRucMasked: current ? maskRuc(current) : null,
            }
          : null,
        newOwner: owner ? { userId: owner.id, name: owner.displayName, email: owner.email } : null,
        documents: r.documentIds
          .map((id) => docs.find((d) => d.id === id))
          .filter((d): d is NonNullable<typeof d> => d !== undefined)
          .map((d) => ({
            id: d.id,
            kind: d.kind,
            kindLabel: SELLER_DOCUMENT_KINDS[d.kind as SellerDocumentKind] ?? d.kind,
            filename: d.filename,
          })),
        decisionNote: r.decisionNote,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  /* ---------------- Vendedor (solo el titular) ---------------- */

  private requireOwner(ctx: MerchantContext): void {
    if (ctx.role !== 'OWNER')
      throw forbidden('Solo el titular del comercio puede pedir este cambio.');
  }

  /** Reautenticación: quien pide el cambio confirma su contraseña (las cuentas de Google no tienen una). */
  private async reauth(auth: AuthContext, password: string | undefined): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.user.id } });
    if (!user.hasPassword) return;
    if (!password || !(await this.passwords.verify(user.passwordHash, password))) {
      throw new AppError(
        ErrorCode.INVALID_CREDENTIALS,
        'Confirma tu contraseña para pedir este cambio.',
        400,
      );
    }
  }

  private async requireApproved(ctx: MerchantContext) {
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: ctx.merchantId } });
    if (m.type === 'PLATFORM')
      throw conflict('La tienda de la plataforma no admite este trámite.', ErrorCode.INVALID_STATE);
    if (m.status !== 'APPROVED') {
      throw conflict(
        'Este trámite es para comercios aprobados. Mientras tu solicitud no esté aprobada puedes editar tus datos directamente.',
        ErrorCode.INVALID_STATE,
      );
    }
    return m;
  }

  private async checkDocuments(ctx: MerchantContext, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const found = await this.prisma.sellerDocument.count({
      where: { id: { in: ids }, merchantId: ctx.merchantId, status: { not: 'REMOVED' } },
    });
    if (found !== new Set(ids).size)
      throw notFound('Uno de los documentos no existe en tu comercio');
  }

  async listMine(ctx: MerchantContext): Promise<MerchantChangeDto[]> {
    const rows = await this.prisma.merchantChangeRequest.findMany({
      where: { merchantId: ctx.merchantId },
      include,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    // Es el RUC del propio comercio: el titular lo ve completo.
    return this.toDtos(rows, { revealRuc: true });
  }

  private async create(
    auth: AuthContext,
    ctx: MerchantContext,
    kind: MerchantChangeKind,
    payload: object,
    reason: string,
    documentIds: string[],
    meta: RequestMeta,
  ): Promise<MerchantChangeDto> {
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const row = await tx.merchantChangeRequest.create({
          data: {
            merchantId: ctx.merchantId,
            kind,
            requestedById: auth.user.id,
            payload,
            reason,
            documentIds: [...new Set(documentIds)],
          },
        });
        await this.audit.record(
          {
            actorId: auth.user.id,
            merchantId: ctx.merchantId,
            action: 'merchant.change_requested',
            resourceType: 'MerchantChangeRequest',
            resourceId: row.id,
            metadata: { kind },
            meta,
          },
          tx,
        );
        return row.id;
      });
      const row = await this.prisma.merchantChangeRequest.findUniqueOrThrow({
        where: { id },
        include,
      });
      return (await this.toDtos([row], { revealRuc: true }))[0]!;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw conflict(
          'Ya tienes una solicitud de este tipo en revisión. Espera la respuesta o cancélala.',
          ErrorCode.CONFLICT,
        );
      }
      throw e;
    }
  }

  async requestTax(
    auth: AuthContext,
    ctx: MerchantContext,
    input: TaxChangeInput,
    meta: RequestMeta,
  ): Promise<MerchantChangeDto> {
    this.requireOwner(ctx);
    await this.requireApproved(ctx);
    await this.reauth(auth, input.password);
    await this.checkDocuments(ctx, input.documentIds);
    const current = await this.prisma.merchantTaxProfile.findFirst({
      where: { merchantId: ctx.merchantId, status: { not: 'SUPERSEDED' } },
      orderBy: { createdAt: 'desc' },
    });
    if (
      current &&
      current.ruc === input.ruc &&
      current.legalName === input.legalName &&
      current.fiscalAddress === input.fiscalAddress &&
      current.ubigeo === input.ubigeo
    ) {
      throw conflict(
        'Los datos son los mismos que ya tienes registrados.',
        ErrorCode.VALIDATION_FAILED,
      );
    }
    if (input.ruc !== current?.ruc) await this.assertRucFree(input.ruc, ctx.merchantId);
    const payload: TaxPayload = {
      ruc: input.ruc,
      legalName: input.legalName,
      fiscalAddress: input.fiscalAddress,
      ubigeo: input.ubigeo,
    };
    return this.create(auth, ctx, 'TAX_PROFILE', payload, input.reason, input.documentIds, meta);
  }

  async requestOwnership(
    auth: AuthContext,
    ctx: MerchantContext,
    input: OwnershipChangeInput,
    meta: RequestMeta,
  ): Promise<MerchantChangeDto> {
    this.requireOwner(ctx);
    await this.requireApproved(ctx);
    await this.reauth(auth, input.password);
    await this.checkDocuments(ctx, input.documentIds);
    if (input.newOwnerUserId === auth.user.id)
      throw conflict('Ya eres el titular.', ErrorCode.VALIDATION_FAILED);
    const member = await this.prisma.merchantMember.findFirst({
      where: { merchantId: ctx.merchantId, userId: input.newOwnerUserId, status: 'ACTIVE' },
      include: { user: { select: { status: true, emailVerifiedAt: true } } },
    });
    // Debe ser alguien que ya trabaja en el comercio (miembro activo, con correo confirmado).
    if (!member) throw notFound('Esa persona no es miembro de tu comercio.');
    if (member.user.status !== 'ACTIVE' || !member.user.emailVerifiedAt) {
      throw conflict(
        'La persona elegida debe tener su cuenta activa y su correo confirmado.',
        ErrorCode.INVALID_STATE,
      );
    }
    const payload: OwnershipPayload = {
      newOwnerUserId: input.newOwnerUserId,
      fromOwnerUserId: auth.user.id,
    };
    return this.create(auth, ctx, 'OWNERSHIP', payload, input.reason, input.documentIds, meta);
  }

  async cancel(
    auth: AuthContext,
    ctx: MerchantContext,
    id: string,
    meta: RequestMeta,
  ): Promise<MerchantChangeDto[]> {
    this.requireOwner(ctx);
    const res = await this.prisma.merchantChangeRequest.updateMany({
      where: { id, merchantId: ctx.merchantId, status: 'PENDING' },
      data: { status: 'CANCELED', decidedAt: new Date() },
    });
    if (res.count !== 1) {
      const row = await this.prisma.merchantChangeRequest.findFirst({
        where: { id, merchantId: ctx.merchantId },
        select: { status: true },
      });
      if (!row) throw notFound('Solicitud no encontrada');
      if (row.status !== 'CANCELED')
        throw conflict(
          'La solicitud ya fue decidida y no se puede cancelar.',
          ErrorCode.INVALID_STATE,
        );
    } else {
      await this.audit.record({
        actorId: auth.user.id,
        merchantId: ctx.merchantId,
        action: 'merchant.change_canceled',
        resourceType: 'MerchantChangeRequest',
        resourceId: id,
        meta,
      });
    }
    return this.listMine(ctx);
  }

  /* ---------------- Backoffice ---------------- */

  async listAdmin(
    query: {
      page: number;
      pageSize: number;
      status?: MerchantChangeStatus | undefined;
      kind?: MerchantChangeKind | undefined;
    },
    revealRuc: boolean,
  ): Promise<Paginated<MerchantChangeDto>> {
    const where: Prisma.MerchantChangeRequestWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.kind ? { kind: query.kind } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.merchantChangeRequest.count({ where }),
      this.prisma.merchantChangeRequest.findMany({
        where,
        include,
        // Lo pendiente primero y lo más antiguo antes (cola de trabajo).
        orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(await this.toDtos(rows, { revealRuc }), query.page, query.pageSize, total);
  }

  async pendingCount(): Promise<number> {
    return this.prisma.merchantChangeRequest.count({ where: { status: 'PENDING' } });
  }

  private async assertRucFree(ruc: string, merchantId: string): Promise<void> {
    const taken = await this.prisma.merchantTaxProfile.count({
      where: {
        ruc,
        merchantId: { not: merchantId },
        status: { notIn: ['SUPERSEDED', 'REJECTED'] },
      },
    });
    if (taken > 0)
      throw conflict('Ese RUC ya está registrado en otro comercio.', ErrorCode.CONFLICT);
  }

  async decide(
    auth: AuthContext,
    id: string,
    decision: 'APPROVED' | 'REJECTED',
    note: string | undefined,
    meta: RequestMeta,
  ): Promise<MerchantChangeDto> {
    if (decision === 'REJECTED' && (!note || note.length < 5)) {
      throw conflict(
        'Indica el motivo del rechazo (mínimo 5 caracteres).',
        ErrorCode.VALIDATION_FAILED,
      );
    }
    const req = await this.prisma.merchantChangeRequest.findUnique({
      where: { id },
      include: { merchant: { select: { id: true, name: true, status: true } } },
    });
    if (!req) throw notFound('Solicitud no encontrada');

    try {
      await this.prisma.$transaction(
        async (tx) => {
          // Reclama la solicitud: solo una petición puede decidirla (clic doble, dos administradores).
          const claimed = await tx.merchantChangeRequest.updateMany({
            where: { id, status: 'PENDING' },
            data: {
              status: decision,
              decidedById: auth.user.id,
              decidedAt: new Date(),
              decisionNote: note ?? null,
            },
          });
          if (claimed.count !== 1) {
            throw conflict('La solicitud ya fue decidida o cancelada.', ErrorCode.INVALID_STATE);
          }
          const notify: Record<string, unknown> = {};
          if (decision === 'APPROVED') {
            if (req.merchant.status !== 'APPROVED' && req.merchant.status !== 'SUSPENDED') {
              throw conflict(
                'El comercio ya no está en un estado que admita este cambio.',
                ErrorCode.INVALID_STATE,
              );
            }
            if (req.kind === 'TAX_PROFILE')
              await this.applyTax(tx, req.merchantId, req.payload as unknown as TaxPayload);
            else
              Object.assign(
                notify,
                await this.applyOwnership(
                  tx,
                  req.merchantId,
                  req.payload as unknown as OwnershipPayload,
                ),
              );
            await recomputeVerification(tx, req.merchantId);
          }
          await this.audit.record(
            {
              actorId: auth.user.id,
              merchantId: req.merchantId,
              action:
                decision === 'APPROVED' ? 'merchant.change_approved' : 'merchant.change_rejected',
              resourceType: 'MerchantChangeRequest',
              resourceId: id,
              metadata: { kind: req.kind, ...(note ? { note } : {}) },
              meta,
            },
            tx,
          );
          await this.outbox.enqueue(
            {
              eventType: 'MerchantChangeDecided',
              aggregateType: 'MerchantChangeRequest',
              aggregateId: id,
              payload: {
                merchantId: req.merchantId,
                merchantName: req.merchant.name,
                kind: req.kind,
                approved: decision === 'APPROVED',
                note: note ?? null,
                requestedById: req.requestedById,
                ...notify,
              },
              correlationId: meta.requestId,
              dedupeKey: `merchant-change-decided:${id}`,
            },
            tx,
          );
        },
        { timeout: 20_000 },
      );
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw conflict('Ese RUC ya está registrado en otro comercio.', ErrorCode.CONFLICT);
      }
      throw e;
    }
    const row = await this.prisma.merchantChangeRequest.findUniqueOrThrow({
      where: { id },
      include,
    });
    return (await this.toDtos([row], { revealRuc: false }))[0]!;
  }

  /** Datos tributarios: RUC distinto => perfil nuevo y el anterior queda SUPERSEDED; mismo RUC => se corrigen sus datos. */
  private async applyTax(
    tx: Prisma.TransactionClient,
    merchantId: string,
    p: TaxPayload,
  ): Promise<void> {
    const current = await tx.merchantTaxProfile.findFirst({
      where: { merchantId, status: { not: 'SUPERSEDED' } },
      orderBy: { createdAt: 'desc' },
    });
    if (current && current.ruc === p.ruc) {
      // Los comprobantes ya emitidos guardan su propio snapshot del emisor: corregir el perfil no los altera.
      await tx.merchantTaxProfile.update({
        where: { id: current.id },
        data: {
          legalName: p.legalName,
          fiscalAddress: p.fiscalAddress,
          ubigeo: p.ubigeo,
          status: 'PENDING_VERIFICATION',
        },
      });
      return;
    }
    const taken = await tx.merchantTaxProfile.count({
      where: {
        ruc: p.ruc,
        merchantId: { not: merchantId },
        status: { notIn: ['SUPERSEDED', 'REJECTED'] },
      },
    });
    if (taken > 0)
      throw conflict('Ese RUC ya está registrado en otro comercio.', ErrorCode.CONFLICT);
    if (current) {
      await tx.merchantTaxProfile.update({
        where: { id: current.id },
        data: { status: 'SUPERSEDED' },
      });
    }
    // El mismo RUC puede haber sido de este comercio antes (reemplazado): se reactiva como perfil «por verificar».
    const previous = await tx.merchantTaxProfile.findUnique({
      where: { merchantId_ruc: { merchantId, ruc: p.ruc } },
    });
    if (previous) {
      await tx.merchantTaxProfile.update({
        where: { id: previous.id },
        data: {
          legalName: p.legalName,
          fiscalAddress: p.fiscalAddress,
          ubigeo: p.ubigeo,
          status: 'PENDING_VERIFICATION',
          createdAt: new Date(),
        },
      });
      return;
    }
    await tx.merchantTaxProfile.create({ data: { merchantId, ...p } });
  }

  /** Titular: intercambia roles, revoca la cuenta de cobro y reinicia la verificación de identidad. */
  private async applyOwnership(
    tx: Prisma.TransactionClient,
    merchantId: string,
    p: OwnershipPayload,
  ): Promise<{ newOwnerUserId: string; previousOwnerUserId: string }> {
    const owner = await tx.merchantMember.findFirst({
      where: { merchantId, role: 'OWNER', status: 'ACTIVE' },
    });
    if (!owner || owner.userId !== p.fromOwnerUserId) {
      throw conflict(
        'El titular actual cambió desde que se pidió el cambio. Que el nuevo titular pida uno nuevo.',
        ErrorCode.INVALID_STATE,
      );
    }
    const target = await tx.merchantMember.findFirst({
      where: { merchantId, userId: p.newOwnerUserId, status: 'ACTIVE' },
      include: { user: { select: { status: true, emailVerifiedAt: true } } },
    });
    if (
      !target ||
      target.role === 'OWNER' ||
      target.user.status !== 'ACTIVE' ||
      !target.user.emailVerifiedAt
    ) {
      throw conflict('La persona elegida ya no puede ser titular.', ErrorCode.INVALID_STATE);
    }
    // Primero se baja al titular (índice único: un solo propietario activo por comercio).
    await tx.merchantMember.update({ where: { id: owner.id }, data: { role: 'MANAGER' } });
    await tx.merchantMember.update({ where: { id: target.id }, data: { role: 'OWNER' } });

    // La cuenta de cobro conectada era del titular anterior: el nuevo debe conectar la suya.
    await tx.providerConnection.updateMany({
      where: { merchantId, status: 'CONNECTED' },
      data: { status: 'REVOKED' },
    });
    // La identidad verificada era de OTRA persona: se reinicia y el nuevo titular debe informar y verificar la suya.
    const m = await tx.merchant.findUniqueOrThrow({ where: { id: merchantId } });
    await tx.merchant.update({
      where: { id: merchantId },
      data: {
        identityDocType: null,
        identityDocNumber: null,
        identityDocStatus: 'NOT_PROVIDED',
        identityReviewNote: null,
        identityVerifiedAt: null,
        ...(m.verificationLevel === 'IDENTITY_VERIFIED'
          ? { verificationLevel: 'UNVERIFIED' as const }
          : {}),
      },
    });
    return { newOwnerUserId: p.newOwnerUserId, previousOwnerUserId: owner.userId };
  }
}
