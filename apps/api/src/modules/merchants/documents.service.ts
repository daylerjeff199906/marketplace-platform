import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@marketplace/database';
import {
  DOCUMENT_LIMITS,
  ErrorCode,
  REQUIRED_DOCUMENT_KINDS,
  SELLER_DOCUMENT_KINDS,
  type DocumentChecklistItemDto,
  type SellerDocumentDto,
  type SellerDocumentKind,
  type SellerDocumentsDto,
} from '@marketplace/contracts';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { AppError, conflict, notFound } from '../../shared/http/app-error.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { ObjectStorage, type StoredObject } from '../../shared/storage/storage.module.js';
import { sniffDocument } from '../../shared/storage/sniff.js';

const safeName = (name: string) => name.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || 'documento';

/**
 * Evidencia del comercio (ficha RUC, DNI del representante…). Los archivos son SENSIBLES: viven en el almacenamiento
 * de objetos sin URL pública y solo se entregan por la API autorizando al comercio dueño o al backoffice con permiso.
 */
@Injectable()
export class DocumentsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly storage: ObjectStorage,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  private toDto(d: {
    id: string;
    kind: string;
    filename: string;
    mime: string;
    sizeBytes: number;
    status: string;
    reviewNote: string | null;
    createdAt: Date;
    reviewedAt: Date | null;
  }): SellerDocumentDto {
    return {
      id: d.id,
      kind: d.kind as SellerDocumentKind,
      filename: d.filename,
      mime: d.mime,
      sizeBytes: d.sizeBytes,
      status: d.status as SellerDocumentDto['status'],
      reviewNote: d.reviewNote,
      createdAt: d.createdAt.toISOString(),
      reviewedAt: d.reviewedAt?.toISOString() ?? null,
    };
  }

  async list(merchantId: string): Promise<SellerDocumentsDto> {
    const rows = await this.prisma.sellerDocument.findMany({
      where: { merchantId, status: { not: 'REMOVED' } },
      orderBy: { createdAt: 'desc' },
    });
    const checklist = (Object.keys(SELLER_DOCUMENT_KINDS) as SellerDocumentKind[]).map(
      (kind): DocumentChecklistItemDto => {
        const mine = rows.filter((r) => r.kind === kind);
        const status = mine.some((r) => r.status === 'ACCEPTED')
          ? 'ACCEPTED'
          : mine.some((r) => r.status === 'PENDING')
            ? 'PENDING'
            : mine.some((r) => r.status === 'REJECTED')
              ? 'REJECTED'
              : 'MISSING';
        return { kind, required: REQUIRED_DOCUMENT_KINDS.includes(kind), status };
      },
    );
    return { documents: rows.map((r) => this.toDto(r)), checklist };
  }

  async upload(
    auth: AuthContext,
    ctx: MerchantContext,
    kind: SellerDocumentKind,
    file: { buffer: Buffer; size: number; originalname: string } | undefined,
    meta: RequestMeta,
  ): Promise<SellerDocumentsDto> {
    if (!file || file.size === 0)
      throw new AppError(ErrorCode.UPLOAD_INVALID, 'Adjunta un archivo en el campo "file".', 400);
    if (file.size > DOCUMENT_LIMITS.maxBytes)
      throw new AppError(ErrorCode.UPLOAD_INVALID, 'El archivo supera los 5 MB permitidos.', 400);
    const type = sniffDocument(file.buffer);
    if (!type)
      throw new AppError(
        ErrorCode.UPLOAD_INVALID,
        'Formato no admitido. Usa PDF, JPEG o PNG.',
        400,
      );
    const merchant = await this.prisma.merchant.findUniqueOrThrow({
      where: { id: ctx.merchantId },
      select: { status: true },
    });
    if (merchant.status === 'REJECTED')
      throw conflict(
        'Tu solicitud fue rechazada: no puedes subir documentos.',
        ErrorCode.INVALID_STATE,
      );
    const active = await this.prisma.sellerDocument.count({
      where: { merchantId: ctx.merchantId, status: { not: 'REMOVED' } },
    });
    if (active >= DOCUMENT_LIMITS.maxActive)
      throw conflict(
        'Alcanzaste el máximo de documentos. Retira alguno para subir otro.',
        ErrorCode.VALIDATION_FAILED,
      );

    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const objectKey = `documents/${ctx.merchantId}/${randomUUID()}.${type.ext}`;
    await this.storage.put(objectKey, file.buffer, type.mime);
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.sellerDocument.create({
        data: {
          merchantId: ctx.merchantId,
          kind,
          filename: safeName(file.originalname),
          mime: type.mime,
          sizeBytes: file.size,
          sha256,
          objectKey,
          uploadedById: auth.user.id,
        },
      });
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: ctx.merchantId,
          action: 'document.upload',
          resourceType: 'SellerDocument',
          resourceId: row.id,
          metadata: { kind, mime: type.mime, sizeBytes: file.size },
          meta,
        },
        tx,
      );
    });
    return this.list(ctx.merchantId);
  }

  /** El vendedor solo retira lo que aún no fue aceptado; lo aceptado es evidencia y se conserva. */
  async remove(
    auth: AuthContext,
    ctx: MerchantContext,
    id: string,
    meta: RequestMeta,
  ): Promise<SellerDocumentsDto> {
    const res = await this.prisma.sellerDocument.updateMany({
      where: { id, merchantId: ctx.merchantId, status: { in: ['PENDING', 'REJECTED'] } },
      data: { status: 'REMOVED' },
    });
    if (res.count !== 1) {
      const exists = await this.prisma.sellerDocument.findFirst({
        where: { id, merchantId: ctx.merchantId },
        select: { status: true },
      });
      if (!exists || exists.status === 'REMOVED') throw notFound('Documento no encontrado');
      throw conflict('Un documento aceptado no se puede retirar.', ErrorCode.INVALID_STATE);
    }
    await this.audit.record({
      actorId: auth.user.id,
      merchantId: ctx.merchantId,
      action: 'document.remove',
      resourceType: 'SellerDocument',
      resourceId: id,
      meta,
    });
    return this.list(ctx.merchantId);
  }

  /** Entrega del archivo: `merchantId` limita al comercio dueño; sin él, solo el backoffice (ya autorizado por permiso). */
  async file(
    id: string,
    merchantId: string | null,
  ): Promise<StoredObject & { filename: string; mime: string }> {
    const doc = await this.prisma.sellerDocument.findFirst({
      where: { id, status: { not: 'REMOVED' }, ...(merchantId ? { merchantId } : {}) },
    });
    if (!doc) throw notFound('Documento no encontrado'); // ajeno = inexistente
    return { ...(await this.storage.get(doc.objectKey)), filename: doc.filename, mime: doc.mime };
  }

  async review(
    auth: AuthContext,
    id: string,
    decision: 'ACCEPTED' | 'REJECTED',
    note: string | null,
    meta: RequestMeta,
  ): Promise<SellerDocumentsDto> {
    const doc = await this.prisma.sellerDocument.findUnique({
      where: { id },
      select: { merchantId: true, kind: true },
    });
    if (!doc) throw notFound('Documento no encontrado');
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.sellerDocument.updateMany({
        where: { id, status: 'PENDING' },
        data: {
          status: decision,
          reviewNote: note,
          reviewedById: auth.user.id,
          reviewedAt: new Date(),
        },
      });
      if (res.count !== 1)
        throw conflict('Este documento ya fue revisado o fue retirado.', ErrorCode.INVALID_STATE);
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: doc.merchantId,
          action: `document.${decision.toLowerCase()}`,
          resourceType: 'SellerDocument',
          resourceId: id,
          metadata: { kind: doc.kind },
          meta,
        },
        tx,
      );
      await this.outbox.enqueue(
        {
          eventType: 'DocumentReviewed',
          aggregateType: 'SellerDocument',
          aggregateId: id,
          payload: {
            merchantId: doc.merchantId,
            kind: doc.kind,
            accepted: decision === 'ACCEPTED',
            note,
          },
          correlationId: meta.requestId,
          dedupeKey: `document-reviewed:${id}`,
        },
        tx,
      );
    });
    return this.list(doc.merchantId);
  }
}
