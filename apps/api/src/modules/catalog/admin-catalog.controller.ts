import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  PlatformPermission,
  type AdminListingRowDto,
  type AdminProductDetailDto,
  type AdminProductRowDto,
  type BrandDto,
  type CategoryDto,
  type CategoryNodeDto,
  type Paginated,
} from '@marketplace/contracts';
import {
  adminListingsQuerySchema,
  adminProductsQuerySchema,
  brandSchema,
  categorySchema,
  optionalReasonSchema,
  reasonSchema,
  updateBrandSchema,
  updateCategorySchema,
  adminEditProductSchema,
  z,
} from '@marketplace/validators';
import { CurrentAuth, Meta, PlatformPermissions } from '../access/access.decorators.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';
import { ZodPipe } from '../../shared/http/zod.pipe.js';
import { ModerationService } from './moderation.service.js';
import { ProductsService } from './products.service.js';
import { TaxonomyService } from './taxonomy.service.js';

const READ = PlatformPermission.CATALOG_READ;
const MODERATE = PlatformPermission.CATALOG_MODERATE;
const MANAGE = PlatformPermission.CATALOG_MANAGE;
const uuid = new ParseUUIDPipe();

@ApiTags('admin-catalog')
@Controller('admin/catalog')
export class AdminCatalogController {
  constructor(
    private readonly moderation: ModerationService,
    private readonly taxonomy: TaxonomyService,
    private readonly products: ProductsService,
  ) {}

  /* ---------------- Fichas ---------------- */

  @PlatformPermissions(READ)
  @Get('products')
  listProducts(
    @Query(new ZodPipe(adminProductsQuerySchema)) query: z.infer<typeof adminProductsQuerySchema>,
  ): Promise<Paginated<AdminProductRowDto>> {
    return this.moderation.listProducts(query);
  }

  @PlatformPermissions(READ)
  @Get('products/:id')
  product(@Param('id', uuid) id: string): Promise<AdminProductDetailDto> {
    return this.moderation.productDetail(id);
  }

  @PlatformPermissions(MODERATE)
  @Post('products/:id/approve')
  @HttpCode(200)
  approveProduct(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(optionalReasonSchema)) body: z.infer<typeof optionalReasonSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.moderation.moderateProduct(auth, id, 'approve', body.reason, meta);
  }

  @PlatformPermissions(MODERATE)
  @Post('products/:id/reject')
  @HttpCode(200)
  rejectProduct(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(reasonSchema)) body: z.infer<typeof reasonSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.moderation.moderateProduct(auth, id, 'reject', body.reason, meta);
  }

  @PlatformPermissions(MODERATE)
  @Post('products/:id/archive')
  @HttpCode(200)
  archiveProduct(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(reasonSchema)) body: z.infer<typeof reasonSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.moderation.moderateProduct(auth, id, 'archive', body.reason, meta);
  }

  @PlatformPermissions(MANAGE)
  @Patch('products/:id')
  editProduct(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(adminEditProductSchema)) body: z.infer<typeof adminEditProductSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.moderation.editProduct(auth, id, body, meta);
  }

  @PlatformPermissions(READ)
  @Get('media/:mediaId')
  async media(@Param('mediaId', uuid) mediaId: string, @Res() res: Response): Promise<void> {
    const media = await this.moderation.mediaForAdmin(mediaId);
    await this.products.streamMedia(res, media, 'private');
  }

  /* ---------------- Ofertas ---------------- */

  @PlatformPermissions(READ)
  @Get('listings')
  listListings(
    @Query(new ZodPipe(adminListingsQuerySchema)) query: z.infer<typeof adminListingsQuerySchema>,
  ): Promise<Paginated<AdminListingRowDto>> {
    return this.moderation.listListings(query);
  }

  @PlatformPermissions(MODERATE)
  @Post('listings/:id/approve')
  @HttpCode(200)
  approveListing(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(optionalReasonSchema)) body: z.infer<typeof optionalReasonSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.moderation.moderateListing(auth, id, 'approve', body.reason, meta);
  }

  @PlatformPermissions(MODERATE)
  @Post('listings/:id/reject')
  @HttpCode(200)
  rejectListing(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(reasonSchema)) body: z.infer<typeof reasonSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.moderation.moderateListing(auth, id, 'reject', body.reason, meta);
  }

  @PlatformPermissions(MODERATE)
  @Post('listings/:id/pause')
  @HttpCode(200)
  pauseListing(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(reasonSchema)) body: z.infer<typeof reasonSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.moderation.moderateListing(auth, id, 'pause', body.reason, meta);
  }

  @PlatformPermissions(MODERATE)
  @Post('listings/:id/resume')
  @HttpCode(200)
  resumeListing(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(optionalReasonSchema)) body: z.infer<typeof optionalReasonSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.moderation.moderateListing(auth, id, 'resume', body.reason, meta);
  }

  /* ---------------- Categorías y marcas ---------------- */

  @PlatformPermissions(READ)
  @Get('categories')
  categories(): Promise<CategoryNodeDto[]> {
    return this.taxonomy.tree({ includeInactive: true, visibleCounts: false });
  }

  @PlatformPermissions(MANAGE)
  @Post('categories')
  createCategory(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(categorySchema)) body: z.infer<typeof categorySchema>,
    @Meta() meta: RequestMeta,
  ): Promise<CategoryDto> {
    return this.taxonomy.createCategory(auth, body, meta);
  }

  @PlatformPermissions(MANAGE)
  @Patch('categories/:id')
  updateCategory(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(updateCategorySchema)) body: z.infer<typeof updateCategorySchema>,
    @Meta() meta: RequestMeta,
  ): Promise<CategoryDto> {
    return this.taxonomy.updateCategory(auth, id, body, meta);
  }

  @PlatformPermissions(MANAGE)
  @Delete('categories/:id')
  @HttpCode(204)
  async deleteCategory(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<void> {
    await this.taxonomy.deleteCategory(auth, id, meta);
  }

  @PlatformPermissions(READ)
  @Get('brands')
  brands(): Promise<BrandDto[]> {
    return this.taxonomy.listBrands({ includeInactive: true });
  }

  @PlatformPermissions(MANAGE)
  @Post('brands')
  createBrand(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(brandSchema)) body: z.infer<typeof brandSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<BrandDto> {
    return this.taxonomy.createBrand(auth, body, meta);
  }

  @PlatformPermissions(MANAGE)
  @Patch('brands/:id')
  updateBrand(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(updateBrandSchema)) body: z.infer<typeof updateBrandSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<BrandDto> {
    return this.taxonomy.updateBrand(auth, id, body, meta);
  }

  @PlatformPermissions(MANAGE)
  @Delete('brands/:id')
  @HttpCode(204)
  async deleteBrand(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<void> {
    await this.taxonomy.deleteBrand(auth, id, meta);
  }
}
