import { Inject, Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  type CustomerDetailDto,
  type CustomerDto,
  type CustomerListDto,
} from '@marketplace/contracts';
import {
  customerDocumentIssue,
  type customersQuerySchema,
  type customerSchema,
  type updateCustomerSchema,
  type z,
} from '@marketplace/validators';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { conflict, notFound, validationFailed } from '../../shared/http/app-error.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { isUniqueViolation } from '../../shared/prisma/errors.js';

type CustomerRow = Prisma.CustomerGetPayload<{
  include: { _count: { select: { inquiries: true } } };
}>;

const INCLUDE_COUNT = { _count: { select: { inquiries: true } } } as const;
const DETAIL_INQUIRIES = 20;

/** Libreta de clientes de UN comercio: toda consulta y escritura va acotada por `merchantId` del contexto. */
@Injectable()
export class CustomersService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
  ) {}

  private toDto(c: CustomerRow): CustomerDto {
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      email: c.email,
      documentType: c.documentType,
      documentNumber: c.documentNumber,
      notes: c.notes,
      source: c.source,
      archived: c.archivedAt !== null,
      inquiryCount: c._count.inquiries,
      lastContactAt: c.lastContactAt?.toISOString() ?? null,
      createdAt: c.createdAt.toISOString(),
    };
  }

  async list(
    ctx: MerchantContext,
    query: z.infer<typeof customersQuerySchema>,
  ): Promise<CustomerListDto> {
    const where: Prisma.CustomerWhereInput = { merchantId: ctx.merchantId };
    where.archivedAt = query.archived === 'true' ? { not: null } : null;
    if (query.source) where.source = query.source;
    const q = query.q?.trim();
    if (q) {
      const digits = q.replace(/\D/g, '');
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { documentNumber: { contains: q, mode: 'insensitive' } },
        ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
      ];
    }
    const [total, rows, active, archived, fromStore] = await Promise.all([
      this.prisma.customer.count({ where }),
      this.prisma.customer.findMany({
        where,
        include: INCLUDE_COUNT,
        orderBy: [{ lastContactAt: { sort: 'desc', nulls: 'last' } }, { name: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.customer.count({ where: { merchantId: ctx.merchantId, archivedAt: null } }),
      this.prisma.customer.count({
        where: { merchantId: ctx.merchantId, archivedAt: { not: null } },
      }),
      this.prisma.customer.count({
        where: { merchantId: ctx.merchantId, archivedAt: null, source: 'PUBLIC_INQUIRY' },
      }),
    ]);
    return {
      data: rows.map((r) => this.toDto(r)),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      },
      totals: { active, archived, fromStore },
    };
  }

  async get(ctx: MerchantContext, id: string): Promise<CustomerDetailDto> {
    const c = await this.prisma.customer.findFirst({
      where: { id, merchantId: ctx.merchantId },
      include: {
        ...INCLUDE_COUNT,
        inquiries: { orderBy: { createdAt: 'desc' }, take: DETAIL_INQUIRIES },
      },
    });
    if (!c) throw notFound('Cliente no encontrado');
    return {
      ...this.toDto(c),
      inquiries: c.inquiries.map((i) => ({
        id: i.id,
        productName: i.productName,
        createdAt: i.createdAt.toISOString(),
      })),
    };
  }

  private duplicate(): never {
    throw conflict('Ya tienes un cliente con ese teléfono o correo', ErrorCode.CONFLICT);
  }

  async create(
    auth: AuthContext,
    ctx: MerchantContext,
    input: z.infer<typeof customerSchema>,
    meta: RequestMeta,
  ): Promise<CustomerDto> {
    try {
      const c = await this.prisma.customer.create({
        data: { merchantId: ctx.merchantId, source: 'MANUAL', ...input },
        include: INCLUDE_COUNT,
      });
      await this.audit.record({
        actorId: auth.user.id,
        merchantId: ctx.merchantId,
        action: 'customer.create',
        resourceType: 'Customer',
        resourceId: c.id,
        metadata: { source: 'MANUAL' },
        meta,
      });
      return this.toDto(c);
    } catch (e) {
      if (isUniqueViolation(e)) this.duplicate();
      throw e;
    }
  }

  async update(
    auth: AuthContext,
    ctx: MerchantContext,
    id: string,
    input: z.infer<typeof updateCustomerSchema>,
    meta: RequestMeta,
  ): Promise<CustomerDto> {
    const current = await this.prisma.customer.findFirst({
      where: { id, merchantId: ctx.merchantId },
    });
    if (!current) throw notFound('Cliente no encontrado');
    const { archived, ...fields } = input;
    const phone = 'phone' in fields ? fields.phone : current.phone;
    const email = 'email' in fields ? fields.email : current.email;
    if (phone == null && email == null) {
      throw validationFailed('El cliente necesita un teléfono o un correo para identificarlo');
    }
    const documentNumber =
      fields.documentNumber === undefined ? current.documentNumber : fields.documentNumber;
    const documentType =
      documentNumber === null
        ? null
        : fields.documentType === undefined
          ? current.documentType
          : fields.documentType;
    const issue = customerDocumentIssue(documentType, documentNumber);
    if (issue) {
      throw validationFailed(issue.message, { fields: { [issue.field]: [issue.message] } });
    }
    try {
      const c = await this.prisma.customer.update({
        where: { id },
        data: {
          ...fields,
          documentType,
          documentNumber,
          ...(archived === undefined
            ? {}
            : { archivedAt: archived ? (current.archivedAt ?? new Date()) : null }),
        },
        include: INCLUDE_COUNT,
      });
      await this.audit.record({
        actorId: auth.user.id,
        merchantId: ctx.merchantId,
        action:
          archived === undefined
            ? 'customer.update'
            : `customer.${archived ? 'archive' : 'restore'}`,
        resourceType: 'Customer',
        resourceId: id,
        metadata: { fields: Object.keys(input) },
        meta,
      });
      return this.toDto(c);
    } catch (e) {
      if (isUniqueViolation(e)) this.duplicate();
      throw e;
    }
  }
}
