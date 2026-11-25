import { Controller, Get, Headers, Param, ParseUUIDPipe, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type {
  BrandDto,
  CategoryNodeDto,
  PublicProductDetailDto,
  PublicProductListDto,
} from '@marketplace/contracts';
import { publicProductsQuerySchema, z } from '@marketplace/validators';
import { Public } from '../access/access.decorators.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe } from '../../shared/http/zod.pipe.js';
import { ProductsService } from './products.service.js';
import { PublicCatalogService } from './public-catalog.service.js';
import { TaxonomyService } from './taxonomy.service.js';

const countsQuery = z.object({ counts: z.enum(['true', 'false']).default('true') });

/** Tamaño pedido: `thumb` (320 px) o `medium` (800 px). Cualquier otro valor = imagen principal. */
const sizeOf = (v: string | undefined): 'thumb' | 'medium' | undefined =>
  v === 'thumb' || v === 'medium' ? v : undefined;

/** Lecturas públicas del catálogo (tienda). Solo contenido aprobado y ofertas comprables. */
@ApiTags('public-catalog')
@Public()
@Controller('public')
export class PublicCatalogController {
  constructor(
    private readonly catalog: PublicCatalogService,
    private readonly taxonomy: TaxonomyService,
    private readonly products: ProductsService,
  ) {}

  @Get('categories')
  categories(
    @Query(new ZodPipe(countsQuery)) query: z.infer<typeof countsQuery>,
  ): Promise<CategoryNodeDto[]> {
    return this.taxonomy.tree({ includeInactive: false, visibleCounts: query.counts === 'true' });
  }

  @Get('brands')
  brands(): Promise<BrandDto[]> {
    return this.taxonomy.listBrands({ includeInactive: false });
  }

  @RateLimit({ name: 'public-catalog', limit: 240, windowSec: 60 })
  @Get('products')
  list(
    @Query(new ZodPipe(publicProductsQuerySchema)) query: z.infer<typeof publicProductsQuerySchema>,
  ): Promise<PublicProductListDto> {
    return this.catalog.products(query);
  }

  @RateLimit({ name: 'public-catalog', limit: 240, windowSec: 60 })
  @Get('products/:slug')
  detail(@Param('slug') slug: string): Promise<PublicProductDetailDto> {
    return this.catalog.product(slug);
  }

  @Get('media/:mediaId')
  async media(
    @Param('mediaId', new ParseUUIDPipe()) mediaId: string,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Query('size') size: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const media = await this.catalog.media(mediaId);
    await this.products.streamMedia(res, media, 'public', ifNoneMatch, sizeOf(size));
  }
}
