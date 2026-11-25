import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  MerchantPermission,
  PlatformPermission,
  type AdminInvoiceDto,
  type FiscalProviderStatusDto,
  type InvoiceDto,
  type IssuerDto,
  type Paginated,
} from '@marketplace/contracts';
import {
  invoicesQuerySchema,
  issuerDecisionSchema,
  paginationSchema,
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
import { FiscalService } from './fiscal.service.js';

const uuid = new ParseUUIDPipe();
const M = MerchantPermission;
const P = PlatformPermission;

function send(
  res: Response,
  file: { filename: string; contentType: string; content: Buffer },
): void {
  res.setHeader('Content-Type', file.contentType);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${file.filename.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.end(file.content);
}

/** Comprobantes del COMPRADOR: solo los de sus pedidos. */
@ApiTags('buyer-invoices')
@Controller()
export class BuyerInvoicesController {
  constructor(private readonly fiscal: FiscalService) {}

  @Get('orders/:id/invoices')
  list(@CurrentAuth() auth: AuthContext, @Param('id', uuid) id: string): Promise<InvoiceDto[]> {
    return this.fiscal.listForBuyerOrder(auth.user.id, id);
  }

  @RateLimit({ name: 'invoice-download', limit: 120, windowSec: 600 })
  @Get('invoices/:id/assets/:kind')
  async download(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Param('kind') kind: string,
    @Res() res: Response,
  ): Promise<void> {
    send(res, await this.fiscal.asset({ buyerId: auth.user.id }, id, kind.toUpperCase()));
  }
}

/** Facturación del comercio ACTIVO (el comercio sale siempre de la membresía de la sesión). */
@ApiTags('seller-billing')
@Controller('seller/billing')
export class SellerBillingController {
  constructor(private readonly fiscal: FiscalService) {}

  @MerchantScoped(M.BILLING_READ)
  @Get('invoices')
  list(
    @CurrentMerchant() ctx: MerchantContext,
    @Query(new ZodPipe(invoicesQuerySchema)) query: z.infer<typeof invoicesQuerySchema>,
  ): Promise<Paginated<InvoiceDto>> {
    return this.fiscal.listForSeller(ctx, query);
  }

  @MerchantScoped(M.BILLING_READ)
  @Get('issuer')
  issuer(@CurrentMerchant() ctx: MerchantContext) {
    return this.fiscal.issuerForSeller(ctx);
  }

  @MerchantScoped(M.BILLING_READ)
  @Get('invoices/:id')
  detail(
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
  ): Promise<InvoiceDto> {
    return this.fiscal.getForSeller(ctx, id);
  }

  @MerchantScoped(M.BILLING_READ)
  @RateLimit({ name: 'invoice-download', limit: 120, windowSec: 600 })
  @Get('invoices/:id/assets/:kind')
  async download(
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Param('kind') kind: string,
    @Res() res: Response,
  ): Promise<void> {
    send(res, await this.fiscal.asset({ merchantId: ctx.merchantId }, id, kind.toUpperCase()));
  }
}

/** Backoffice fiscal: cola de comprobantes, emisores y proveedor. Sin acceso a certificados ni claves. */
@ApiTags('admin-billing')
@Controller('admin/billing')
export class AdminBillingController {
  constructor(private readonly fiscal: FiscalService) {}

  @PlatformPermissions(P.BILLING_READ)
  @Get('invoices')
  list(
    @Query(new ZodPipe(invoicesQuerySchema)) query: z.infer<typeof invoicesQuerySchema>,
  ): Promise<Paginated<AdminInvoiceDto>> {
    return this.fiscal.listAdmin(query);
  }

  @PlatformPermissions(P.BILLING_READ)
  @Get('providers')
  providers(): FiscalProviderStatusDto {
    return this.fiscal.providerStatus();
  }

  @PlatformPermissions(P.BILLING_READ)
  @Get('issuers')
  issuers(
    @Query(new ZodPipe(paginationSchema)) query: z.infer<typeof paginationSchema>,
  ): Promise<Paginated<IssuerDto>> {
    return this.fiscal.listIssuers(query);
  }

  @PlatformPermissions(P.BILLING_MANAGE)
  @Post('issuers/:id/verify')
  @HttpCode(200)
  verify(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<IssuerDto> {
    return this.fiscal.decideIssuer(auth, id, 'VERIFIED', undefined, meta);
  }

  @PlatformPermissions(P.BILLING_MANAGE)
  @Post('issuers/:id/reject')
  @HttpCode(200)
  reject(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(issuerDecisionSchema)) body: z.infer<typeof issuerDecisionSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<IssuerDto> {
    return this.fiscal.decideIssuer(auth, id, 'REJECTED', body.reason, meta);
  }

  @PlatformPermissions(P.BILLING_READ)
  @Get('invoices/:id')
  detail(@Param('id', uuid) id: string): Promise<AdminInvoiceDto> {
    return this.fiscal.detailAdmin(id);
  }

  @PlatformPermissions(P.BILLING_READ)
  @RateLimit({ name: 'invoice-download', limit: 120, windowSec: 600 })
  @Get('invoices/:id/assets/:kind')
  async download(
    @Param('id', uuid) id: string,
    @Param('kind') kind: string,
    @Res() res: Response,
  ): Promise<void> {
    send(res, await this.fiscal.asset({ admin: true }, id, kind.toUpperCase()));
  }

  @PlatformPermissions(P.BILLING_MANAGE)
  @RateLimit({ name: 'invoice-retry', limit: 60, windowSec: 600 })
  @Post('invoices/:id/retry')
  @HttpCode(200)
  retry(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<AdminInvoiceDto> {
    return this.fiscal.retry(auth, id, meta);
  }
}
