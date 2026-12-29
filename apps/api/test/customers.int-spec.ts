import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PASSWORD,
  TestClient,
  adminClient,
  makeCategory,
  startTestApp,
  uniqueEmail,
  uniqueSlug,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let ops: TestClient;

beforeAll(async () => {
  ctx = await startTestApp({
    SALES_MODE: 'catalog',
    CATALOG_MODERATION: 'off',
    SELLER_SIGNUP: 'invite',
    PLATFORM_WHATSAPP: '51999000111',
  });
  ops = await adminClient(ctx, 'OPERATIONS_ADMIN');
});
afterAll(async () => {
  await ctx.close();
});

const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;

/** Negocio aprobado con su titular ya dentro del panel. */
async function business() {
  const res = await ops.post('/admin/merchants', {
    name: `Negocio ${uniqueSlug('c')}`,
    ownerName: 'Rosa Quispe',
    ownerEmail: uniqueEmail('owner'),
    contactPhone: '+51 999 111 222',
  });
  expect(res.status).toBe(201);
  const client = new TestClient(ctx.app, 'seller');
  const done = await client.post('/auth/account/setup', {
    token: tokenOf(res.body.setupUrl),
    password: PASSWORD,
    acceptTerms: true,
  });
  expect(done.status).toBe(200);
  return { client, slug: res.body.slug as string };
}

const visitor = () => new TestClient(ctx.app, 'storefront');

describe('clientes del negocio', () => {
  it('el negocio registra clientes a mano; el teléfono se normaliza y no se duplica', async () => {
    const { client } = await business();
    const created = await client.post('/seller/customers', {
      name: 'Ana Torres',
      phone: '+51 987 654 321',
      notes: 'Prefiere llamadas por la tarde',
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      name: 'Ana Torres',
      phone: '51987654321',
      email: null,
      source: 'MANUAL',
      archived: false,
      inquiryCount: 0,
    });

    // El mismo teléfono escrito de otra forma es el mismo cliente.
    const dup = await client.post('/seller/customers', { name: 'Otra Ana', phone: '987654321' });
    expect(dup.status).toBe(409);

    // Correo repetido (sin distinguir mayúsculas).
    await client.post('/seller/customers', { name: 'Luis', email: 'Luis@Ejemplo.com' });
    const dupMail = await client.post('/seller/customers', {
      name: 'Luis dos',
      email: 'luis@ejemplo.com',
    });
    expect(dupMail.status).toBe(409);

    const list = await client.get('/seller/customers');
    expect(list.status).toBe(200);
    expect(list.body.data.map((c: { name: string }) => c.name).sort()).toEqual([
      'Ana Torres',
      'Luis',
    ]);
    expect(list.body.totals).toEqual({ active: 2, archived: 0, fromStore: 0 });
  });

  it('exige teléfono o correo y valida los datos', async () => {
    const { client } = await business();
    const onlyName = await client.post('/seller/customers', { name: 'Sin contacto' });
    expect(onlyName.status).toBe(400);
    const badPhone = await client.post('/seller/customers', { name: 'Mal', phone: '12' });
    expect(badPhone.status).toBe(400);
    const badMail = await client.post('/seller/customers', { name: 'Mal', email: 'no-es-correo' });
    expect(badMail.status).toBe(400);

    const ok = await client.post('/seller/customers', { name: 'Solo correo', email: 'a@b.pe' });
    expect(ok.status).toBe(201);
    // Quitar el único dato de contacto no está permitido.
    const strip = await client.patch(`/seller/customers/${ok.body.id}`, { email: '' });
    expect(strip.status).toBe(400);
  });

  it('guarda un documento opcional, lo valida según el tipo y permite buscarlo y quitarlo', async () => {
    const { client } = await business();
    const base = { name: 'Carla Ruiz', phone: '987222333' };
    const shortDni = await client.post('/seller/customers', {
      ...base,
      documentType: 'DNI',
      documentNumber: '1234',
    });
    expect(shortDni.status).toBe(400);
    const noType = await client.post('/seller/customers', {
      ...base,
      documentNumber: '12345678',
    });
    expect(noType.status).toBe(400);

    // Elegir un tipo sin número equivale a no tener documento.
    const created = await client.post('/seller/customers', {
      ...base,
      documentType: 'DNI',
      documentNumber: '',
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ documentType: null, documentNumber: null });

    const url = `/seller/customers/${created.body.id}`;
    const saved = await client.patch(url, { documentType: 'DNI', documentNumber: '45678912' });
    expect(saved.body).toMatchObject({ documentType: 'DNI', documentNumber: '45678912' });
    expect((await client.get('/seller/customers?q=45678912')).body.data).toHaveLength(1);
    // Cambiar solo el tipo vuelve a validar el número guardado.
    expect((await client.patch(url, { documentType: 'RUC' })).status).toBe(400);
    // Editar otra cosa no toca el documento; vaciar el número lo quita.
    expect((await client.patch(url, { notes: 'x' })).body.documentNumber).toBe('45678912');
    const cleared = await client.patch(url, { documentType: '', documentNumber: '' });
    expect(cleared.body).toMatchObject({ documentType: null, documentNumber: null });
  });

  it('edita y archiva sin borrar; el archivado sale de la lista normal', async () => {
    const { client } = await business();
    const c = (await client.post('/seller/customers', { name: 'Pedro', phone: '988111222' })).body;
    const edited = await client.patch(`/seller/customers/${c.id}`, {
      name: 'Pedro Ríos',
      notes: 'Cliente frecuente',
    });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ name: 'Pedro Ríos', notes: 'Cliente frecuente' });

    const archived = await client.patch(`/seller/customers/${c.id}`, { archived: true });
    expect(archived.body.archived).toBe(true);
    expect((await client.get('/seller/customers')).body.data).toHaveLength(0);
    const onlyArchived = await client.get('/seller/customers?archived=true');
    expect(onlyArchived.body.data).toHaveLength(1);
    expect(onlyArchived.body.totals).toMatchObject({ active: 0, archived: 1 });

    const restored = await client.patch(`/seller/customers/${c.id}`, { archived: false });
    expect(restored.body.archived).toBe(false);
  });

  it('busca por nombre, teléfono o correo', async () => {
    const { client } = await business();
    await client.post('/seller/customers', { name: 'María Quispe', phone: '987000111' });
    await client.post('/seller/customers', { name: 'Juan Perez', email: 'juan@tienda.pe' });
    const byName = await client.get('/seller/customers?q=quispe');
    expect(byName.body.data.map((c: { name: string }) => c.name)).toEqual(['María Quispe']);
    const byPhone = await client.get('/seller/customers?q=987000');
    expect(byPhone.body.data).toHaveLength(1);
    const byMail = await client.get('/seller/customers?q=tienda.pe');
    expect(byMail.body.data.map((c: { name: string }) => c.name)).toEqual(['Juan Perez']);
  });

  it('cada negocio ve solo sus clientes (sin fugas entre comercios)', async () => {
    const a = await business();
    const b = await business();
    const mine = (await a.client.post('/seller/customers', { name: 'De A', phone: '977000111' }))
      .body;

    expect((await b.client.get('/seller/customers')).body.data).toHaveLength(0);
    expect((await b.client.get(`/seller/customers/${mine.id}`)).status).toBe(404);
    expect((await b.client.patch(`/seller/customers/${mine.id}`, { name: 'Robado' })).status).toBe(
      404,
    );
    // El mismo teléfono puede ser cliente de otro negocio: son libretas separadas.
    const same = await b.client.post('/seller/customers', { name: 'De B', phone: '977000111' });
    expect(same.status).toBe(201);
    expect((await a.client.get(`/seller/customers/${mine.id}`)).body.name).toBe('De A');
  });

  it('sin sesión no hay acceso a la libreta', async () => {
    const anon = new TestClient(ctx.app, 'seller');
    expect((await anon.get('/seller/customers')).status).toBe(401);
  });
});

describe('consultas desde la tienda pública', () => {
  it('el visitante deja nombre y teléfono y aparece como cliente "desde la tienda"', async () => {
    const { client, slug } = await business();
    const res = await visitor().post(`/merchants/${slug}/inquiries`, {
      name: 'Visitante Uno',
      phone: '+51 955 444 333',
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });

    const list = await client.get('/seller/customers');
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({
      name: 'Visitante Uno',
      phone: '51955444333',
      source: 'PUBLIC_INQUIRY',
      inquiryCount: 1,
    });
    expect(list.body.data[0].lastContactAt).not.toBeNull();
    expect(list.body.totals.fromStore).toBe(1);
    const filtered = await client.get('/seller/customers?source=MANUAL');
    expect(filtered.body.data).toHaveLength(0);
  });

  it('una nueva consulta del mismo teléfono suma consultas, no duplica ni pisa el nombre', async () => {
    const { client, slug } = await business();
    const mine = (await client.post('/seller/customers', { name: 'Carla', phone: '966555444' }))
      .body;
    await client.patch(`/seller/customers/${mine.id}`, { archived: true });

    const again = await visitor().post(`/merchants/${slug}/inquiries`, {
      name: 'Otro nombre',
      phone: '51966555444',
    });
    expect(again.status).toBe(200);
    await visitor().post(`/merchants/${slug}/inquiries`, { name: 'Carla R.', phone: '966555444' });

    const list = await client.get('/seller/customers');
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ name: 'Carla', source: 'MANUAL', inquiryCount: 2 });
    expect(list.body.data[0].archived).toBe(false); // volvió a escribir: reaparece

    const detail = await client.get(`/seller/customers/${mine.id}`);
    expect(detail.body.inquiries).toHaveLength(2);
  });

  it('anota qué producto del negocio consultó el visitante', async () => {
    const { client, slug } = await business();
    const cat = `Cat ${uniqueSlug('k')}`;
    await makeCategory(ops, cat);
    const csv = [
      'nombre;categoria;descripcion;sku;precio;variante;stock',
      `Poncho Real;${cat};Poncho de alpaca tejido a mano;PR-${uniqueSlug('s')};120;;`,
    ].join('\r\n');
    expect((await client.post('/seller/bulk/products', { csv, dryRun: false })).status).toBe(200);
    const product = await ctx.prisma.product.findFirstOrThrow({ where: { name: 'Poncho Real' } });

    const res = await visitor().post(`/merchants/${slug}/inquiries`, {
      name: 'Interesada',
      phone: '944333222',
      productSlug: product.slug,
    });
    expect(res.status).toBe(200);
    const row = (await client.get('/seller/customers')).body.data[0];
    const detail = await client.get(`/seller/customers/${row.id}`);
    expect(detail.body.inquiries[0].productName).toBe('Poncho Real');
  });

  it('valida la entrada, ignora productos ajenos y no revela nada del negocio', async () => {
    const { client, slug } = await business();
    const bad = await visitor().post(`/merchants/${slug}/inquiries`, { name: 'X', phone: 'abc' });
    expect(bad.status).toBe(400);
    const noName = await visitor().post(`/merchants/${slug}/inquiries`, { phone: '955111222' });
    expect(noName.status).toBe(400);

    // Un producto que no es de este negocio se ignora (no se confía en el cliente).
    const res = await visitor().post(`/merchants/${slug}/inquiries`, {
      name: 'Curioso',
      phone: '955111222',
      productSlug: 'producto-que-no-es-de-este-negocio',
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    const d = (await client.get('/seller/customers')).body.data[0];
    const detail = await client.get(`/seller/customers/${d.id}`);
    expect(detail.body.inquiries[0].productName).toBeNull();

    // Tienda inexistente.
    const missing = await visitor().post(`/merchants/no-existe-${uniqueSlug('z')}/inquiries`, {
      name: 'Curioso',
      phone: '955111222',
    });
    expect(missing.status).toBe(404);
  });
});
