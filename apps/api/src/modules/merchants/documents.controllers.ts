import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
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
  DOCUMENT_LIMITS,
  MerchantPermission,
  PlatformPermission,
  type SellerDocumentsDto,
} from '@marketplace/contracts';
import {
  documentAcceptSchema,
  documentRejectSchema,
  uploadDocumentSchema,
  z,
} from '@marketplace/validators';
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
import { ZodPipe } from '../../shared/http/zod.pipe.js';
import { DocumentsService } from './documents.service.js';

const uuid = new ParseUUIDPipe();

async function send(
  res: Response,
  file: Awaited<ReturnType<DocumentsService['file']>>,
  name: string,
): Promise<void> {
  res.setHeader('Content-Type', file.mime);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${name.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  if (file.contentLength !== undefined) res.setHeader('Content-Length', String(file.contentLength));
  file.body.pipe(res);
}

/** Documentos del comercio activo. Subir y leer exigen `merchant:update` (propietario y gerente). */
@ApiTags('seller-documents')
@Controller('seller/documents')
export class SellerDocumentsController {
  constructor(private readonly docs: DocumentsService) {}

  @MerchantScoped(MerchantPermission.MERCHANT_UPDATE)
  @Get()
  list(@CurrentMerchant() ctx: MerchantContext): Promise<SellerDocumentsDto> {
    return this.docs.list(ctx.merchantId);
  }

  @MerchantScoped(MerchantPermission.MERCHANT_UPDATE)
  @RateLimit({ name: 'document-upload', limit: 40, windowSec: 3600 })
  @ApiConsumes('multipart/form-data')
  @Post()
  @UseInterceptors(
    FileInterceptor('file', {
      storage: multer.memoryStorage(),
      limits: { fileSize: DOCUMENT_LIMITS.maxBytes, files: 1, fields: 2 },
    }),
  )
  upload(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(uploadDocumentSchema)) body: z.infer<typeof uploadDocumentSchema>,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Meta() meta: RequestMeta,
  ): Promise<SellerDocumentsDto> {
    return this.docs.upload(
      auth,
      ctx,
      body.kind,
      file ? { buffer: file.buffer, size: file.size, originalname: file.originalname } : undefined,
      meta,
    );
  }

  @MerchantScoped(MerchantPermission.MERCHANT_UPDATE)
  @Delete(':id')
  remove(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<SellerDocumentsDto> {
    return this.docs.remove(auth, ctx, id, meta);
  }

  @MerchantScoped(MerchantPermission.MERCHANT_UPDATE)
  @RateLimit({ name: 'document-download', limit: 120, windowSec: 600 })
  @Get(':id/file')
  async file(
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Res() res: Response,
  ): Promise<void> {
    const f = await this.docs.file(id, ctx.merchantId);
    await send(res, f, f.filename);
  }
}

/** Revisión de documentos desde el backoffice (lectura sensible y decisión con permisos distintos). */
@ApiTags('admin-documents')
@Controller('admin')
export class AdminDocumentsController {
  constructor(private readonly docs: DocumentsService) {}

  @PlatformPermissions(PlatformPermission.MERCHANTS_READ_SENSITIVE)
  @Get('merchants/:id/documents')
  list(@Param('id', uuid) id: string): Promise<SellerDocumentsDto> {
    return this.docs.list(id);
  }

  @PlatformPermissions(PlatformPermission.MERCHANTS_READ_SENSITIVE)
  @RateLimit({ name: 'document-download', limit: 120, windowSec: 600 })
  @Get('documents/:id/file')
  async file(@Param('id', uuid) id: string, @Res() res: Response): Promise<void> {
    const f = await this.docs.file(id, null);
    await send(res, f, f.filename);
  }

  @PlatformPermissions(PlatformPermission.MERCHANTS_REVIEW)
  @Post('documents/:id/accept')
  @HttpCode(200)
  accept(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(documentAcceptSchema)) body: z.infer<typeof documentAcceptSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<SellerDocumentsDto> {
    return this.docs.review(auth, id, 'ACCEPTED', body.note, meta);
  }

  @PlatformPermissions(PlatformPermission.MERCHANTS_REVIEW)
  @Post('documents/:id/reject')
  @HttpCode(200)
  reject(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(documentRejectSchema)) body: z.infer<typeof documentRejectSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<SellerDocumentsDto> {
    return this.docs.review(auth, id, 'REJECTED', body.note, meta);
  }
}
