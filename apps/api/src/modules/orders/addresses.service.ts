import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@marketplace/database';
import {
  CHECKOUT_LIMITS,
  PERU_DEPARTMENTS,
  departmentOfUbigeo,
  type AddressDto,
} from '@marketplace/contracts';
import type { AddressInput } from '@marketplace/validators';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { notFound, validationFailed } from '../../shared/http/app-error.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';

type Row = {
  id: string;
  recipientName: string;
  phone: string;
  ubigeo: string;
  addressLine: string;
  reference: string | null;
  isDefault: boolean;
};

export const toAddressDto = (a: Row): AddressDto => ({
  id: a.id,
  recipientName: a.recipientName,
  phone: a.phone,
  ubigeo: a.ubigeo,
  department: PERU_DEPARTMENTS[departmentOfUbigeo(a.ubigeo)] ?? '—',
  addressLine: a.addressLine,
  reference: a.reference,
  isDefault: a.isDefault,
});

/** Direcciones de entrega del comprador (Perú). Todas las consultas filtran por el usuario autenticado. */
@Injectable()
export class AddressesService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
  ) {}

  async list(userId: string): Promise<AddressDto[]> {
    const rows = await this.prisma.buyerAddress.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    return rows.map(toAddressDto);
  }

  async create(auth: AuthContext, input: AddressInput, meta: RequestMeta): Promise<AddressDto> {
    const userId = auth.user.id;
    const created = await this.prisma.$transaction(async (tx) => {
      const count = await tx.buyerAddress.count({ where: { userId, deletedAt: null } });
      if (count >= CHECKOUT_LIMITS.maxAddresses) {
        throw validationFailed(`Máximo ${CHECKOUT_LIMITS.maxAddresses} direcciones guardadas`);
      }
      // La primera dirección es la predeterminada; una nueva predeterminada desplaza a la anterior.
      const makeDefault = input.isDefault || count === 0;
      if (makeDefault) {
        await tx.buyerAddress.updateMany({
          where: { userId, isDefault: true, deletedAt: null },
          data: { isDefault: false },
        });
      }
      const row = await tx.buyerAddress.create({
        data: {
          userId,
          recipientName: input.recipientName,
          phone: input.phone,
          ubigeo: input.ubigeo,
          addressLine: input.addressLine,
          reference: input.reference,
          isDefault: makeDefault,
        },
      });
      await this.audit.record(
        {
          actorId: userId,
          action: 'address.create',
          resourceType: 'BuyerAddress',
          resourceId: row.id,
          meta,
        },
        tx,
      );
      return row;
    });
    return toAddressDto(created);
  }

  async update(
    auth: AuthContext,
    id: string,
    input: Partial<AddressInput>,
    meta: RequestMeta,
  ): Promise<AddressDto> {
    const userId = auth.user.id;
    const updated = await this.prisma.$transaction(async (tx) => {
      const current = await tx.buyerAddress.findFirst({ where: { id, userId, deletedAt: null } });
      if (!current) throw notFound('Dirección no encontrada');
      if (input.isDefault) {
        await tx.buyerAddress.updateMany({
          where: { userId, isDefault: true, deletedAt: null, NOT: { id } },
          data: { isDefault: false },
        });
      }
      const row = await tx.buyerAddress.update({ where: { id }, data: input });
      await this.audit.record(
        {
          actorId: userId,
          action: 'address.update',
          resourceType: 'BuyerAddress',
          resourceId: id,
          metadata: { fields: Object.keys(input) },
          meta,
        },
        tx,
      );
      return row;
    });
    return toAddressDto(updated);
  }

  /** Borrado lógico: los pedidos conservan su snapshot de la dirección. */
  async remove(auth: AuthContext, id: string, meta: RequestMeta): Promise<void> {
    const userId = auth.user.id;
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.buyerAddress.updateMany({
        where: { id, userId, deletedAt: null },
        data: { deletedAt: new Date(), isDefault: false },
      });
      if (res.count !== 1) throw notFound('Dirección no encontrada');
      await this.audit.record(
        {
          actorId: userId,
          action: 'address.delete',
          resourceType: 'BuyerAddress',
          resourceId: id,
          meta,
        },
        tx,
      );
    });
  }

  /** Dirección propia vigente (para checkout). 404 si es ajena o fue eliminada. */
  async getOwned(userId: string, id: string): Promise<AddressDto> {
    const row = await this.prisma.buyerAddress.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!row) throw notFound('Dirección no encontrada');
    return toAddressDto(row);
  }
}
