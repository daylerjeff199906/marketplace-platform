/**
 * Catálogo de demostración SOLO PARA DESARROLLO (docs/03_DATABASE.md): categorías, marcas, productos, ofertas
 * e inventario claramente ficticios. Las imágenes son placeholders de color generados aquí y subidos al
 * almacenamiento S3-compatible local (MinIO). Idempotente: no duplica nada si ya existe.
 */
import { createHash, randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { PrismaClient } from './generated/client.js';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** PNG sólido 480x480 con una franja diagonal suave: placeholder evidente, sin parecer foto real. */
export function placeholderPng([r, g, b]: [number, number, number]): Buffer {
  const size = 480;
  const row = size * 3 + 1;
  const raw = Buffer.alloc(row * size);
  for (let y = 0; y < size; y++) {
    raw[y * row] = 0;
    for (let x = 0; x < size; x++) {
      const stripe = Math.abs(x - y) < 6 ? 28 : 0;
      const offset = y * row + 1 + x * 3;
      raw[offset] = Math.max(0, r - stripe);
      raw[offset + 1] = Math.max(0, g - stripe);
      raw[offset + 2] = Math.max(0, b - stripe);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // profundidad
  header[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const slugify = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
const variantKey = (attrs: Record<string, string>) => {
  const entries = Object.entries(attrs)
    .map(([k, v]) => [k.toLowerCase(), v.toLowerCase()] as const)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return entries.length ? entries.map(([k, v]) => `${k}=${v}`).join('|') : 'default';
};

interface SeedProduct {
  name: string;
  description: string;
  category: string; // slug
  brand: string | null; // slug
  color: [number, number, number];
  variants: {
    attributes: Record<string, string>;
    sku: string;
    priceMinor: number;
    stock: number;
  }[];
}

export interface CatalogSeedContext {
  prisma: PrismaClient;
  adminId: string;
  merchants: {
    platform: { id: string; name: string };
    andina: { id: string; name: string };
  };
}

export async function seedCatalog({
  prisma,
  adminId,
  merchants,
}: CatalogSeedContext): Promise<void> {
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY, S3_REGION } = process.env;
  if (!S3_ACCESS_KEY || !S3_SECRET_KEY) {
    // eslint-disable-next-line no-console
    console.warn(
      'Catálogo demo omitido: define S3_ACCESS_KEY/S3_SECRET_KEY (MinIO) para subir imágenes placeholder.',
    );
    return;
  }
  const bucket = S3_BUCKET ?? 'marketplace-dev';
  const s3 = new S3Client({
    region: S3_REGION ?? 'us-east-1',
    ...(S3_ENDPOINT ? { endpoint: S3_ENDPOINT } : {}),
    forcePathStyle: true,
    credentials: { accessKeyId: S3_ACCESS_KEY, secretAccessKey: S3_SECRET_KEY },
  });
  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch {
    await s3.send(new CreateBucketCommand({ Bucket: bucket }));
  }

  // --- Taxonomía ---
  const categorySpecs: { name: string; slug: string; parent?: string; order: number }[] = [
    { name: 'Electrónica', slug: 'electronica', order: 1 },
    { name: 'Audio', slug: 'audio', parent: 'electronica', order: 1 },
    { name: 'Computación', slug: 'computacion', parent: 'electronica', order: 2 },
    { name: 'Moda', slug: 'moda', order: 2 },
    { name: 'Calzado', slug: 'calzado', parent: 'moda', order: 1 },
    { name: 'Hogar', slug: 'hogar', order: 3 },
  ];
  const categoryIds = new Map<string, string>();
  for (const spec of categorySpecs) {
    const row = await prisma.category.upsert({
      where: { slug: spec.slug },
      update: {},
      create: {
        name: spec.name,
        slug: spec.slug,
        sortOrder: spec.order,
        parentId: spec.parent ? categoryIds.get(spec.parent)! : null,
      },
    });
    categoryIds.set(spec.slug, row.id);
  }
  const brandIds = new Map<string, string>();
  for (const [name, slug] of [
    ['Andina Sound (DEV)', 'andina-sound'],
    ['Quilla Tech (DEV)', 'quilla-tech'],
    ['Casa Nativa (DEV)', 'casa-nativa'],
  ] as const) {
    const row = await prisma.brand.upsert({ where: { slug }, update: {}, create: { name, slug } });
    brandIds.set(slug, row.id);
  }

  async function upload(merchantId: string, productId: string, color: [number, number, number]) {
    const body = placeholderPng(color);
    const objectKey = `products/${merchantId}/${productId}/${randomUUID()}.png`;
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: objectKey,
        Body: body,
        ContentType: 'image/png',
      }),
    );
    return {
      objectKey,
      sizeBytes: body.length,
      sha256: createHash('sha256').update(body).digest('hex'),
    };
  }

  async function ensureWarehouse(merchantId: string, name: string) {
    return prisma.warehouse.upsert({
      where: { merchantId_name: { merchantId, name } },
      update: {},
      create: {
        merchantId,
        name,
        ubigeo: '150101',
        addressLine: 'Almacén ficticio de desarrollo, Lima',
      },
    });
  }

  async function createProduct(
    owner: { id: string; name: string },
    spec: SeedProduct,
    status: 'APPROVED' | 'PENDING_REVIEW',
  ) {
    const slug = slugify(spec.name);
    const existing = await prisma.product.findUnique({
      where: { slug },
      include: { variants: true },
    });
    if (existing) return existing;
    const product = await prisma.product.create({
      data: {
        ownerMerchantId: owner.id,
        categoryId: categoryIds.get(spec.category)!,
        brandId: spec.brand ? brandIds.get(spec.brand)! : null,
        name: spec.name,
        slug,
        description: spec.description,
        status,
        submittedAt: new Date(),
        moderatedAt: status === 'APPROVED' ? new Date() : null,
        moderatedById: status === 'APPROVED' ? adminId : null,
        variants: {
          create: spec.variants.map((v) => ({
            variantKey: variantKey(v.attributes),
            attributes: v.attributes,
          })),
        },
      },
      include: { variants: true },
    });
    const file = await upload(owner.id, product.id, spec.color);
    await prisma.mediaAsset.create({
      data: {
        merchantId: owner.id,
        productId: product.id,
        mime: 'image/png',
        position: 0,
        altText: `${spec.name} (imagen de desarrollo)`,
        createdById: adminId,
        ...file,
      },
    });
    return product;
  }

  async function createListing(
    merchantId: string,
    variantId: string,
    sku: string,
    priceMinor: number,
    status: 'ACTIVE' | 'PENDING_REVIEW',
    stock: { warehouseId: string; quantity: number } | null,
  ) {
    const existing = await prisma.listing.findUnique({
      where: { merchantId_sellerSku: { merchantId, sellerSku: sku } },
    });
    if (existing) return existing;
    const listing = await prisma.listing.create({
      data: {
        merchantId,
        variantId,
        sellerSku: sku,
        priceMinor: BigInt(priceMinor),
        status,
        submittedAt: new Date(),
        moderatedAt: status === 'ACTIVE' ? new Date() : null,
        moderatedById: status === 'ACTIVE' ? adminId : null,
      },
    });
    if (stock && stock.quantity > 0) {
      await prisma.inventoryBalance.create({
        data: {
          listingId: listing.id,
          warehouseId: stock.warehouseId,
          onHand: stock.quantity,
          version: 1,
        },
      });
      await prisma.inventoryMovement.create({
        data: {
          listingId: listing.id,
          warehouseId: stock.warehouseId,
          merchantId,
          type: 'RECEIPT',
          quantity: stock.quantity,
          onHandAfter: stock.quantity,
          reason: 'Carga inicial de datos de desarrollo',
          actorId: adminId,
        },
      });
    }
    return listing;
  }

  const platformWh = await ensureWarehouse(merchants.platform.id, 'Almacén Lima (DEV)');
  const andinaWh = await ensureWarehouse(merchants.andina.id, 'Depósito Callao (DEV)');
  const andinaWh2 = await ensureWarehouse(merchants.andina.id, 'Depósito Arequipa (DEV)');

  // --- Catálogo del operador (comercio PLATFORM) ---
  const audifonos = await createProduct(
    merchants.platform,
    {
      name: 'Audífonos Bluetooth Andes',
      description:
        'Audífonos inalámbricos con cancelación de ruido y 30 horas de batería. Producto ficticio de desarrollo.',
      category: 'audio',
      brand: 'andina-sound',
      color: [37, 99, 235],
      variants: [
        { attributes: { color: 'Negro' }, sku: 'AND-BT-NEG', priceMinor: 18990, stock: 25 },
        { attributes: { color: 'Blanco' }, sku: 'AND-BT-BLA', priceMinor: 18990, stock: 3 },
      ],
    },
    'APPROVED',
  );
  for (const [i, v] of audifonos.variants.entries()) {
    const spec = [
      { sku: 'AND-BT-NEG', price: 18990, stock: 25 },
      { sku: 'AND-BT-BLA', price: 18990, stock: 3 },
    ][i]!;
    await createListing(merchants.platform.id, v.id, spec.sku, spec.price, 'ACTIVE', {
      warehouseId: platformWh.id,
      quantity: spec.stock,
    });
  }
  const mochila = await createProduct(
    merchants.platform,
    {
      name: 'Mochila urbana Chaska',
      description:
        'Mochila resistente al agua para laptop de 15 pulgadas. Producto ficticio de desarrollo.',
      category: 'hogar',
      brand: 'casa-nativa',
      color: [120, 53, 15],
      variants: [{ attributes: {}, sku: 'CHA-MOCH', priceMinor: 12900, stock: 40 }],
    },
    'APPROVED',
  );
  await createListing(merchants.platform.id, mochila.variants[0]!.id, 'CHA-MOCH', 12900, 'ACTIVE', {
    warehouseId: platformWh.id,
    quantity: 40,
  });

  // --- Catálogo de Andina Tech (tercero aprobado) ---
  const laptop = await createProduct(
    merchants.andina,
    {
      name: 'Laptop Andes 14 pulgadas',
      description:
        'Laptop liviana de 14 pulgadas, 16 GB de RAM y 512 GB de SSD. Producto ficticio de desarrollo.',
      category: 'computacion',
      brand: 'quilla-tech',
      color: [24, 24, 27],
      variants: [
        { attributes: { memoria: '16 GB' }, sku: 'LAP-AND-16', priceMinor: 249900, stock: 6 },
        { attributes: { memoria: '32 GB' }, sku: 'LAP-AND-32', priceMinor: 319900, stock: 0 },
      ],
    },
    'APPROVED',
  );
  await createListing(
    merchants.andina.id,
    laptop.variants.find((v) => (v.attributes as { memoria: string }).memoria === '16 GB')!.id,
    'LAP-AND-16',
    249900,
    'ACTIVE',
    {
      warehouseId: andinaWh.id,
      quantity: 4,
    },
  );
  // segundo almacén para el mismo SKU: demuestra stock multi-almacén
  const lap16 = await prisma.listing.findUniqueOrThrow({
    where: { merchantId_sellerSku: { merchantId: merchants.andina.id, sellerSku: 'LAP-AND-16' } },
  });
  const hasSecond = await prisma.inventoryBalance.findUnique({
    where: { listingId_warehouseId: { listingId: lap16.id, warehouseId: andinaWh2.id } },
  });
  if (!hasSecond) {
    await prisma.inventoryBalance.create({
      data: { listingId: lap16.id, warehouseId: andinaWh2.id, onHand: 2, version: 1 },
    });
    await prisma.inventoryMovement.create({
      data: {
        listingId: lap16.id,
        warehouseId: andinaWh2.id,
        merchantId: merchants.andina.id,
        type: 'RECEIPT',
        quantity: 2,
        onHandAfter: 2,
        reason: 'Carga inicial de datos de desarrollo',
        actorId: adminId,
      },
    });
  }

  // Oferta de Andina sobre la ficha del operador (ficha compartida) pendiente de moderación.
  await createListing(
    merchants.andina.id,
    audifonos.variants.find((v) => (v.attributes as { color: string }).color === 'Negro')!.id,
    'ANDINA-BT-NEG',
    17990,
    'PENDING_REVIEW',
    { warehouseId: andinaWh.id, quantity: 12 },
  );

  // Ficha nueva propuesta por Andina, pendiente de moderación (para probar la cola del admin).
  await createProduct(
    merchants.andina,
    {
      name: 'Mouse inalámbrico Inti',
      description:
        'Mouse ergonómico inalámbrico con receptor USB. Producto ficticio de desarrollo.',
      category: 'computacion',
      brand: 'quilla-tech',
      color: [250, 204, 21],
      variants: [{ attributes: {}, sku: 'MOU-INTI', priceMinor: 5990, stock: 0 }],
    },
    'PENDING_REVIEW',
  );

  // eslint-disable-next-line no-console
  console.log(
    'Catálogo demo listo: 6 categorías, 3 marcas, 4 fichas y ofertas con stock (datos ficticios).',
  );
}
