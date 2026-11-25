/**
 * Seed SOLO DESARROLLO (docs/03_DATABASE.md). Datos claramente ficticios, idempotente.
 * Se niega a correr en producción y exige DEV_SEED_PASSWORD (no hay contraseña fija en el repo).
 */
import { hash } from '@node-rs/argon2';
import { createPrismaClient, setupIssuer } from './index.js';
import { seedCatalog } from './seed-catalog.js';

if (process.env.NODE_ENV === 'production') {
  throw new Error('db:seed:dev no puede ejecutarse con NODE_ENV=production');
}
const password = process.env.DEV_SEED_PASSWORD;
if (!password || password.length < 10) {
  throw new Error(
    'Define DEV_SEED_PASSWORD (mínimo 10 caracteres) en .env antes de ejecutar el seed',
  );
}
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL no definido');

const prisma = createPrismaClient({ databaseUrl, max: 2 });

/** Completa un RUC de 10 dígitos base con su dígito verificador (módulo 11). */
function rucWithCheckDigit(base10: string): string {
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((acc, w, i) => acc + w * Number(base10[i]), 0);
  const r = 11 - (sum % 11);
  return base10 + String(r === 10 ? 0 : r === 11 ? 1 : r);
}

async function upsertUser(
  email: string,
  displayName: string,
  passwordHash: string,
  platformRole?: 'SUPER_ADMIN' | 'OPERATIONS_ADMIN' | 'READ_ONLY',
) {
  return prisma.user.upsert({
    where: { emailNormalized: email },
    update: { displayName, platformRole: platformRole ?? null },
    create: {
      email,
      emailNormalized: email,
      passwordHash,
      displayName,
      platformRole: platformRole ?? null,
      emailVerifiedAt: new Date(),
    },
  });
}

async function main() {
  const passwordHash = await hash(password!);

  const admin = await upsertUser(
    'admin@example.test',
    'Admin Plataforma (DEV)',
    passwordHash,
    'SUPER_ADMIN',
  );
  await upsertUser(
    'operaciones@example.test',
    'Operaciones (DEV)',
    passwordHash,
    'OPERATIONS_ADMIN',
  );
  await upsertUser('lectura@example.test', 'Solo lectura (DEV)', passwordHash, 'READ_ONLY');
  const seller1 = await upsertUser('vendedor1@example.test', 'Lucía Quispe (DEV)', passwordHash);
  const seller2 = await upsertUser('vendedor2@example.test', 'Mateo Huamán (DEV)', passwordHash);
  await upsertUser('comprador@example.test', 'Comprador de prueba (DEV)', passwordHash);

  // Merchant PLATFORM: el operador vendiendo producto propio (invariante 1).
  const platform = await prisma.merchant.upsert({
    where: { slug: 'marketplace-oficial' },
    update: {},
    create: {
      type: 'PLATFORM',
      name: 'Marketplace Oficial',
      slug: 'marketplace-oficial',
      description: 'Tienda propia del operador de la plataforma (datos de desarrollo).',
      status: 'APPROVED',
      contactEmail: 'tienda@example.test',
      contactPhone: '+51 900 000 000',
      termsAcceptedAt: new Date(),
      submittedAt: new Date(),
      approvedAt: new Date(),
      createdById: admin.id,
    },
  });
  await prisma.merchantMember.upsert({
    where: { merchantId_userId: { merchantId: platform.id, userId: admin.id } },
    update: {},
    create: { merchantId: platform.id, userId: admin.id, role: 'OWNER' },
  });

  const specs = [
    {
      owner: seller1,
      name: 'Andina Tech (DEV)',
      slug: 'andina-tech',
      description: 'Vendedor de ejemplo aprobado. Datos ficticios de desarrollo.',
      status: 'APPROVED' as const,
      kind: 'BUSINESS' as const,
      // Su RUC queda VERIFICADO más abajo (emisor), por eso el nivel es «Negocio verificado».
      level: 'BUSINESS_VERIFIED' as const,
      identity: null,
      ruc: rucWithCheckDigit('2099999991'),
      legalName: 'ANDINA TECH SAC (FICTICIA)',
    },
    {
      owner: seller2,
      name: 'Moda Pacífico (DEV)',
      slug: 'moda-pacifico',
      description: 'Vendedor de ejemplo pendiente de revisión. Datos ficticios de desarrollo.',
      status: 'IN_REVIEW' as const,
      kind: 'INDIVIDUAL' as const,
      // Demuestra el estado «por verificar»: informó un DNI ficticio que aún nadie revisó.
      level: 'UNVERIFIED' as const,
      identity: { type: 'DNI' as const, number: '10000002' },
      ruc: rucWithCheckDigit('2099999992'),
      legalName: 'MODA PACIFICO EIRL (FICTICIA)',
    },
  ];

  for (const s of specs) {
    const existing = await prisma.merchant.findUnique({ where: { slug: s.slug } });
    if (existing) continue;
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      const m = await tx.merchant.create({
        data: {
          type: 'THIRD_PARTY',
          name: s.name,
          slug: s.slug,
          description: s.description,
          status: s.status,
          contactEmail: s.owner.email,
          contactPhone: '+51 900 111 222',
          sellerKind: s.kind,
          verificationLevel: s.level,
          ...(s.identity
            ? {
                identityDocType: s.identity.type,
                identityDocNumber: s.identity.number,
                identityDocStatus: 'PENDING' as const,
              }
            : {}),
          onboardingStep: 4,
          termsAcceptedAt: now,
          submittedAt: now,
          approvedAt: s.status === 'APPROVED' ? now : null,
          createdById: s.owner.id,
        },
      });
      await tx.merchantMember.create({
        data: { merchantId: m.id, userId: s.owner.id, role: 'OWNER' },
      });
      await tx.merchantAddress.create({
        data: {
          merchantId: m.id,
          ubigeo: '150101',
          addressLine: 'Av. de Prueba 123, Lima',
          reference: 'Dato ficticio',
        },
      });
      await tx.merchantTaxProfile.create({
        data: {
          merchantId: m.id,
          ruc: s.ruc,
          legalName: s.legalName,
          fiscalAddress: 'Av. de Prueba 123, Lima',
          ubigeo: '150101',
        },
      });
      await tx.merchantStatusEvent.create({
        data: { merchantId: m.id, fromStatus: 'DRAFT', toStatus: 'IN_REVIEW', actorId: s.owner.id },
      });
      if (s.status === 'APPROVED') {
        await tx.merchantStatusEvent.create({
          data: {
            merchantId: m.id,
            fromStatus: 'IN_REVIEW',
            toStatus: 'APPROVED',
            actorId: admin.id,
          },
        });
      }
    });
  }

  const andina = await prisma.merchant.findUniqueOrThrow({ where: { slug: 'andina-tech' } });
  await seedCatalog({
    prisma,
    adminId: admin.id,
    merchants: {
      platform: { id: platform.id, name: platform.name },
      andina: { id: andina.id, name: andina.name },
    },
  });

  // Tarifas de envío manuales (Fase 3): sin tarifa un comercio no despacha a ese destino.
  const rates: [string, string, bigint, bigint | null][] = [
    [platform.id, '15', 1200n, 40000n],
    [platform.id, '*', 2500n, 40000n],
    [andina.id, '15', 1500n, null],
    [andina.id, '*', 3500n, 80000n],
  ];
  for (const [merchantId, department, priceMinor, freeOverMinor] of rates) {
    await prisma.shippingRate.upsert({
      where: { merchantId_department: { merchantId, department } },
      update: {},
      create: { merchantId, department, priceMinor, freeOverMinor },
    });
  }
  // Fase 4: cuentas de cobro SIMULADAS (proveedor "fake", solo desarrollo) y comisión global ficticia.
  for (const m of [platform, andina]) {
    const accountId = `fake_acct_${m.id}`;
    await prisma.providerConnection.upsert({
      where: {
        merchantId_provider_externalAccountId: {
          merchantId: m.id,
          provider: 'fake',
          externalAccountId: accountId,
        },
      },
      update: {},
      create: { merchantId: m.id, provider: 'fake', externalAccountId: accountId, simulated: true },
    });
  }
  if (
    (await prisma.commissionRule.count({ where: { merchantId: null, categoryId: null } })) === 0
  ) {
    await prisma.commissionRule.create({
      data: {
        rateBps: 1000, // 10 % ficticio: la tasa real la define el negocio (docs/08)
        fixedFeeMinor: 0n,
        priority: 0,
        validFrom: new Date('2026-01-01T00:00:00Z'),
      },
    });
  }
  // Fase 5: emisores fiscales de DEMO verificados (RUC ficticios) con conexión y series del proveedor SIMULADO.
  for (const m of [platform, andina]) {
    const ruc = m.id === platform.id ? rucWithCheckDigit('2099999990') : undefined;
    let profile = await prisma.merchantTaxProfile.findFirst({ where: { merchantId: m.id } });
    if (!profile && ruc) {
      profile = await prisma.merchantTaxProfile.create({
        data: {
          merchantId: m.id,
          ruc,
          legalName: 'MARKETPLACE OPERADOR SAC (FICTICIA)',
          fiscalAddress: 'Av. de Prueba 100, Lima',
          ubigeo: '150101',
        },
      });
    }
    if (!profile) continue;
    await prisma.merchantTaxProfile.update({
      where: { id: profile.id },
      data: { status: 'VERIFIED' },
    });
    await setupIssuer(prisma, profile.id, { name: 'fake', simulated: true });
  }
  // Dirección de entrega de ejemplo para el comprador demo (datos ficticios).
  const buyer = await prisma.user.findUniqueOrThrow({
    where: { emailNormalized: 'comprador@example.test' },
  });
  if ((await prisma.buyerAddress.count({ where: { userId: buyer.id } })) === 0) {
    await prisma.buyerAddress.create({
      data: {
        userId: buyer.id,
        recipientName: 'Comprador de prueba',
        phone: '+51 900 000 001',
        ubigeo: '150122',
        addressLine: 'Av. Ficticia 123, Miraflores, Lima',
        reference: 'Dato ficticio de desarrollo',
        isDefault: true,
      },
    });
  }

  // eslint-disable-next-line no-console
  console.log(
    'Seed DEV listo. Usuarios: admin@example.test, operaciones@example.test, lectura@example.test, vendedor1@example.test, vendedor2@example.test, comprador@example.test (contraseña: DEV_SEED_PASSWORD).',
  );
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
