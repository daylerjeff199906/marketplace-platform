import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBody, ApiTags } from '@nestjs/swagger';
import {
  MerchantPermission,
  type CustomerDetailDto,
  type CustomerDto,
  type CustomerListDto,
  type PublicInquiryResultDto,
} from '@marketplace/contracts';
import {
  customerSchema,
  customersQuerySchema,
  publicInquirySchema,
  updateCustomerSchema,
  z,
} from '@marketplace/validators';
import {
  CurrentAuth,
  CurrentMerchant,
  MerchantScoped,
  Meta,
  Public,
} from '../access/access.decorators.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe, toOpenApiSchema } from '../../shared/http/zod.pipe.js';
import { CustomersService } from './customers.service.js';
import { PublicInquiriesService } from './public-inquiries.service.js';

const P = MerchantPermission;

@ApiTags('seller-customers')
@Controller('seller/customers')
export class SellerCustomersController {
  constructor(private readonly customers: CustomersService) {}

  @MerchantScoped(P.CUSTOMERS_READ)
  @Get()
  list(
    @CurrentMerchant() ctx: MerchantContext,
    @Query(new ZodPipe(customersQuerySchema)) query: z.infer<typeof customersQuerySchema>,
  ): Promise<CustomerListDto> {
    return this.customers.list(ctx, query);
  }

  @MerchantScoped(P.CUSTOMERS_READ)
  @Get(':id')
  get(
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<CustomerDetailDto> {
    return this.customers.get(ctx, id);
  }

  @MerchantScoped(P.CUSTOMERS_WRITE)
  @RateLimit({ name: 'customer-write', limit: 300, windowSec: 3600 })
  @ApiBody({ schema: toOpenApiSchema(customerSchema) })
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(customerSchema)) body: z.infer<typeof customerSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<CustomerDto> {
    return this.customers.create(auth, ctx, body, meta);
  }

  @MerchantScoped(P.CUSTOMERS_WRITE)
  @ApiBody({ schema: toOpenApiSchema(updateCustomerSchema) })
  @Patch(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(updateCustomerSchema)) body: z.infer<typeof updateCustomerSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<CustomerDto> {
    return this.customers.update(auth, ctx, id, body, meta);
  }
}

@ApiTags('public')
@Public()
@Controller('merchants')
export class PublicInquiriesController {
  constructor(private readonly inquiries: PublicInquiriesService) {}

  @RateLimit({ name: 'public-inquiry', limit: 20, windowSec: 3600 })
  @ApiBody({ schema: toOpenApiSchema(publicInquirySchema) })
  @HttpCode(200)
  @Post(':slug/inquiries')
  record(
    @Param('slug') slug: string,
    @Body(new ZodPipe(publicInquirySchema)) body: z.infer<typeof publicInquirySchema>,
  ): Promise<PublicInquiryResultDto> {
    return this.inquiries.record(slug, body);
  }
}
