import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@marketplace/database';
import {
  type LedgerAccountKind,
  type LedgerJournalDto,
  type Paginated,
} from '@marketplace/contracts';
import { PRISMA, type DbClient } from '../../shared/prisma/prisma.module.js';
import { paginated } from '../../shared/http/pagination.js';

export interface LedgerLine {
  kind: LedgerAccountKind;
  /** "platform", el id del comercio o el nombre del proveedor. */
  ownerKey: string;
  side: 'DEBIT' | 'CREDIT';
  amountMinor: bigint;
}

/**
 * Libro contable de partida doble (docs/08). Solo ANOTA hechos económicos esperados: el marketplace no custodia
 * fondos, así que ninguna cuenta es un saldo retirable. Los asientos son inmutables (trigger) y su cuadre
 * (débitos = créditos) se verifica en la base de datos al confirmar la transacción.
 */
@Injectable()
export class LedgerService {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  /** Registra un asiento. Idempotente por (sourceType, sourceId): un mismo hecho nunca se asienta dos veces. */
  async post(
    db: DbClient,
    input: { sourceType: string; sourceId: string; description: string; lines: LedgerLine[] },
  ): Promise<{ id: string; created: boolean }> {
    const lines = input.lines.filter((l) => l.amountMinor > 0n);
    const debits = lines.filter((l) => l.side === 'DEBIT').reduce((s, l) => s + l.amountMinor, 0n);
    const credits = lines
      .filter((l) => l.side === 'CREDIT')
      .reduce((s, l) => s + l.amountMinor, 0n);
    if (lines.length < 2 || debits !== credits) {
      // Falla rápido en la aplicación; la base de datos vuelve a verificarlo al confirmar.
      throw new Error(`Asiento descuadrado: débitos ${debits} <> créditos ${credits}`);
    }
    const existing = await db.ledgerJournal.findUnique({
      where: { sourceType_sourceId: { sourceType: input.sourceType, sourceId: input.sourceId } },
      select: { id: true },
    });
    if (existing) return { id: existing.id, created: false };

    const entries: { accountId: string; side: 'DEBIT' | 'CREDIT'; amountMinor: bigint }[] = [];
    for (const line of lines) {
      const account = await db.ledgerAccount.upsert({
        where: {
          kind_ownerKey_currency: { kind: line.kind, ownerKey: line.ownerKey, currency: 'PEN' },
        },
        create: { kind: line.kind, ownerKey: line.ownerKey },
        update: {},
        select: { id: true },
      });
      entries.push({ accountId: account.id, side: line.side, amountMinor: line.amountMinor });
    }
    const journal = await db.ledgerJournal.create({
      data: {
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        description: input.description,
        entries: { create: entries },
      },
      select: { id: true },
    });
    return { id: journal.id, created: true };
  }

  async hasJournal(db: DbClient, sourceType: string, sourceId: string): Promise<boolean> {
    return (await db.ledgerJournal.count({ where: { sourceType, sourceId } })) > 0;
  }

  async listJournals(query: {
    page: number;
    pageSize: number;
    sourceType?: string | undefined;
  }): Promise<Paginated<LedgerJournalDto>> {
    const where = query.sourceType ? { sourceType: query.sourceType } : {};
    const [total, rows] = await Promise.all([
      this.prisma.ledgerJournal.count({ where }),
      this.prisma.ledgerJournal.findMany({
        where,
        include: { entries: { include: { account: true } } },
        orderBy: { id: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    const merchantIds = [
      ...new Set(
        rows
          .flatMap((j) => j.entries.map((e) => e.account.ownerKey))
          .filter((k) => /^[0-9a-f-]{36}$/.test(k)),
      ),
    ];
    const merchants = merchantIds.length
      ? await this.prisma.merchant.findMany({
          where: { id: { in: merchantIds } },
          select: { id: true, name: true },
        })
      : [];
    const names = new Map(merchants.map((m) => [m.id, m.name]));
    return paginated(
      rows.map((j) => ({
        id: j.id,
        sourceType: j.sourceType,
        sourceId: j.sourceId,
        description: j.description,
        createdAt: j.createdAt.toISOString(),
        entries: j.entries.map((e) => ({
          account: e.account.kind,
          accountOwner:
            names.get(e.account.ownerKey) ??
            (e.account.ownerKey === 'platform' ? null : e.account.ownerKey),
          side: e.side,
          amountMinor: e.amountMinor.toString(),
        })),
      })),
      query.page,
      query.pageSize,
      total,
    );
  }

  /** Débitos − créditos por tipo de cuenta (para comprobar el cuadre global desde el backoffice). */
  async totalsByKind(): Promise<
    { kind: LedgerAccountKind; debitMinor: string; creditMinor: string }[]
  > {
    const rows = await this.prisma.$queryRaw<
      { kind: LedgerAccountKind; debit: bigint; credit: bigint }[]
    >`
      SELECT a.kind::text AS kind,
             COALESCE(SUM(e."amountMinor") FILTER (WHERE e.side = 'DEBIT'), 0)  AS debit,
             COALESCE(SUM(e."amountMinor") FILTER (WHERE e.side = 'CREDIT'), 0) AS credit
      FROM "LedgerAccount" a LEFT JOIN "LedgerEntry" e ON e."accountId" = a.id
      GROUP BY a.kind ORDER BY a.kind`;
    return rows.map((r) => ({
      kind: r.kind,
      debitMinor: r.debit.toString(),
      creditMinor: r.credit.toString(),
    }));
  }
}
