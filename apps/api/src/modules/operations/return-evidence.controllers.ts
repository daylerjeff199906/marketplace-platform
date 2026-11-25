import {
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import multer from 'multer';
import {
  MerchantPermission,
  PlatformPermission,
  RETURN_EVIDENCE_LIMITS,
  type ReturnEvidenceDto,
} from '@marketplace/contracts';
import {
  CurrentAuth,
  CurrentMerchant,
  MerchantScoped,
  Meta,
  PlatformPermissions,
} from '../access/access.decorators.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ReturnEvidenceService, type EvidenceActor } from './return-evidence.service.js';

const uuid = new ParseUUIDPipe();
const upload = FileInterceptor('file', {
  storage: multer.memoryStorage(),
  limits: { fileSize: RETURN_EVIDENCE_LIMITS.maxBytes, files: 1, fields: 0 },
});

const asFile = (f: Express.Multer.File | undefined) =>
  f ? { buffer: f.buffer, size: f.size, originalname: f.originalname } : undefined;

async function send(
  res: Response,
  file: Awaited<ReturnType<ReturnEvidenceService['file']>>,
): Promise<void> {
  const inline = file.mime.startsWith('image/');
  res.setHeader('Content-Type', file.mime);
  res.setHeader(
    'Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename="${file.filename.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cache-Control', 'private, no-store');
  if (file.contentLength !== undefined) res.setHeader('Content-Length', String(file.contentLength));
  file.body.pipe(res);
}

/** Evidencia de devoluciones del COMPRADOR (siempre acotada a sus propias devoluciones). */
@ApiTags('buyer-returns')
@Controller('returns/:id/evidence')
export class BuyerReturnEvidenceController {
  constructor(private readonly evidence: ReturnEvidenceService) {}

  private actor(auth: AuthContext): Extract<EvidenceActor, { kind: 'BUYER' }> {
    return { kind: 'BUYER', userId: auth.user.id };
  }

  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
  ): Promise<ReturnEvidenceDto[]> {
    return this.evidence.list(this.actor(auth), id);
  }

  @RateLimit({ name: 'return-evidence', limit: 60, windowSec: 3600 })
  @ApiConsumes('multipart/form-data')
  @Post()
  @UseInterceptors(upload)
  add(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Meta() meta: RequestMeta,
  ): Promise<ReturnEvidenceDto[]> {
    return this.evidence.add(this.actor(auth), id, asFile(file), meta);
  }

  @Delete(':evidenceId')
  remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Param('evidenceId', uuid) evidenceId: string,
    @Meta() meta: RequestMeta,
  ): Promise<ReturnEvidenceDto[]> {
    return this.evidence.remove(this.actor(auth), id, evidenceId, meta);
  }

  @RateLimit({ name: 'return-evidence-download', limit: 240, windowSec: 600 })
  @Get(':evidenceId/file')
  async file(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Param('evidenceId', uuid) evidenceId: string,
    @Res() res: Response,
  ): Promise<void> {
    await send(res, await this.evidence.file(this.actor(auth), id, evidenceId));
  }
}

/** Evidencia de devoluciones del comercio ACTIVO. */
@ApiTags('seller-returns')
@Controller('seller/returns/:id/evidence')
export class SellerReturnEvidenceController {
  constructor(private readonly evidence: ReturnEvidenceService) {}

  private actor(auth: AuthContext, ctx: MerchantContext): EvidenceActor {
    return { kind: 'SELLER', userId: auth.user.id, merchantId: ctx.merchantId };
  }

  @MerchantScoped(MerchantPermission.RETURNS_MANAGE)
  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
  ): Promise<ReturnEvidenceDto[]> {
    return this.evidence.list(this.actor(auth, ctx), id);
  }

  @MerchantScoped(MerchantPermission.RETURNS_MANAGE)
  @RateLimit({ name: 'return-evidence', limit: 60, windowSec: 3600 })
  @ApiConsumes('multipart/form-data')
  @Post()
  @UseInterceptors(upload)
  add(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Meta() meta: RequestMeta,
  ): Promise<ReturnEvidenceDto[]> {
    return this.evidence.add(this.actor(auth, ctx), id, asFile(file), meta);
  }

  @MerchantScoped(MerchantPermission.RETURNS_MANAGE)
  @RateLimit({ name: 'return-evidence-download', limit: 240, windowSec: 600 })
  @Get(':evidenceId/file')
  async file(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Param('evidenceId', uuid) evidenceId: string,
    @Res() res: Response,
  ): Promise<void> {
    await send(res, await this.evidence.file(this.actor(auth, ctx), id, evidenceId));
  }
}

/** Evidencia de devoluciones en el backoffice (lectura con permiso de devoluciones). */
@ApiTags('admin-operations')
@Controller('admin/returns/:id/evidence')
export class AdminReturnEvidenceController {
  constructor(private readonly evidence: ReturnEvidenceService) {}

  @PlatformPermissions(PlatformPermission.RETURNS_READ)
  @RateLimit({ name: 'return-evidence-download', limit: 240, windowSec: 600 })
  @Get(':evidenceId/file')
  async file(
    @Param('id', uuid) id: string,
    @Param('evidenceId', uuid) evidenceId: string,
    @Res() res: Response,
  ): Promise<void> {
    await send(res, await this.evidence.file(null, id, evidenceId));
  }
}
