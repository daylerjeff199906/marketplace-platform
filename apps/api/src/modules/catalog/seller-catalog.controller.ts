import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import multer from 'multer';
import {
  CATALOG_LIMITS,
  MerchantPermission,
  type ListingDto,
  type Paginated,
  type ProductDto,
  type ProductSearchItemDto,
} from '@marketplace/contracts';
import {
  createListingSchema,
  createProductSchema,
  createVariantSchema,
  mediaOrderSchema,
  mediaUpdateSchema,
  productSearchQuerySchema,
  sellerListingsQuerySchema,
  sellerProductsQuerySchema,
  updateListingSchema,
  updateProductSchema,
  updateVariantSchema,
  z,
} from '@marketplace/validators';
import { CurrentAuth, CurrentMerchant, MerchantScoped, Meta } from '../access/access.decorators.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe, toOpenApiSchema } from '../../shared/http/zod.pipe.js';
import { ListingsService } from './listings.service.js';
import { ProductsService } from './products.service.js';

const P = MerchantPermission;
const uuid = new ParseUUIDPipe();

@ApiTags('seller-catalog')
@Controller('seller')
export class SellerCatalogController {
  constructor(
    private readonly products: ProductsService,
    private readonly listings: ListingsService,
  ) {}

  /* ---------------- Fichas ---------------- */

  @MerchantScoped(P.CATALOG_READ)
  @Get('catalog/search')
  search(
    @Query(new ZodPipe(productSearchQuerySchema)) query: z.infer<typeof productSearchQuerySchema>,
  ): Promise<ProductSearchItemDto[]> {
    return this.products.searchApproved(query.q);
  }

  @MerchantScoped(P.CATALOG_READ)
  @Get('products')
  listProducts(
    @CurrentMerchant() ctx: MerchantContext,
    @Query(new ZodPipe(sellerProductsQuerySchema)) query: z.infer<typeof sellerProductsQuerySchema>,
  ): Promise<Paginated<ProductDto>> {
    return this.products.listOwn(ctx, query);
  }

  @MerchantScoped(P.CATALOG_WRITE)
  @RateLimit({ name: 'product-create', limit: 60, windowSec: 3600 })
  @ApiBody({ schema: toOpenApiSchema(createProductSchema) })
  @Post('products')
  createProduct(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(createProductSchema)) body: z.infer<typeof createProductSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Meta() meta: RequestMeta,
  ): Promise<ProductDto> {
    return this.products.create(auth, ctx, body, idempotencyKey, meta);
  }

  @MerchantScoped(P.CATALOG_READ)
  @Get('products/:id')
  getProduct(
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
  ): Promise<ProductDto> {
    return this.products.get(ctx, id);
  }

  @MerchantScoped(P.CATALOG_WRITE)
  @ApiBody({ schema: toOpenApiSchema(updateProductSchema) })
  @Patch('products/:id')
  updateProduct(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(updateProductSchema)) body: z.infer<typeof updateProductSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<ProductDto> {
    return this.products.update(auth, ctx, id, body, meta);
  }

  @MerchantScoped(P.CATALOG_WRITE)
  @Post('products/:id/submit')
  @HttpCode(200)
  submitProduct(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<ProductDto> {
    return this.products.submit(auth, ctx, id, meta);
  }

  /* ---------------- Variantes ---------------- */

  @MerchantScoped(P.CATALOG_WRITE)
  @Post('products/:id/duplicate')
  duplicate(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<ProductDto> {
    return this.products.duplicate(auth, ctx, id, meta);
  }

  @MerchantScoped(P.CATALOG_WRITE)
  @ApiBody({ schema: toOpenApiSchema(createVariantSchema) })
  @Post('products/:id/variants')
  addVariant(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(createVariantSchema)) body: z.infer<typeof createVariantSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<ProductDto> {
    return this.products.addVariant(auth, ctx, id, body, meta);
  }

  @MerchantScoped(P.CATALOG_WRITE)
  @ApiBody({ schema: toOpenApiSchema(updateVariantSchema) })
  @Patch('products/:id/variants/:variantId')
  updateVariant(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Param('variantId', uuid) variantId: string,
    @Body(new ZodPipe(updateVariantSchema)) body: z.infer<typeof updateVariantSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<ProductDto> {
    return this.products.updateVariant(auth, ctx, id, variantId, body, meta);
  }

  @MerchantScoped(P.CATALOG_WRITE)
  @Post('products/:id/archive')
  @HttpCode(200)
  archiveProduct(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<ProductDto> {
    return this.products.archive(auth, ctx, id, meta);
  }

  @MerchantScoped(P.CATALOG_WRITE)
  @Delete('products/:id')
  @HttpCode(204)
  deleteProduct(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<void> {
    return this.products.remove(auth, ctx, id, meta);
  }

  @MerchantScoped(P.CATALOG_WRITE)
  @Delete('products/:id/variants/:variantId')
  deleteVariant(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Param('variantId', uuid) variantId: string,
    @Meta() meta: RequestMeta,
  ): Promise<ProductDto> {
    return this.products.deleteVariant(auth, ctx, id, variantId, meta);
  }

  /* ---------------- Imágenes ---------------- */

  @MerchantScoped(P.CATALOG_WRITE)
  @RateLimit({ name: 'media-upload', limit: 120, windowSec: 3600 })
  @ApiConsumes('multipart/form-data')
  @Post('products/:id/media')
  @UseInterceptors(
    FileInterceptor('file', {
      // En memoria y con tope: el contenido se valida por firma antes de tocar el almacenamiento.
      storage: multer.memoryStorage(),
      limits: { fileSize: CATALOG_LIMITS.maxImageBytes, files: 1, fields: 0 },
    }),
  )
  uploadMedia(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Meta() meta: RequestMeta,
  ): Promise<ProductDto> {
    return this.products.uploadMedia(
      auth,
      ctx,
      id,
      file ? { buffer: file.buffer, size: file.size } : undefined,
      meta,
    );
  }

  @MerchantScoped(P.CATALOG_WRITE)
  @Put('products/:id/media/order')
  reorderMedia(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(mediaOrderSchema)) body: z.infer<typeof mediaOrderSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<ProductDto> {
    return this.products.reorderMedia(auth, ctx, id, body.ids, meta);
  }

  @MerchantScoped(P.CATALOG_WRITE)
  @Patch('products/:id/media/:mediaId')
  updateMedia(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Param('mediaId', uuid) mediaId: string,
    @Body(new ZodPipe(mediaUpdateSchema)) body: z.infer<typeof mediaUpdateSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<ProductDto> {
    return this.products.updateMedia(auth, ctx, id, mediaId, body, meta);
  }

  @MerchantScoped(P.CATALOG_WRITE)
  @Delete('products/:id/media/:mediaId')
  deleteMedia(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Param('mediaId', uuid) mediaId: string,
    @Meta() meta: RequestMeta,
  ): Promise<ProductDto> {
    return this.products.deleteMedia(auth, ctx, id, mediaId, meta);
  }

  @MerchantScoped(P.CATALOG_READ)
  @Get('media/:mediaId')
  async media(
    @CurrentMerchant() ctx: MerchantContext,
    @Param('mediaId', uuid) mediaId: string,
    @Query('size') size: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const media = await this.products.mediaForSeller(ctx, mediaId);
    await this.products.streamMedia(
      res,
      media,
      'private',
      undefined,
      size === 'thumb' || size === 'medium' ? size : undefined,
    );
  }

  /* ---------------- Ofertas ---------------- */

  @MerchantScoped(P.CATALOG_READ)
  @Get('listings')
  listListings(
    @CurrentMerchant() ctx: MerchantContext,
    @Query(new ZodPipe(sellerListingsQuerySchema)) query: z.infer<typeof sellerListingsQuerySchema>,
  ): Promise<Paginated<ListingDto>> {
    return this.listings.list(ctx, query);
  }

  @MerchantScoped(P.CATALOG_WRITE)
  @RateLimit({ name: 'listing-create', limit: 120, windowSec: 3600 })
  @ApiBody({ schema: toOpenApiSchema(createListingSchema) })
  @Post('listings')
  createListing(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(createListingSchema)) body: z.infer<typeof createListingSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Meta() meta: RequestMeta,
  ): Promise<ListingDto> {
    return this.listings.create(auth, ctx, body, idempotencyKey, meta);
  }

  @MerchantScoped(P.CATALOG_READ)
  @Get('listings/:id')
  getListing(
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
  ): Promise<ListingDto> {
    return this.listings.get(ctx, id);
  }

  @MerchantScoped(P.CATALOG_WRITE)
  @ApiBody({ schema: toOpenApiSchema(updateListingSchema) })
  @Patch('listings/:id')
  updateListing(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(updateListingSchema)) body: z.infer<typeof updateListingSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<ListingDto> {
    return this.listings.update(auth, ctx, id, body, meta);
  }

  @MerchantScoped(P.CATALOG_WRITE)
  @Post('listings/:id/submit')
  @HttpCode(200)
  submitListing(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<ListingDto> {
    return this.listings.submit(auth, ctx, id, meta);
  }

  @MerchantScoped(P.CATALOG_WRITE)
  @Post('listings/:id/pause')
  @HttpCode(200)
  pauseListing(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<ListingDto> {
    return this.listings.pause(auth, ctx, id, meta);
  }

  @MerchantScoped(P.CATALOG_WRITE)
  @Post('listings/:id/resume')
  @HttpCode(200)
  resumeListing(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<ListingDto> {
    return this.listings.resume(auth, ctx, id, meta);
  }
}
