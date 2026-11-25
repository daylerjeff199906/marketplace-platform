import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { FakeChargeDto, PaymentIntentDto } from '@marketplace/contracts';
import { fakeResolveSchema, z } from '@marketplace/validators';
import { CurrentAuth } from '../access/access.decorators.js';
import type { AuthContext } from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe } from '../../shared/http/zod.pipe.js';
import { PaymentsService } from './payments.service.js';

const uuid = new ParseUUIDPipe();

/** Pago del COMPRADOR: inicia el cobro de UN pedido y consulta su estado. Siempre filtra por el usuario de la sesión. */
@ApiTags('buyer-payments')
@Controller()
export class BuyerPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @RateLimit({ name: 'payment-start', limit: 30, windowSec: 600 })
  @Post('orders/:id/pay')
  @HttpCode(200)
  start(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
  ): Promise<PaymentIntentDto> {
    return this.payments.start(auth.user.id, id);
  }

  @Get('payments/:id')
  get(@CurrentAuth() auth: AuthContext, @Param('id', uuid) id: string): Promise<PaymentIntentDto> {
    return this.payments.getForBuyer(auth.user.id, id);
  }

  /* ---- Pasarela de PRUEBA: solo existe con el proveedor simulado y fuera de producción (404 en otro caso) ---- */

  @Get('payments/:id/fake')
  fakeCharge(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
  ): Promise<FakeChargeDto> {
    return this.payments.fakeCharge(auth.user.id, id);
  }

  @RateLimit({ name: 'payment-fake', limit: 60, windowSec: 600 })
  @Post('payments/:id/fake/resolve')
  @HttpCode(200)
  fakeResolve(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(fakeResolveSchema)) body: z.infer<typeof fakeResolveSchema>,
  ) {
    return this.payments.fakeResolve(auth.user.id, id, body.outcome);
  }
}
