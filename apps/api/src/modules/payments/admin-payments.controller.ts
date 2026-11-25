import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  PlatformPermission,
  type AdminPaymentDetailDto,
  type AdminPaymentRowDto,
  type CommissionDto,
  type CommissionRuleDto,
  type CommissionSimulationDto,
  type LedgerJournalDto,
  type Paginated,
  type ReconciliationCaseDto,
} from '@marketplace/contracts';
import {
  adminPaymentsQuerySchema,
  casesQuerySchema,
  commissionRuleSchema,
  commissionSimulationSchema,
  commissionsQuerySchema,
  ledgerQuerySchema,
  refundSchema,
  resolveCaseSchema,
  updateCommissionRuleSchema,
  z,
} from '@marketplace/validators';
import { CurrentAuth, PlatformPermissions, Meta } from '../access/access.decorators.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe } from '../../shared/http/zod.pipe.js';
import { CommissionsService } from './commissions.service.js';
import { LedgerService } from './ledger.service.js';
import { PaymentsService } from './payments.service.js';

const P = PlatformPermission;
const uuid = new ParseUUIDPipe();

/** Backoffice financiero: pagos, conciliación, reembolsos, reglas de comisión y libro contable. */
@ApiTags('admin-payments')
@Controller('admin')
export class AdminPaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly commissions: CommissionsService,
    private readonly ledger: LedgerService,
  ) {}

  /* ---------------- Pagos ---------------- */

  @PlatformPermissions(P.PAYMENTS_READ)
  @Get('payments')
  list(
    @Query(new ZodPipe(adminPaymentsQuerySchema)) query: z.infer<typeof adminPaymentsQuerySchema>,
  ): Promise<Paginated<AdminPaymentRowDto>> {
    return this.payments.listAdmin(query);
  }

  // Declarada ANTES de `payments/:id` para que "reconciliation" no se interprete como un id.
  @PlatformPermissions(P.PAYMENTS_READ)
  @Get('payments/reconciliation')
  cases(
    @Query(new ZodPipe(casesQuerySchema)) query: z.infer<typeof casesQuerySchema>,
  ): Promise<Paginated<ReconciliationCaseDto>> {
    return this.payments.listCases(query);
  }

  @PlatformPermissions(P.PAYMENTS_REFUND)
  @Post('payments/reconciliation/:id/resolve')
  @HttpCode(200)
  resolveCase(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(resolveCaseSchema)) body: z.infer<typeof resolveCaseSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<ReconciliationCaseDto> {
    return this.payments.resolveCase(auth, id, body.resolution, meta);
  }

  @PlatformPermissions(P.PAYMENTS_READ)
  @Get('payments/:id')
  detail(@Param('id', uuid) id: string): Promise<AdminPaymentDetailDto> {
    return this.payments.detailAdmin(id);
  }

  @PlatformPermissions(P.PAYMENTS_REFUND)
  @RateLimit({ name: 'payment-refresh', limit: 60, windowSec: 600 })
  @Post('payments/:id/refresh')
  @HttpCode(200)
  refresh(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<AdminPaymentDetailDto> {
    return this.payments.refresh(auth, id, meta);
  }

  @PlatformPermissions(P.PAYMENTS_REFUND)
  @RateLimit({ name: 'payment-refund', limit: 30, windowSec: 600 })
  @Post('payments/:id/refunds')
  @HttpCode(200)
  refund(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(refundSchema)) body: z.infer<typeof refundSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Meta() meta: RequestMeta,
  ): Promise<AdminPaymentDetailDto> {
    return this.payments.refund(auth, id, body, idempotencyKey, meta);
  }

  /* ---------------- Comisiones ---------------- */

  @PlatformPermissions(P.COMMISSIONS_READ)
  @Get('commissions/rules')
  rules(): Promise<CommissionRuleDto[]> {
    return this.commissions.listRules();
  }

  @PlatformPermissions(P.COMMISSIONS_MANAGE)
  @Post('commissions/rules')
  createRule(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(commissionRuleSchema)) body: z.infer<typeof commissionRuleSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<CommissionRuleDto> {
    return this.commissions.createRule(auth, body, meta);
  }

  @PlatformPermissions(P.COMMISSIONS_MANAGE)
  @Patch('commissions/rules/:id')
  updateRule(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(updateCommissionRuleSchema)) body: z.infer<typeof updateCommissionRuleSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<CommissionRuleDto> {
    return this.commissions.updateRule(auth, id, body, meta);
  }

  @PlatformPermissions(P.COMMISSIONS_READ)
  @Post('commissions/simulate')
  @HttpCode(200)
  simulate(
    @Body(new ZodPipe(commissionSimulationSchema)) body: z.infer<typeof commissionSimulationSchema>,
  ): Promise<CommissionSimulationDto> {
    return this.commissions.simulate(body);
  }

  @PlatformPermissions(P.COMMISSIONS_READ)
  @Get('commissions')
  generated(
    @Query(new ZodPipe(commissionsQuerySchema)) query: z.infer<typeof commissionsQuerySchema>,
  ): Promise<Paginated<CommissionDto>> {
    return this.commissions.listAll(query);
  }

  /* ---------------- Libro contable (solo lectura; el libro es append-only) ---------------- */

  @PlatformPermissions(P.PAYMENTS_READ)
  @Get('ledger')
  journals(
    @Query(new ZodPipe(ledgerQuerySchema)) query: z.infer<typeof ledgerQuerySchema>,
  ): Promise<Paginated<LedgerJournalDto>> {
    return this.ledger.listJournals(query);
  }

  @PlatformPermissions(P.PAYMENTS_READ)
  @Get('ledger/totals')
  totals() {
    return this.ledger.totalsByKind();
  }
}
