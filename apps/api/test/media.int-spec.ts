import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PNG,
  TestClient,
  adminClient,
  approvedProduct,
  approvedSeller,
  makeCategory,
  startTestApp,
  uniqueSlug,
  type Seller,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let ops: TestClient;
let categoryId: string;
let seller: Seller;
let other: Seller;

beforeAll(async () => {
  ctx = await startTestApp();
  ops = await adminClient(ctx, 'OPERATIONS_ADMIN');
  categoryId = await makeCategory(ops, 'Medios');
  seller = await approvedSeller(ctx, ops, uniqueSlug('md-a'));
  other = await approvedSeller(ctx, ops, uniqueSlug('md-b'));
});
afterAll(async () => {
  await ctx.close();
});

/** Ficha con dos variantes (rojo / azul) y dos fotos, ya aprobada. */
async function twoVariantProduct() {
  const created = await seller.client.post(
    '/seller/products',
    {
      name: `Polera ${uniqueSlug('p')}`,
      description: 'Descripción de prueba suficientemente larga.',
      categoryId,
      brandId: null,
    },
    { 'idempotency-key': uniqueSlug('prod') },
  );
  expect(created.status).toBe(201);
  const productId = created.body.id as string;
  const red = (
    await seller.client.post(`/seller/products/${productId}/variants`, {
      attributes: { color: 'rojo' },
    })
  ).body.id as string;
  const blue = (
    await seller.client.post(`/seller/products/${productId}/variants`, {
      attributes: { color: 'azul' },
    })
  ).body.id as string;
  const variants = (await seller.client.get(`/seller/products/${productId}`)).body.variants as {
    id: string;
    attributes: { color: string };
  }[];
  const byColor = (c: string) => variants.find((v) => v.attributes.color === c)!.id;
  void red;
  void blue;
  const m1 = await seller.client.upload(`/seller/products/${productId}/media`, PNG);
  const m2 = await seller.client.upload(`/seller/products/${productId}/media`, PNG);
  expect(m1.status).toBe(201);
  expect(m2.status).toBe(201);
  expect((await seller.client.post(`/seller/products/${productId}/submit`)).status).toBe(200);
  expect((await ops.post(`/admin/catalog/products/${productId}/approve`, {})).status).toBe(200);
  const product = (await seller.client.get(`/seller/products/${productId}`)).body;
  return {
    productId,
    slug: product.slug as string,
    redId: byColor('rojo'),
    blueId: byColor('azul'),
    mediaIds: (product.media as { id: string }[]).map((m) => m.id),
  };
}

describe('imágenes: texto alternativo y fotos por variante', () => {
  it('asigna alt y variante; la ficha pública las expone', async () => {
    const p = await twoVariantProduct();
    const [first, second] = p.mediaIds as [string, string];
    const upd = await seller.client.patch(`/seller/products/${p.productId}/media/${first}`, {
      altText: '  Polera roja de frente  ',
      variantId: p.redId,
    });
    expect(upd.status).toBe(200);
    const m = (
      upd.body.media as { id: string; altText: string | null; variantId: string | null }[]
    ).find((x) => x.id === first)!;
    expect(m).toMatchObject({ altText: 'Polera roja de frente', variantId: p.redId });
    // Vaciar el alt lo deja en null; null en variante = foto general.
    const clear = await seller.client.patch(`/seller/products/${p.productId}/media/${second}`, {
      altText: '',
    });
    expect(
      (clear.body.media as { id: string; altText: string | null }[]).find((x) => x.id === second)!
        .altText,
    ).toBeNull();
    const back = await seller.client.patch(`/seller/products/${p.productId}/media/${first}`, {
      variantId: null,
    });
    expect(
      (back.body.media as { id: string; variantId: string | null }[]).find((x) => x.id === first)!
        .variantId,
    ).toBeNull();
    await seller.client.patch(`/seller/products/${p.productId}/media/${first}`, {
      variantId: p.blueId,
    });
    const pub = await new TestClient(ctx.app, 'storefront').get(`/public/products/${p.slug}`);
    expect(pub.status).toBe(200);
    const media = pub.body.media as {
      id: string;
      variantId: string | null;
      altText: string | null;
    }[];
    expect(media.find((x) => x.id === first)).toMatchObject({
      variantId: p.blueId,
      altText: 'Polera roja de frente',
    });
    expect(media.find((x) => x.id === second)!.variantId).toBeNull();
  });

  it('valida: variante de otro producto, cuerpo vacío, imagen o ficha ajenas', async () => {
    const p = await twoVariantProduct();
    const q = await twoVariantProduct();
    const mediaId = p.mediaIds[0]!;
    const path = `/seller/products/${p.productId}/media/${mediaId}`;
    expect((await seller.client.patch(path, { variantId: q.redId })).status).toBe(404);
    expect((await seller.client.patch(path, {})).status).toBe(400);
    expect((await seller.client.patch(path, { variantId: 'no-es-uuid' })).status).toBe(400);
    expect((await seller.client.patch(path, { altText: 'x'.repeat(161) })).status).toBe(400);
    // La imagen de otro producto del mismo comercio no se edita por la ruta de éste.
    expect(
      (
        await seller.client.patch(`/seller/products/${p.productId}/media/${q.mediaIds[0]}`, {
          altText: 'x',
        })
      ).status,
    ).toBe(404);
    // Otro comercio: 404, sin revelar existencia.
    expect((await other.client.patch(path, { altText: 'robado' })).status).toBe(404);
    expect((await new TestClient(ctx.app, 'seller').patch(path, { altText: 'x' })).status).toBe(
      401,
    );
    // La base impide asignar una variante de otro producto aunque se salte la API.
    await expect(
      ctx.prisma.mediaAsset.update({ where: { id: mediaId }, data: { variantId: q.redId } }),
    ).rejects.toThrow();
    // Y la auditoría registra los cambios válidos, sin el contenido.
    await seller.client.patch(path, { altText: 'Foto frontal' });
    expect(
      await ctx.prisma.auditLog.count({
        where: { action: 'product.media.update', resourceId: mediaId },
      }),
    ).toBe(1);
  });

  it('el id de una variante de otro comercio tampoco sirve (aislamiento entre tiendas)', async () => {
    const mine = await twoVariantProduct();
    const theirs = await approvedProduct(ops, other, categoryId, `Ajeno ${uniqueSlug('p')}`);
    expect(
      (
        await seller.client.patch(`/seller/products/${mine.productId}/media/${mine.mediaIds[0]}`, {
          variantId: theirs.variantId,
        })
      ).status,
    ).toBe(404);
  });
});

describe('entrega de imágenes: caché y ETag', () => {
  it('la imagen pública lleva ETag fuerte por hash, caché larga y responde 304', async () => {
    const p = await twoVariantProduct();
    const id = p.mediaIds[0]!;
    const sf = new TestClient(ctx.app, 'storefront');
    const first = await sf.download(`/public/media/${id}`);
    expect(first.status).toBe(200);
    expect(first.headers['content-type']).toBe('image/png');
    expect(first.headers['x-content-type-options']).toBe('nosniff');
    expect(first.headers['cache-control']).toContain('public');
    expect(first.headers['cache-control']).toContain('max-age=86400');
    const etag = first.headers.etag as string;
    expect(etag).toMatch(/^"[0-9a-f]{64}"$/);
    const cached = await sf.get(`/public/media/${id}`, { 'if-none-match': etag });
    expect(cached.status).toBe(304);
    expect(cached.text ?? '').toBe('');
    const stale = await sf.get(`/public/media/${id}`, { 'if-none-match': '"otro"' });
    expect(stale.status).toBe(200);
  });

  it('una imagen retirada deja de servirse y no se confunde con una ficha no aprobada', async () => {
    const p = await twoVariantProduct();
    const id = p.mediaIds[1]!;
    const sf = new TestClient(ctx.app, 'storefront');
    expect((await sf.download(`/public/media/${id}`)).status).toBe(200);
    expect((await seller.client.delete(`/seller/products/${p.productId}/media/${id}`)).status).toBe(
      200,
    );
    expect((await sf.download(`/public/media/${id}`)).status).toBe(404);
    expect((await sf.get(`/public/media/${id}`, { 'if-none-match': '"x"' })).status).toBe(404);
  });
});

describe('procesamiento de imágenes al subir', () => {
  it('reduce, quita el EXIF y genera miniaturas que se sirven con ?size=', async () => {
    const created = await seller.client.post(
      '/seller/products',
      {
        name: `Foto grande ${uniqueSlug('p')}`,
        description: 'Descripción de prueba suficientemente larga.',
        categoryId,
        brandId: null,
      },
      { 'idempotency-key': uniqueSlug('prod') },
    );
    const productId = created.body.id as string;
    await seller.client.post(`/seller/products/${productId}/variants`, {
      attributes: { talla: 'M' },
    });
    const photo = await sharp({
      create: { width: 3200, height: 2400, channels: 3, background: { r: 30, g: 90, b: 160 } },
    })
      .jpeg()
      .withMetadata({
        exif: { IFD0: { ImageDescription: 'Casa de Rosa, Av. Secreta 123' } },
      })
      .toBuffer();
    expect(photo.toString('latin1')).toContain('Av. Secreta 123');
    const up = await seller.client.upload(
      `/seller/products/${productId}/media`,
      photo,
      'casa.jpg',
      'image/jpeg',
    );
    expect(up.status).toBe(201);
    const media = up.body.media[0] as { id: string; mime: string; sizeBytes: number };
    expect(media.mime).toBe('image/jpeg');
    const row = await ctx.prisma.mediaAsset.findUniqueOrThrow({ where: { id: media.id } });
    expect(row).toMatchObject({ width: 2000, height: 1500 });
    expect(row.thumbKey).toMatch(/\.thumb\.webp$/);
    expect(row.mediumKey).toMatch(/\.medium\.webp$/);
    expect(row.sizeBytes).toBe(media.sizeBytes);

    // Se aprueba para poder verla públicamente.
    expect((await seller.client.post(`/seller/products/${productId}/submit`)).status).toBe(200);
    expect((await ops.post(`/admin/catalog/products/${productId}/approve`, {})).status).toBe(200);
    const sf = new TestClient(ctx.app, 'storefront');
    const full = await sf.download(`/public/media/${media.id}`);
    expect(full.status).toBe(200);
    const fullBuf = full.body as Buffer;
    expect(fullBuf.toString('latin1')).not.toContain('Av. Secreta');
    const fm = await sharp(fullBuf).metadata();
    expect([fm.width, fm.height, fm.exif]).toEqual([2000, 1500, undefined]);

    const thumb = await sf.download(`/public/media/${media.id}?size=thumb`);
    expect(thumb.headers['content-type']).toBe('image/webp');
    expect((await sharp(thumb.body as Buffer).metadata()).width).toBe(320);
    const medium = await sf.download(`/public/media/${media.id}?size=medium`);
    expect((await sharp(medium.body as Buffer).metadata()).width).toBe(800);
    // ETags distintos por tamaño; un tamaño desconocido devuelve la imagen principal.
    expect(new Set([full.headers.etag, thumb.headers.etag, medium.headers.etag]).size).toBe(3);
    const odd = await sf.download(`/public/media/${media.id}?size=gigante`);
    expect(odd.headers['content-type']).toBe('image/jpeg');
    expect(odd.headers.etag).toBe(full.headers.etag);
    // 304 por tamaño.
    expect(
      (
        await sf.get(`/public/media/${media.id}?size=thumb`, {
          'if-none-match': thumb.headers.etag as string,
        })
      ).status,
    ).toBe(304);
    // El panel del vendedor también usa miniaturas.
    const mine = await seller.client.download(`/seller/media/${media.id}?size=thumb`);
    expect(mine.headers['content-type']).toBe('image/webp');
  });

  it('rechaza imágenes dañadas aunque la firma sea válida y no deja objetos huérfanos', async () => {
    const created = await seller.client.post(
      '/seller/products',
      {
        name: `Foto rota ${uniqueSlug('p')}`,
        description: 'Descripción de prueba suficientemente larga.',
        categoryId,
        brandId: null,
      },
      { 'idempotency-key': uniqueSlug('prod') },
    );
    const productId = created.body.id as string;
    const good = await sharp({
      create: { width: 200, height: 200, channels: 3, background: { r: 1, g: 2, b: 3 } },
    })
      .jpeg()
      .toBuffer();
    const corrupt = Buffer.concat([good.subarray(0, 40), Buffer.alloc(300, 7)]);
    const res = await seller.client.upload(
      `/seller/products/${productId}/media`,
      corrupt,
      'rota.jpg',
      'image/jpeg',
    );
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('UPLOAD_INVALID');
    expect(await ctx.prisma.mediaAsset.count({ where: { productId } })).toBe(0);
  });
});
