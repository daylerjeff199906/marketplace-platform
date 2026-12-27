/**
 * Arranque de una base NUEVA (producción incluida): crea la cuenta de super administración y la taxonomía inicial de
 * categorías. Nada más: sin negocios, productos, usuarios de prueba ni datos ficticios.
 *
 * Idempotente: si el correo ya existe no toca la cuenta, y las categorías se crean por slug sin sobrescribir lo que el
 * equipo haya editado después desde el panel.
 *
 * Variables:
 * - DATABASE_URL (obligatoria).
 * - BOOTSTRAP_ADMIN_EMAIL (obligatoria) y BOOTSTRAP_ADMIN_NAME (opcional).
 * - BOOTSTRAP_ADMIN_PASSWORD (opcional, mínimo 12 caracteres). Si falta, se genera una aleatoria.
 * - BOOTSTRAP_CREDENTIALS_FILE (opcional): dónde guardar la contraseña generada. Sin ella se imprime UNA vez en la
 *   terminal. Nunca se registra en la base ni en la auditoría.
 *
 * Con ADMIN_MFA=required (producción) el primer ingreso obliga a configurar la verificación en dos pasos.
 */
/* eslint-disable no-console -- script de terminal: su salida es para quien lo ejecuta. */
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { hash } from '@node-rs/argon2';
import { createPrismaClient } from './index.js';

interface CategorySpec {
  name: string;
  slug: string;
  children?: { name: string; slug: string }[];
}

/** Taxonomía inicial para un marketplace de emprendimientos en Perú. El admin la ajusta en Catálogo → Categorías. */
export const INITIAL_CATEGORIES: CategorySpec[] = [
  {
    name: 'Moda y accesorios',
    slug: 'moda-y-accesorios',
    children: [
      { name: 'Ropa de mujer', slug: 'ropa-de-mujer' },
      { name: 'Ropa de hombre', slug: 'ropa-de-hombre' },
      { name: 'Calzado', slug: 'calzado' },
      { name: 'Bolsos y carteras', slug: 'bolsos-y-carteras' },
      { name: 'Joyería y bisutería', slug: 'joyeria-y-bisuteria' },
      { name: 'Relojes y lentes', slug: 'relojes-y-lentes' },
    ],
  },
  {
    name: 'Belleza y cuidado personal',
    slug: 'belleza-y-cuidado-personal',
    children: [
      { name: 'Maquillaje', slug: 'maquillaje' },
      { name: 'Cuidado de la piel', slug: 'cuidado-de-la-piel' },
      { name: 'Cuidado del cabello', slug: 'cuidado-del-cabello' },
      { name: 'Perfumes', slug: 'perfumes' },
      { name: 'Cosmética natural', slug: 'cosmetica-natural' },
    ],
  },
  {
    name: 'Hogar y decoración',
    slug: 'hogar-y-decoracion',
    children: [
      { name: 'Decoración', slug: 'decoracion' },
      { name: 'Cocina y menaje', slug: 'cocina-y-menaje' },
      { name: 'Textiles para el hogar', slug: 'textiles-para-el-hogar' },
      { name: 'Muebles', slug: 'muebles' },
      { name: 'Plantas y jardín', slug: 'plantas-y-jardin' },
    ],
  },
  {
    name: 'Alimentos y bebidas',
    slug: 'alimentos-y-bebidas',
    children: [
      { name: 'Postres y repostería', slug: 'postres-y-reposteria' },
      { name: 'Panadería', slug: 'panaderia' },
      { name: 'Snacks y piqueos', slug: 'snacks-y-piqueos' },
      { name: 'Café, cacao e infusiones', slug: 'cafe-cacao-e-infusiones' },
      { name: 'Productos naturales y orgánicos', slug: 'productos-naturales-y-organicos' },
      { name: 'Bebidas', slug: 'bebidas' },
    ],
  },
  {
    name: 'Artesanía y hecho a mano',
    slug: 'artesania-y-hecho-a-mano',
    children: [
      { name: 'Textiles y tejidos', slug: 'textiles-y-tejidos' },
      { name: 'Cerámica', slug: 'ceramica' },
      { name: 'Arte y cuadros', slug: 'arte-y-cuadros' },
      { name: 'Velas y aromas', slug: 'velas-y-aromas' },
    ],
  },
  {
    name: 'Tecnología',
    slug: 'tecnologia',
    children: [
      { name: 'Celulares y accesorios', slug: 'celulares-y-accesorios' },
      { name: 'Computación', slug: 'computacion' },
      { name: 'Audio', slug: 'audio' },
      { name: 'Gadgets', slug: 'gadgets' },
    ],
  },
  {
    name: 'Bebés y niños',
    slug: 'bebes-y-ninos',
    children: [
      { name: 'Ropa infantil', slug: 'ropa-infantil' },
      { name: 'Juguetes', slug: 'juguetes' },
      { name: 'Artículos para bebé', slug: 'articulos-para-bebe' },
    ],
  },
  {
    name: 'Mascotas',
    slug: 'mascotas',
    children: [
      { name: 'Alimento para mascotas', slug: 'alimento-para-mascotas' },
      { name: 'Accesorios para mascotas', slug: 'accesorios-para-mascotas' },
      { name: 'Higiene y cuidado de mascotas', slug: 'higiene-y-cuidado-de-mascotas' },
    ],
  },
  {
    name: 'Deportes y bienestar',
    slug: 'deportes-y-bienestar',
    children: [
      { name: 'Ropa deportiva', slug: 'ropa-deportiva' },
      { name: 'Equipamiento deportivo', slug: 'equipamiento-deportivo' },
      { name: 'Suplementos', slug: 'suplementos' },
    ],
  },
  {
    name: 'Regalos y fiestas',
    slug: 'regalos-y-fiestas',
    children: [
      { name: 'Detalles y personalizados', slug: 'detalles-y-personalizados' },
      { name: 'Arreglos florales', slug: 'arreglos-florales' },
      { name: 'Decoración de fiestas', slug: 'decoracion-de-fiestas' },
    ],
  },
  {
    name: 'Librería y oficina',
    slug: 'libreria-y-oficina',
    children: [
      { name: 'Útiles escolares', slug: 'utiles-escolares' },
      { name: 'Papelería', slug: 'papeleria' },
      { name: 'Libros', slug: 'libros' },
    ],
  },
];

const env = (k: string) => process.env[k]?.trim() || undefined;

async function main() {
  const databaseUrl = env('DATABASE_URL');
  if (!databaseUrl) throw new Error('DATABASE_URL no definido');
  const email = env('BOOTSTRAP_ADMIN_EMAIL')?.toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Define BOOTSTRAP_ADMIN_EMAIL con el correo del super administrador');
  }
  if (email.endsWith('.test') && process.env.NODE_ENV === 'production') {
    throw new Error('BOOTSTRAP_ADMIN_EMAIL no puede ser un correo de prueba en producción');
  }
  const displayName = env('BOOTSTRAP_ADMIN_NAME') ?? 'Super administrador';
  const given = env('BOOTSTRAP_ADMIN_PASSWORD');
  if (given && given.length < 12) {
    throw new Error('BOOTSTRAP_ADMIN_PASSWORD debe tener al menos 12 caracteres');
  }

  const prisma = createPrismaClient({ databaseUrl, max: 2 });
  try {
    // --- Super administrador ---
    const existing = await prisma.user.findUnique({ where: { emailNormalized: email } });
    let generated: string | null = null;
    if (existing) {
      console.log(`La cuenta ${email} ya existe: no se modifica.`);
    } else {
      const password = given ?? (generated = randomBytes(18).toString('base64url'));
      // Fuera de la transacción: argon2 es lento a propósito y en un servidor cargado agota sus 5 segundos.
      const passwordHash = await hash(password);
      await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email,
            emailNormalized: email,
            passwordHash,
            displayName,
            platformRole: 'SUPER_ADMIN',
            emailVerifiedAt: new Date(),
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: null,
            action: 'platform.bootstrap_admin',
            resourceType: 'User',
            resourceId: user.id,
            metadata: { platformRole: 'SUPER_ADMIN', passwordGenerated: generated !== null },
          },
        });
      });
      console.log(`Super administrador creado: ${email}`);
    }

    // --- Categorías ---
    let created = 0;
    for (const [i, top] of INITIAL_CATEGORIES.entries()) {
      const before = await prisma.category.count();
      const parent = await prisma.category.upsert({
        where: { slug: top.slug },
        update: {},
        create: { name: top.name, slug: top.slug, sortOrder: i + 1 },
      });
      for (const [j, child] of (top.children ?? []).entries()) {
        await prisma.category.upsert({
          where: { slug: child.slug },
          update: {},
          create: { name: child.name, slug: child.slug, sortOrder: j + 1, parentId: parent.id },
        });
      }
      created += (await prisma.category.count()) - before;
    }
    console.log(`Categorías: ${created} nuevas, ${await prisma.category.count()} en total.`);

    if (generated) {
      const file = env('BOOTSTRAP_CREDENTIALS_FILE');
      const note = [
        `Super administrador de ${env('APP_NAME') ?? 'dondeki'}`,
        `Correo: ${email}`,
        `Contraseña inicial: ${generated}`,
        '',
        'Cámbiala tras el primer ingreso (Olvidé mi contraseña) y borra este archivo.',
        'Con ADMIN_MFA=required el primer ingreso pide configurar la verificación en dos pasos.',
        '',
      ].join('\n');
      if (file) {
        writeFileSync(file, note, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
        console.log(`Contraseña inicial guardada en ${file} (no se mostrará de nuevo).`);
      } else {
        console.log(`\n${note}`);
      }
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
