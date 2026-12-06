import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PNG,
  TestClient,
  activeListing,
  addStock,
  adminClient,
  approvedProduct,
  approvedSeller,
  makeCategory,
  makeListing,
  makeWarehouse,
  onboardToSubmit,
  registerVerified,
  login,
  startTestApp,
  uniqueEmail,
  uniqueSlug,
  type Seller,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let ops: TestClient;
let storefront: TestClient;
let categoryId: string;
let sellerA: Seller;
let sellerB: Seller;

beforeAll(async () => {
  ctx = await startTestApp();
  ops = await adminClient(ctx, 'OPERATIONS_ADMIN');
  storefront = new TestClient(ctx.app, 'storefront');
  categoryId = await makeCategory(ops, 'Calzado');
  sellerA = await approvedSeller(ctx, ops, 'tienda-a');
  sellerB = await approvedSeller(ctx, ops, 'tienda-b');
});
afterAll(async () => {
  await ctx.close();
});

const productBody = (name: string) => ({
  name,
  description: 'Descripción de prueba suficientemente larga.',
  categoryId,
  brandId: null,
});

describe('taxonomía (categorías y marcas)', () => {
  it('impide ciclos y limita la profundidad del árbol', async () => {
    const a = await makeCategory(ops, 'Nivel 1');
    const b = await makeCategory(ops, 'Nivel 2', a);
    const c = await makeCategory(ops, 'Nivel 3', b);
    // ciclo: el padre de "a" no puede ser su descendiente "c"
    const cycle = await ops.patch(`/admin/catalog/categories/${a}`, { parentId: c });
    expect(cycle.status).toBe(409);
    expect(cycle.body.error.code).toBe('CATEGORY_CYCLE');
    // ni su propio padre
    expect((await ops.patch(`/admin/catalog/categories/${a}`, { parentId: a })).status).toBe(409);
    // profundidad máxima = 3 niveles
    const tooDeep = await ops.post('/admin/catalog/categories', {
      name: 'Nivel 4',
      slug: uniqueSlug('deep'),
      parentId: c,
    });
    expect(tooDeep.status).toBe(400);
  });

  it('slug repetido -> 409; marca con productos no se elimina', async () => {
    const slug = uniqueSlug('dup');
    expect((await ops.post('/admin/catalog/categories', { name: 'Uno', slug })).status).toBe(201);
    const dup = await ops.post('/admin/catalog/categories', { name: 'Dos', slug });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('SLUG_TAKEN');

    const brand = await ops.post('/admin/catalog/brands', {
      name: 'Marca Uno',
      slug: uniqueSlug('marca'),
    });
    expect(brand.status).toBe(201);
    // el nombre de marca es único sin distinguir mayúsculas
    expect(
      (await ops.post('/admin/catalog/brands', { name: 'MARCA UNO', slug: uniqueSlug('m2') }))
        .status,
    ).toBe(409);

    const withBrand = await sellerA.client.post('/seller/products', {
      ...productBody('Con marca'),
      brandId: brand.body.id,
    });
    expect(withBrand.status).toBe(201);
    const del = await ops.delete(`/admin/catalog/brands/${brand.body.id}`);
    expect(del.status).toBe(409);
    expect(del.body.error.code).toBe('IN_USE');
  });

  it('solo CATALOG_MANAGE crea categorías: un rol de solo lectura recibe 403', async () => {
    const ro = await adminClient(ctx, 'READ_ONLY');
    expect((await ro.get('/admin/catalog/categories')).status).toBe(200);
    expect(
      (await ro.post('/admin/catalog/categories', { name: 'X', slug: uniqueSlug('x') })).status,
    ).toBe(403);
  });
});

describe('fichas de producto del vendedor', () => {
  it('un comercio aún en revisión NO puede crear fichas ni ofertas', async () => {
    const email = uniqueEmail('pendiente');
    await registerVerified(ctx, email, 'SELLER');
    const client = await login(ctx, email, 'SELLER');
    await onboardToSubmit(client, uniqueSlug('pend'));
    await client.post('/seller/merchants/current/submit');
    const res = await client.post('/seller/products', productBody('No debería'));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('MERCHANT_NOT_APPROVED');
  });

  it('crear es idempotente con la misma Idempotency-Key (no duplica la ficha)', async () => {
    const key = uniqueSlug('idem');
    const first = await sellerA.client.post('/seller/products', productBody('Idempotente'), {
      'idempotency-key': key,
    });
    const second = await sellerA.client.post('/seller/products', productBody('Idempotente'), {
      'idempotency-key': key,
    });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.id).toBe(first.body.id);
    expect(await ctx.prisma.product.count({ where: { idempotencyKey: key } })).toBe(1);
  });

  it('variantes: la misma combinación de atributos no se repite', async () => {
    const p = await sellerA.client.post('/seller/products', productBody('Con variantes'));
    const id = p.body.id as string;
    expect(
      (
        await sellerA.client.post(`/seller/products/${id}/variants`, {
          attributes: { talla: 'M', color: 'Rojo' },
        })
      ).status,
    ).toBe(201);
    // mismo conjunto en otro orden y con otras mayúsculas
    const dup = await sellerA.client.post(`/seller/products/${id}/variants`, {
      attributes: { Color: 'rojo', TALLA: 'm' },
    });
    expect(dup.status).toBe(409);
  });

  it('imágenes: valida la firma real del archivo, no el Content-Type declarado', async () => {
    const p = await sellerA.client.post('/seller/products', productBody('Con imágenes'));
    const id = p.body.id as string;
    const fake = await sellerA.client.upload(
      `/seller/products/${id}/media`,
      Buffer.from('<script>alert(1)</script>'),
      'foto.png',
      'image/png',
    );
    expect(fake.status).toBe(400);
    expect(fake.body.error.code).toBe('UPLOAD_INVALID');
    const svg = await sellerA.client.upload(
      `/seller/products/${id}/media`,
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
      'a.svg',
      'image/svg+xml',
    );
    expect(svg.status).toBe(400);
    const ok = await sellerA.client.upload(`/seller/products/${id}/media`, PNG);
    expect(ok.status).toBe(201);
    expect(ok.body.media).toHaveLength(1);
    // la imagen se puede leer de vuelta (almacenamiento S3 real) como PNG íntegro
    const img = await sellerA.client.download(`/seller/media/${ok.body.media[0].id}`);
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['x-content-type-options']).toBe('nosniff');
    // El servidor normaliza la imagen (la reencodifica sin metadatos): sigue siendo un PNG válido, no idéntico byte a byte.
    expect(
      Buffer.from(img.body as Buffer)
        .subarray(0, 8)
        .equals(PNG.subarray(0, 8)),
    ).toBe(true);
  });

  it('no se envía a moderación sin imagen ni variante; luego admin aprueba y el vendedor ve el estado', async () => {
    const p = await sellerA.client.post('/seller/products', productBody('Moderación'));
    const id = p.body.id as string;
    const early = await sellerA.client.post(`/seller/products/${id}/submit`);
    expect(early.status).toBe(400);
    await sellerA.client.post(`/seller/products/${id}/variants`, { attributes: {} });
    await sellerA.client.upload(`/seller/products/${id}/media`, PNG);
    const sent = await sellerA.client.post(`/seller/products/${id}/submit`);
    expect(sent.body.status).toBe('PENDING_REVIEW');
    // reenviar es idempotente
    expect((await sellerA.client.post(`/seller/products/${id}/submit`)).body.status).toBe(
      'PENDING_REVIEW',
    );

    // rechazo exige motivo y lo ve el vendedor
    expect((await ops.post(`/admin/catalog/products/${id}/reject`, {})).status).toBe(400);
    const rej = await ops.post(`/admin/catalog/products/${id}/reject`, {
      reason: 'Imagen con marca de agua',
    });
    expect(rej.body.status).toBe('REJECTED');
    const seen = await sellerA.client.get(`/seller/products/${id}`);
    expect(seen.body).toMatchObject({
      status: 'REJECTED',
      statusReason: 'Imagen con marca de agua',
    });
    // correo al propietario: queda en el outbox (la entrega la hace el worker)
    expect(
      await ctx.prisma.outboxEvent.count({
        where: { eventType: 'ProductRejected', aggregateId: id },
      }),
    ).toBe(1);

    // corrige, reenvía y se aprueba
    expect((await sellerA.client.post(`/seller/products/${id}/submit`)).body.status).toBe(
      'PENDING_REVIEW',
    );
    const ap = await ops.post(`/admin/catalog/products/${id}/approve`, {});
    expect(ap.body.status).toBe('APPROVED');
    expect(
      await ctx.prisma.auditLog.count({ where: { action: 'product.approve', resourceId: id } }),
    ).toBe(1);
  });

  it('editar contenido de una ficha aprobada la devuelve a moderación; versión vieja -> 409', async () => {
    const item = await approvedProduct(ops, sellerA, categoryId, 'Editable');
    const current = await sellerA.client.get(`/seller/products/${item.productId}`);
    expect(current.body.status).toBe('APPROVED');
    const edited = await sellerA.client.patch(`/seller/products/${item.productId}`, {
      description: 'Una descripción nueva y más completa.',
      version: current.body.version,
    });
    expect(edited.status).toBe(200);
    expect(edited.body.status).toBe('PENDING_REVIEW');
    // la ficha ya no es pública mientras se re-modera
    expect((await storefront.get(`/public/products/${item.slug}`)).status).toBe(404);
    // versión desactualizada
    const stale = await sellerA.client.patch(`/seller/products/${item.productId}`, {
      name: 'Otro nombre',
      version: current.body.version,
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
  });

  it('un vendedor NO puede ver, editar ni subir imágenes a la ficha (no aprobada) de otro', async () => {
    const p = await sellerA.client.post('/seller/products', productBody('Borrador privado'));
    const id = p.body.id as string;
    expect((await sellerB.client.get(`/seller/products/${id}`)).status).toBe(404);
    expect(
      (await sellerB.client.patch(`/seller/products/${id}`, { name: 'Robada', version: 1 })).status,
    ).toBe(404);
    expect((await sellerB.client.upload(`/seller/products/${id}/media`, PNG)).status).toBe(404);
    expect(
      (await sellerB.client.post(`/seller/products/${id}/variants`, { attributes: {} })).status,
    ).toBe(404);
    expect((await sellerB.client.post(`/seller/products/${id}/submit`)).status).toBe(404);
  });

  it('sobre una ficha APROBADA ajena el vendedor puede ofertar, pero nunca modificarla', async () => {
    const item = await approvedProduct(ops, sellerA, categoryId, 'Ficha compartida');
    const view = await sellerB.client.get(`/seller/products/${item.productId}`);
    expect(view.status).toBe(200);
    expect(view.body.editable).toBe(false);
    expect(
      (
        await sellerB.client.patch(`/seller/products/${item.productId}`, {
          name: 'Pisada',
          version: view.body.version,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await sellerB.client.post(`/seller/products/${item.productId}/variants`, {
          attributes: { x: 'y' },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await sellerB.client.delete(
          `/seller/products/${item.productId}/media/${view.body.media[0].id}`,
        )
      ).status,
    ).toBe(404);
    // en cambio sí puede crear SU oferta sobre la variante
    expect(await makeListing(sellerB, item.variantId)).toBeTruthy();
  });
});

describe('archivar y eliminar fichas', () => {
  it('una ficha sin ofertas se elimina de verdad; la de otro comercio responde 404', async () => {
    const p = await sellerA.client.post('/seller/products', productBody('Borrador desechable'));
    const id = p.body.id as string;
    await sellerA.client.post(`/seller/products/${id}/variants`, { attributes: { talla: 'S' } });
    expect((await sellerB.client.delete(`/seller/products/${id}`)).status).toBe(404);
    expect((await sellerA.client.delete(`/seller/products/${id}`)).status).toBe(204);
    expect((await sellerA.client.get(`/seller/products/${id}`)).status).toBe(404);
  });

  it('con ofertas NO se elimina (409 IN_USE) pero sí se archiva, y queda oculta y sin cambios', async () => {
    const item = await approvedProduct(ops, sellerA, categoryId, 'Con historial');
    await makeListing(sellerA, item.variantId);
    const del = await sellerA.client.delete(`/seller/products/${item.productId}`);
    expect(del.status).toBe(409);
    expect(del.body.error.code).toBe('IN_USE');

    const archived = await sellerA.client.post(`/seller/products/${item.productId}/archive`, {});
    expect(archived.status).toBe(200);
    expect(archived.body.status).toBe('ARCHIVED');
    // idempotente
    expect(
      (await sellerA.client.post(`/seller/products/${item.productId}/archive`, {})).status,
    ).toBe(200);
    // ya no admite cambios
    expect(
      (
        await sellerA.client.patch(`/seller/products/${item.productId}`, {
          name: 'Nuevo nombre',
          version: archived.body.version,
        })
      ).status,
    ).toBe(409);
  });

  it('no se retira una ficha que otro comercio ya vende con su propia oferta', async () => {
    const item = await approvedProduct(ops, sellerA, categoryId, 'Compartida y vendida');
    await makeListing(sellerB, item.variantId);
    const res = await sellerA.client.post(`/seller/products/${item.productId}/archive`, {});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('IN_USE');
  });
});

describe('ofertas (Listing)', () => {
  it('sellerSku único por comercio (pero reutilizable entre comercios); una oferta por variante', async () => {
    const item = await approvedProduct(ops, sellerA, categoryId, 'Oferta única');
    const item2 = await approvedProduct(ops, sellerA, categoryId, 'Otra ficha');
    await makeListing(sellerA, item.variantId, 'SKU-DUP');
    const dupSku = await sellerA.client.post('/seller/listings', {
      variantId: item2.variantId,
      sellerSku: 'SKU-DUP',
      priceMinor: '1000',
    });
    expect(dupSku.status).toBe(409);
    expect(dupSku.body.error.code).toBe('SKU_TAKEN');
    // el mismo SKU en otro comercio es válido
    expect(await makeListing(sellerB, item.variantId, 'SKU-DUP')).toBeTruthy();
    // dos ofertas del mismo comercio para la misma variante: no
    const twice = await sellerA.client.post('/seller/listings', {
      variantId: item.variantId,
      sellerSku: 'OTRO-SKU',
      priceMinor: '1000',
    });
    expect(twice.status).toBe(409);
  });

  it('valida precios: cero, negativo, decimales y sobre el máximo se rechazan', async () => {
    const item = await approvedProduct(ops, sellerA, categoryId, 'Precios');
    for (const bad of ['0', '-5', '12.5', 'abc', '100000001', '']) {
      const res = await sellerA.client.post('/seller/listings', {
        variantId: item.variantId,
        sellerSku: uniqueSlug('P'),
        priceMinor: bad,
      });
      expect(res.status, `precio "${bad}"`).toBe(400);
    }
    // El dinero se guarda como BigInt en céntimos y se devuelve como string
    const ok = await sellerA.client.post('/seller/listings', {
      variantId: item.variantId,
      sellerSku: uniqueSlug('P'),
      priceMinor: '100000000',
    });
    expect(ok.status).toBe(201);
    expect(ok.body.priceMinor).toBe('100000000');
  });

  it('un vendedor NO puede ver ni modificar las ofertas de otro (404, nunca 403)', async () => {
    const item = await approvedProduct(ops, sellerA, categoryId, 'Aislada');
    const listingId = await makeListing(sellerA, item.variantId);
    expect((await sellerB.client.get(`/seller/listings/${listingId}`)).status).toBe(404);
    expect(
      (await sellerB.client.patch(`/seller/listings/${listingId}`, { priceMinor: '1', version: 1 }))
        .status,
    ).toBe(404);
    expect((await sellerB.client.post(`/seller/listings/${listingId}/submit`)).status).toBe(404);
    expect((await sellerB.client.post(`/seller/listings/${listingId}/pause`)).status).toBe(404);
    const mine = await sellerB.client.get('/seller/listings');
    expect(mine.body.data.map((l: { id: string }) => l.id)).not.toContain(listingId);
  });

  it('el administrador no puede aprobar una oferta si la ficha no está aprobada', async () => {
    const p = await sellerA.client.post('/seller/products', productBody('Ficha sin aprobar'));
    const id = p.body.id as string;
    const v = await sellerA.client.post(`/seller/products/${id}/variants`, { attributes: {} });
    await sellerA.client.upload(`/seller/products/${id}/media`, PNG);
    await sellerA.client.post(`/seller/products/${id}/submit`);
    const listingId = await makeListing(sellerA, v.body.variants[0].id);
    expect((await sellerA.client.post(`/seller/listings/${listingId}/submit`)).status).toBe(200);
    const early = await ops.post(`/admin/catalog/listings/${listingId}/approve`, {});
    expect(early.status).toBe(409);
    await ops.post(`/admin/catalog/products/${id}/approve`, {});
    expect((await ops.post(`/admin/catalog/listings/${listingId}/approve`, {})).body.status).toBe(
      'ACTIVE',
    );
  });

  it('pausa del vendedor es reversible; pausa del admin NO la reanuda el vendedor', async () => {
    const item = await approvedProduct(ops, sellerA, categoryId, 'Pausas');
    const { listingId } = await activeListing(ops, sellerA, item);
    const paused = await sellerA.client.post(`/seller/listings/${listingId}/pause`);
    expect(paused.body.status).toBe('PAUSED');
    expect((await sellerA.client.post(`/seller/listings/${listingId}/resume`)).body.status).toBe(
      'ACTIVE',
    );

    expect((await ops.post(`/admin/catalog/listings/${listingId}/pause`, {})).status).toBe(400); // motivo obligatorio
    const byAdmin = await ops.post(`/admin/catalog/listings/${listingId}/pause`, {
      reason: 'Revisión de precio',
    });
    expect(byAdmin.body).toMatchObject({ status: 'PAUSED', pausedByAdmin: true });
    expect((await sellerA.client.post(`/seller/listings/${listingId}/resume`)).status).toBe(403);
    expect((await ops.post(`/admin/catalog/listings/${listingId}/resume`, {})).body.status).toBe(
      'ACTIVE',
    );
  });

  it('cambiar el precio no re-modera y queda auditado con el valor anterior', async () => {
    const item = await approvedProduct(ops, sellerA, categoryId, 'Cambio de precio');
    const { listingId } = await activeListing(ops, sellerA, item, { priceMinor: '5000' });
    const before = await sellerA.client.get(`/seller/listings/${listingId}`);
    const upd = await sellerA.client.patch(`/seller/listings/${listingId}`, {
      priceMinor: '6000',
      version: before.body.version,
    });
    expect(upd.body).toMatchObject({ priceMinor: '6000', status: 'ACTIVE' });
    const audit = await ctx.prisma.auditLog.findFirstOrThrow({
      where: { action: 'listing.update', resourceId: listingId },
    });
    expect(audit.metadata).toMatchObject({ fromPriceMinor: '5000', toPriceMinor: '6000' });
  });
});

describe('visibilidad pública (tienda)', () => {
  let visible: { slug: string; listingId: string; warehouseId: string; name: string };

  beforeAll(async () => {
    const name = `Visible ${uniqueSlug('v')}`;
    const item = await approvedProduct(ops, sellerA, categoryId, name);
    const { listingId, warehouseId } = await activeListing(ops, sellerA, item, {
      priceMinor: '12345',
      stock: 8,
    });
    visible = { slug: item.slug, listingId, warehouseId, name };
  });

  const inCatalog = async (slug: string) => {
    const res = await storefront.get('/public/products?pageSize=48');
    return (res.body.data as { slug: string }[]).some((p) => p.slug === slug);
  };

  it('una oferta activa, aprobada y con stock aparece con precio mínimo y sin datos internos', async () => {
    expect(await inCatalog(visible.slug)).toBe(true);
    const detail = await storefront.get(`/public/products/${visible.slug}`);
    expect(detail.status).toBe(200);
    const offer = detail.body.variants[0].offers[0];
    expect(offer).toMatchObject({
      priceMinor: '12345',
      currency: 'PEN',
      availability: 'IN_STOCK',
      availableQty: null,
    });
    // no se filtran SKU ni stock exacto ni identificadores internos del comercio
    expect(JSON.stringify(detail.body)).not.toMatch(/sellerSku|onHand|reserved|merchantId/);
    // la imagen de una ficha aprobada es pública
    const img = await storefront.download(`/public/media/${detail.body.media[0].id}`);
    expect(img.status).toBe(200);
    expect(img.headers['cache-control']).toContain('public');
  });

  it('con pocas unidades muestra "últimas unidades" y la cantidad exacta; sin stock desaparece', async () => {
    const item = await approvedProduct(ops, sellerA, categoryId, `Pocas ${uniqueSlug('p')}`);
    const { listingId, warehouseId } = await activeListing(ops, sellerA, item, { stock: 3 });
    const low = await storefront.get(`/public/products/${item.slug}`);
    expect(low.body.variants[0].offers[0]).toMatchObject({
      availability: 'LOW_STOCK',
      availableQty: 3,
    });
    // se agotan: baja a 0 con un ajuste y deja de ser comprable
    const out = await sellerA.client.post('/seller/inventory/adjust', {
      listingId,
      warehouseId,
      type: 'ADJUSTMENT',
      quantity: -3,
      reason: 'Se agotó',
    });
    expect(out.status).toBe(200);
    expect(await inCatalog(item.slug)).toBe(false);
    expect((await storefront.get(`/public/products/${item.slug}`)).body.variants[0].offers).toEqual(
      [],
    );
  });

  it('una oferta sin aprobar, pausada o de comercio suspendido NO se muestra', async () => {
    const item = await approvedProduct(ops, sellerB, categoryId, `Ocultable ${uniqueSlug('o')}`);
    // oferta en borrador con stock: no visible
    const draftId = await makeListing(sellerB, item.variantId);
    const wh = await makeWarehouse(sellerB, uniqueSlug('Alm'));
    await addStock(sellerB, draftId, wh, 5);
    expect(await inCatalog(item.slug)).toBe(false);
    // enviada pero sin aprobar: no visible
    await sellerB.client.post(`/seller/listings/${draftId}/submit`);
    expect(await inCatalog(item.slug)).toBe(false);
    // aprobada: visible
    await ops.post(`/admin/catalog/listings/${draftId}/approve`, {});
    expect(await inCatalog(item.slug)).toBe(true);
    // pausada: oculta
    await sellerB.client.post(`/seller/listings/${draftId}/pause`);
    expect(await inCatalog(item.slug)).toBe(false);
    await sellerB.client.post(`/seller/listings/${draftId}/resume`);
    expect(await inCatalog(item.slug)).toBe(true);
    // comercio suspendido: oculta, y al reactivar vuelve (el histórico se conserva)
    expect(
      (
        await ops.post(`/admin/merchants/${sellerB.merchantId}/suspend`, {
          reason: 'Revisión de calidad',
        })
      ).status,
    ).toBe(200);
    expect(await inCatalog(item.slug)).toBe(false);
    // suspendido: no puede crear nuevas publicaciones, pero sí operar stock
    expect(
      (await sellerB.client.post('/seller/products', productBody('Nueva suspendida'))).status,
    ).toBe(409);
    expect(
      (
        await sellerB.client.post('/seller/inventory/adjust', {
          listingId: draftId,
          warehouseId: wh,
          type: 'RECEIPT',
          quantity: 1,
        })
      ).status,
    ).toBe(200);
    await ops.post(`/admin/merchants/${sellerB.merchantId}/reactivate`, { reason: 'Corregido' });
    expect(await inCatalog(item.slug)).toBe(true);
  });

  it('las imágenes de una ficha NO aprobada no son públicas', async () => {
    const p = await sellerA.client.post('/seller/products', productBody('Imagen privada'));
    const up = await sellerA.client.upload(`/seller/products/${p.body.id}/media`, PNG);
    const mediaId = up.body.media[0].id as string;
    expect((await storefront.get(`/public/media/${mediaId}`)).status).toBe(404);
    expect((await storefront.get(`/public/products/${p.body.slug}`)).status).toBe(404);
  });

  it('filtra por búsqueda, categoría, precio y marca; pagina en servidor; ordena por precio', async () => {
    const cat = await makeCategory(ops, 'Filtros');
    const brand = (
      await ops.post('/admin/catalog/brands', {
        name: `Marca ${uniqueSlug('b')}`,
        slug: uniqueSlug('mk'),
      })
    ).body;
    const mk = async (name: string, price: string, brandId: string | null) => {
      const created = await sellerA.client.post('/seller/products', {
        name,
        description: 'Descripción de prueba larga.',
        categoryId: cat,
        brandId,
      });
      const id = created.body.id as string;
      const v = await sellerA.client.post(`/seller/products/${id}/variants`, { attributes: {} });
      await sellerA.client.upload(`/seller/products/${id}/media`, PNG);
      await sellerA.client.post(`/seller/products/${id}/submit`);
      await ops.post(`/admin/catalog/products/${id}/approve`, {});
      await activeListing(
        ops,
        sellerA,
        { productId: id, variantId: v.body.variants[0].id, slug: created.body.slug },
        { priceMinor: price },
      );
      return created.body.slug as string;
    };
    const barato = await mk('Lámpara económica filtros', '2000', null);
    const caro = await mk('Lámpara premium filtros', '90000', brand.id);

    const byCat = await storefront.get(
      `/public/products?category=${(await ctx.prisma.category.findUniqueOrThrow({ where: { id: cat } })).slug}`,
    );
    expect(byCat.body.meta.total).toBe(2);
    const asc = await storefront.get(`/public/products?q=filtros&sort=price_asc`);
    expect(asc.body.data.map((p: { slug: string }) => p.slug)).toEqual([barato, caro]);
    const desc = await storefront.get(`/public/products?q=filtros&sort=price_desc`);
    expect(desc.body.data.map((p: { slug: string }) => p.slug)).toEqual([caro, barato]);
    const range = await storefront.get(`/public/products?q=filtros&minPrice=100&maxPrice=1000`);
    expect(range.body.data.map((p: { slug: string }) => p.slug)).toEqual([caro]);
    const byBrand = await storefront.get(`/public/products?brand=${brand.slug}`);
    expect(byBrand.body.data.map((p: { slug: string }) => p.slug)).toEqual([caro]);
    const paged = await storefront.get(
      `/public/products?category=${(await ctx.prisma.category.findUniqueOrThrow({ where: { id: cat } })).slug}&pageSize=1&page=2`,
    );
    expect(paged.body.meta).toMatchObject({ page: 2, pageSize: 1, total: 2, totalPages: 2 });
    expect(paged.body.data).toHaveLength(1);
    // un término con comodines no debe comportarse como patrón
    const wild = await storefront.get('/public/products?q=%25%25');
    expect(wild.body.data).toEqual([]);
    // filtros inválidos -> 400
    expect((await storefront.get('/public/products?pageSize=999')).status).toBe(400);
  });

  it('el árbol público de categorías cuenta solo productos visibles', async () => {
    const tree = await storefront.get('/public/categories');
    const flat = (
      nodes: { id: string; visibleProducts: number; children: unknown[] }[],
    ): { id: string; visibleProducts: number }[] =>
      nodes.flatMap((n) => [n, ...flat(n.children as never)]);
    const cat = flat(tree.body).find((n) => n.id === categoryId);
    expect(cat!.visibleProducts).toBeGreaterThan(0);
  });
});

describe('permisos de moderación', () => {
  it('solo-lectura lista pero no modera; CATALOG_MODERATOR sí; ficha inexistente -> 404', async () => {
    const p = await sellerA.client.post('/seller/products', productBody('Para moderar'));
    const id = p.body.id as string;
    await sellerA.client.post(`/seller/products/${id}/variants`, { attributes: {} });
    await sellerA.client.upload(`/seller/products/${id}/media`, PNG);
    await sellerA.client.post(`/seller/products/${id}/submit`);

    const ro = await adminClient(ctx, 'READ_ONLY');
    expect((await ro.get('/admin/catalog/products?status=PENDING_REVIEW')).status).toBe(200);
    expect((await ro.post(`/admin/catalog/products/${id}/approve`, {})).status).toBe(403);
    expect((await ro.post(`/admin/catalog/listings/${id}/approve`, {})).status).toBe(403);

    // un vendedor ni siquiera entra a las rutas admin
    expect((await sellerA.client.get('/admin/catalog/products')).status).toBeGreaterThanOrEqual(
      401,
    );

    const mod = await adminClient(ctx, 'CATALOG_MODERATOR');
    expect((await mod.post(`/admin/catalog/products/${id}/approve`, {})).body.status).toBe(
      'APPROVED',
    );
    expect(
      (await mod.post('/admin/catalog/products/00000000-0000-4000-8000-000000000000/approve', {}))
        .status,
    ).toBe(404);
    // moderador no gestiona comercios
    expect(
      (
        await mod.post(`/admin/merchants/${sellerA.merchantId}/suspend`, {
          reason: 'Prueba permisos',
        })
      ).status,
    ).toBe(403);
  });
});
