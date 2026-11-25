import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { PublicShippingDto } from '@marketplace/contracts';
import { Public } from '../access/access.decorators.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ShippingService } from './shipping.service.js';

/** Costos de envío que una tienda aprobada publica: por departamento de destino y, si aplica, por peso. */
@ApiTags('public-merchants')
@Public()
@Controller('merchants')
export class PublicShippingController {
  constructor(private readonly shipping: ShippingService) {}

  @RateLimit({ name: 'public-catalog', limit: 240, windowSec: 60 })
  @Get(':slug/shipping')
  info(@Param('slug') slug: string): Promise<PublicShippingDto> {
    return this.shipping.publicInfo(slug.toLowerCase());
  }
}
