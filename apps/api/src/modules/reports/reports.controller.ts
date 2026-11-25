import { Body, Controller, Get, HttpCode, Post, Query, Res } from '@nestjs/common';
import { ApiBody, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  MerchantPermission,
  type BulkImportResultDto,
  type BulkProductsResultDto,
} from '@marketplace/contracts';
import { bulkImportSchema, reportRangeSchema, z } from '@marketplace/validators';
import { CurrentAuth, CurrentMerchant, MerchantScoped, Meta } from '../access/access.decorators.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe, toOpenApiSchema } from '../../shared/http/zod.pipe.js';
import { BulkListingsService } from './bulk-listings.service.js';
import { BulkProductsService } from './bulk-products.service.js';
import { ReportsService, type CsvFile } from './reports.service.js';

const P = MerchantPermission;

function sendCsv(res: Response, file: CsvFile): void {
  res
    .type('text/csv; charset=utf-8')
    .setHeader('Content-Disposition', `attachment; filename="${file.filename}"`)
    .setHeader('Cache-Control', 'no-store')
    .setHeader('X-Content-Type-Options', 'nosniff')
    .send(file.csv);
}

/** Reportes CSV y carga masiva del comercio activo. El comercio sale SIEMPRE de la membresía de la sesión. */
@ApiTags('seller-reports')
@Controller('seller')
export class SellerReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly bulk: BulkListingsService,
    private readonly bulkProducts: BulkProductsService,
  ) {}

  @MerchantScoped(P.ORDERS_READ)
  @RateLimit({ name: 'report-export', limit: 30, windowSec: 600 })
  @Get('reports/sales.csv')
  async sales(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Query(new ZodPipe(reportRangeSchema)) q: z.infer<typeof reportRangeSchema>,
    @Meta() meta: RequestMeta,
    @Res() res: Response,
  ): Promise<void> {
    sendCsv(res, await this.reports.sales(auth, ctx, q, meta));
  }

  @MerchantScoped(P.COMMISSIONS_READ)
  @RateLimit({ name: 'report-export', limit: 30, windowSec: 600 })
  @Get('reports/commissions.csv')
  async commissions(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Query(new ZodPipe(reportRangeSchema)) q: z.infer<typeof reportRangeSchema>,
    @Meta() meta: RequestMeta,
    @Res() res: Response,
  ): Promise<void> {
    sendCsv(res, await this.reports.commissions(auth, ctx, q, meta));
  }

  @MerchantScoped(P.RETURNS_MANAGE)
  @RateLimit({ name: 'report-export', limit: 30, windowSec: 600 })
  @Get('reports/returns.csv')
  async returns(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Query(new ZodPipe(reportRangeSchema)) q: z.infer<typeof reportRangeSchema>,
    @Meta() meta: RequestMeta,
    @Res() res: Response,
  ): Promise<void> {
    sendCsv(res, await this.reports.returns(auth, ctx, q, meta));
  }

  @MerchantScoped(P.CATALOG_READ)
  @RateLimit({ name: 'report-export', limit: 30, windowSec: 600 })
  @Get('reports/listings.csv')
  async exportListings(
    @CurrentMerchant() ctx: MerchantContext,
    @Query('warehouseId') warehouseId: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    sendCsv(res, await this.bulk.export(ctx, warehouseId));
  }

  /** Precio y stock por SKU. `dryRun: true` solo valida y muestra qué cambiaría. */
  @MerchantScoped(P.CATALOG_WRITE)
  @RateLimit({ name: 'bulk-import', limit: 20, windowSec: 3600 })
  @ApiBody({ schema: toOpenApiSchema(bulkImportSchema) })
  @Post('listings/bulk-import')
  @HttpCode(200)
  import(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(bulkImportSchema)) body: z.infer<typeof bulkImportSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<BulkImportResultDto> {
    return this.bulk.import(auth, ctx, body, meta);
  }

  /** Lista de categorías válidas para la plantilla de productos nuevos. */
  @MerchantScoped(P.CATALOG_READ)
  @RateLimit({ name: 'report-export', limit: 30, windowSec: 600 })
  @Get('reports/categories.csv')
  async categories(@Res() res: Response): Promise<void> {
    sendCsv(res, await this.bulkProducts.categoriesCsv());
  }

  /** Productos nuevos desde CSV. `dryRun: true` solo valida y muestra qué se crearía. */
  @MerchantScoped(P.CATALOG_WRITE)
  @RateLimit({ name: 'bulk-import', limit: 20, windowSec: 3600 })
  @ApiBody({ schema: toOpenApiSchema(bulkImportSchema) })
  @Post('bulk/products')
  @HttpCode(200)
  importProducts(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(bulkImportSchema)) body: z.infer<typeof bulkImportSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<BulkProductsResultDto> {
    return this.bulkProducts.import(auth, ctx, body, meta);
  }
}
