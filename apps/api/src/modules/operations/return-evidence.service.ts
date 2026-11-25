import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  RETURN_EVIDENCE_LIMITS,
  type ReturnEvidenceDto,
  type ReturnStatus,
} from '@marketplace/contracts';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { AppError, conflict, notFound } from '../../shared/http/app-error.js';
import type { RequestMeta } from '../../shared/http/request-context.js';
import { ObjectStorage, type StoredObject } from '../../shared/storage/storage.module.js';
import { safeFilename, sniffDocument } from '../../shared/storage/sniff.js';

export type EvidenceActor =
  { kind: 'BUYER'; userId: string } | { kind: 'SELLER'; userId: string; merchantId: string };

/** Quién puede adjuntar y en qué estado de la devolución. */
const CAN_ATTACH: Record<EvidenceActor['kind'], readonly ReturnStatus[]> = {
  // El comprador documenta el daño al pedirla y mientras el vendedor aún no la rechaza ni la recibe.
  BUYER: ['REQUESTED', 'APPROVED'],
  // El vendedor documenta el estado en que recibe lo devuelto.
  SELLER: ['APPROVED', 'RECEIVED'],
};

/**
 * Evidencia de devoluciones (V11/A19): fotos o PDF del comprador y del vendedor. Los archivos son SENSIBLES: viven en
 * el almacenamiento de objetos sin URL pública y solo los entrega la API al comprador de esa devolución, al comercio
 * dueño del pedido o al backoffice con permiso. Nada se borra: «retirar» solo oculta y deja rastro de auditoría.
 */
@Injectable()
export class ReturnEvidenceService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly storage: ObjectStorage,
    private readonly audit: AuditService,
  ) {}

  private scope(actor: EvidenceActor, returnId: string): Prisma.ReturnWhereInput {
    return actor.kind === 'BUYER'
      ? { id: returnId, sellerOrder: { checkout: { buyerId: actor.userId } } }
      : { id: returnId, sellerOrder: { merchantId: actor.merchantId } };
  }

  private toDto(e: {
    id: string;
    side: 'BUYER' | 'SELLER';
    filename: string;
    mime: string;
    sizeBytes: number;
    createdAt: Date;
  }): ReturnEvidenceDto {
    return {
      id: e.id,
      side: e.side,
      filename: e.filename,
      mime: e.mime,
      sizeBytes: e.sizeBytes,
      createdAt: e.createdAt.toISOString(),
    };
  }

  async list(actor: EvidenceActor, returnId: string): Promise<ReturnEvidenceDto[]> {
    const ret = await this.prisma.return.findFirst({
      where: this.scope(actor, returnId),
      select: { id: true },
    });
    if (!ret) throw notFound('Devolución no encontrada');
    const rows = await this.prisma.returnEvidence.findMany({
      where: { returnId, removedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => this.toDto(r));
  }

  async add(
    actor: EvidenceActor,
    returnId: string,
    file: { buffer: Buffer; size: number; originalname: string } | undefined,
    meta: RequestMeta,
  ): Promise<ReturnEvidenceDto[]> {
    if (!file || file.size === 0)
      throw new AppError(ErrorCode.UPLOAD_INVALID, 'Adjunta un archivo en el campo "file".', 400);
    if (file.size > RETURN_EVIDENCE_LIMITS.maxBytes)
      throw new AppError(ErrorCode.UPLOAD_INVALID, 'El archivo supera los 5 MB permitidos.', 400);
    const type = sniffDocument(file.buffer);
    if (!type)
      throw new AppError(
        ErrorCode.UPLOAD_INVALID,
        'Formato no admitido. Usa una foto JPEG o PNG, o un PDF.',
        400,
      );
    const ret = await this.prisma.return.findFirst({
      where: this.scope(actor, returnId),
      select: { id: true, status: true, sellerOrder: { select: { merchantId: true } } },
    });
    if (!ret) throw notFound('Devolución no encontrada'); // ajena = inexistente
    if (!CAN_ATTACH[actor.kind].includes(ret.status)) {
      throw conflict(
        'En el estado actual de la devolución ya no se pueden adjuntar archivos.',
        ErrorCode.RETURN_NOT_ALLOWED,
        { status: ret.status },
      );
    }
    const side = actor.kind;
    const active = await this.prisma.returnEvidence.count({
      where: { returnId, side, removedAt: null },
    });
    if (active >= RETURN_EVIDENCE_LIMITS.maxPerSide) {
      throw conflict(
        `Máximo ${RETURN_EVIDENCE_LIMITS.maxPerSide} archivos por parte en cada devolución.`,
        ErrorCode.VALIDATION_FAILED,
      );
    }
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const objectKey = `returns/${returnId}/${randomUUID()}.${type.ext}`;
    await this.storage.put(objectKey, file.buffer, type.mime);
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.returnEvidence.create({
        data: {
          returnId,
          side,
          uploadedById: actor.userId,
          filename: safeFilename(file.originalname),
          mime: type.mime,
          sizeBytes: file.size,
          sha256,
          objectKey,
        },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          merchantId: ret.sellerOrder.merchantId,
          action: 'return.evidence_add',
          resourceType: 'ReturnEvidence',
          resourceId: row.id,
          metadata: { returnId, side, mime: type.mime, sizeBytes: file.size },
          meta,
        },
        tx,
      );
    });
    return this.list(actor, returnId);
  }

  /** Solo el comprador y solo mientras la solicitud sigue sin responder (después es parte del expediente). */
  async remove(
    actor: Extract<EvidenceActor, { kind: 'BUYER' }>,
    returnId: string,
    evidenceId: string,
    meta: RequestMeta,
  ): Promise<ReturnEvidenceDto[]> {
    const ret = await this.prisma.return.findFirst({
      where: this.scope(actor, returnId),
      select: { status: true, sellerOrder: { select: { merchantId: true } } },
    });
    if (!ret) throw notFound('Devolución no encontrada');
    if (ret.status !== 'REQUESTED') {
      throw conflict(
        'Ya no puedes retirar archivos: el vendedor respondió tu solicitud.',
        ErrorCode.RETURN_NOT_ALLOWED,
      );
    }
    const res = await this.prisma.returnEvidence.updateMany({
      where: {
        id: evidenceId,
        returnId,
        side: 'BUYER',
        uploadedById: actor.userId,
        removedAt: null,
      },
      data: { removedAt: new Date() },
    });
    if (res.count !== 1) throw notFound('Archivo no encontrado');
    await this.audit.record({
      actorId: actor.userId,
      merchantId: ret.sellerOrder.merchantId,
      action: 'return.evidence_remove',
      resourceType: 'ReturnEvidence',
      resourceId: evidenceId,
      metadata: { returnId },
      meta,
    });
    return this.list(actor, returnId);
  }

  /** Entrega del archivo. `actor` null = backoffice (ya autorizado por permiso). */
  async file(
    actor: EvidenceActor | null,
    returnId: string,
    evidenceId: string,
  ): Promise<StoredObject & { filename: string; mime: string }> {
    const ev = await this.prisma.returnEvidence.findFirst({
      where: {
        id: evidenceId,
        returnId,
        removedAt: null,
        return: actor ? this.scope(actor, returnId) : { id: returnId },
      },
    });
    if (!ev) throw notFound('Archivo no encontrado');
    return { ...(await this.storage.get(ev.objectKey)), filename: ev.filename, mime: ev.mime };
  }
}
