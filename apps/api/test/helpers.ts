import type { NestExpressApplication } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { Redis } from 'ioredis';
import request from 'supertest';
import { apiEnvSchema, parseEnv, SecretBox } from '@marketplace/core';
import { createPrismaClient, type PrismaClient } from '@marketplace/database';
import { createApp } from '../src/app.factory.js';
import { testDatabaseUrl } from './global-setup.js';

export const PASSWORD = 'Contraseña-de-prueba-1';

export function testConfig(overrides: Record<string, string> = {}) {
  const redis = new URL(process.env.REDIS_URL!);
  redis.pathname = '/15';
  return parseEnv(apiEnvSchema, {
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: testDatabaseUrl(),
    REDIS_URL: redis.toString(),
    SWAGGER_ENABLED: 'false',
    LOG_LEVEL: 'silent',
    RATE_LIMIT_MULTIPLIER: '1000',
    // Las pruebas ejercitan el marketplace completo; el .env de desarrollo usa el modo vitrina, así que se fija aquí.
    SALES_MODE: 'online',
    CATALOG_MODERATION: 'on',
    SELLER_SIGNUP: 'open',
    PLATFORM_WHATSAPP: '',
    ...overrides,
  });
}

export interface TestContext {
  app: NestExpressApplication;
  prisma: PrismaClient;
  secretBox: SecretBox;
  close(): Promise<void>;
}

export async function startTestApp(overrides: Record<string, string> = {}): Promise<TestContext> {
  const config = testConfig(overrides);
  const prisma = createPrismaClient({ databaseUrl: config.DATABASE_URL, max: 4 });
  await prisma.$executeRawUnsafe(
    'TRUNCATE "User","Session","UserToken","Merchant","MerchantMember","MerchantAddress","MerchantTaxProfile","MerchantStatusEvent","AuditLog","OutboxEvent","Notification","Category","Brand","Product","ProductVariant","MediaAsset","Listing","Warehouse","InventoryBalance","InventoryMovement","InventoryReservation","BuyerAddress","Cart","CartItem","Checkout","SellerOrder","OrderItem","OrderStatusHistory","Shipment","ShippingRate","ProviderConnection","OAuthState","PaymentIntent","PaymentTransaction","Refund","WebhookInbox","CommissionRule","Commission","ReconciliationCase","LedgerAccount","LedgerJournal","LedgerEntry","FakeProviderCharge","FiscalConnection","InvoiceSeries","Invoice","InvoiceItem","InvoiceAsset","FiscalEvent","ShipmentEvent","Return","ReturnItem","ReturnEvent" RESTART IDENTITY CASCADE',
  );
  const redis = new Redis(config.REDIS_URL);
  await redis.flushdb();
  redis.disconnect();
  const app = await createApp(config);
  await app.init();
  return {
    app,
    prisma,
    secretBox: new SecretBox(config.TOKEN_ENCRYPTION_KEY),
    close: async () => {
      await app.close();
      await prisma.$disconnect();
    },
  };
}

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
type Agent = ReturnType<typeof request>;

/** Cliente HTTP con "cookie jar": se comporta como un navegador de una de las tres apps. */
export class TestClient {
  private jar = new Map<string, string>();
  constructor(
    private readonly app: NestExpressApplication,
    private readonly clientApp: 'storefront' | 'seller' | 'admin',
    readonly origin = {
      storefront: 'http://127.0.0.1:3410',
      seller: 'http://127.0.0.1:3411',
      admin: 'http://127.0.0.1:3412',
    }[clientApp],
  ) {}

  cookieNames(): string[] {
    return [...this.jar.keys()];
  }

  private prepare<R extends ReturnType<Agent['get']>>(req: R, headers: Record<string, string>): R {
    req.set('x-client-app', this.clientApp).set('Origin', this.origin);
    if (this.jar.size) req.set('Cookie', [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '));
    for (const [k, v] of Object.entries(headers)) req.set(k, v);
    return req;
  }

  private absorb(res: { headers: Record<string, unknown> }): void {
    for (const raw of (res.headers['set-cookie'] as unknown as string[] | undefined) ?? []) {
      const [pair] = raw.split(';');
      const [name, ...rest] = pair!.split('=');
      const value = rest.join('=');
      if (value === '' || /expires=thu, 01 jan 1970/i.test(raw)) this.jar.delete(name!);
      else this.jar.set(name!, value);
    }
  }

  async call(method: Method, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const agent = request(this.app.getHttpServer());
    const req = this.prepare(agent[method](`/api/v1${path}`), headers);
    const res = await (body === undefined ? req : req.send(body as object));
    this.absorb(res);
    return res;
  }

  /** Subida multipart (campo "file") como lo haría el navegador. */
  async upload(
    path: string,
    file: Buffer,
    filename = 'foto.png',
    contentType = 'image/png',
    method: 'post' | 'put' = 'post',
    fields: Record<string, string> = {},
  ) {
    const agent = request(this.app.getHttpServer());
    const req = this.prepare(agent[method](`/api/v1${path}`), {});
    for (const [k, v] of Object.entries(fields)) req.field(k, v);
    const res = await req.attach('file', file, { filename, contentType });
    this.absorb(res);
    return res;
  }

  /** Descarga binaria (imágenes). */
  async download(path: string) {
    const req = this.prepare(request(this.app.getHttpServer()).get(`/api/v1${path}`), {});
    const res = await req.buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks) as unknown as string));
    });
    this.absorb(res);
    return res;
  }
  get = (path: string, headers?: Record<string, string>) =>
    this.call('get', path, undefined, headers);
  post = (path: string, body?: unknown, headers?: Record<string, string>) =>
    this.call('post', path, body ?? {}, headers);
  patch = (path: string, body: unknown) => this.call('patch', path, body);
  put = (path: string, body: unknown) => this.call('put', path, body);
  delete = (path: string) => this.call('delete', path);
}

let counter = 0;
export const uniqueEmail = (prefix = 'user') => `${prefix}-${Date.now()}-${++counter}@example.test`;

/** Registra por la API real y confirma el correo leyendo el token cifrado del outbox (como haría el worker). */
export async function registerVerified(
  ctx: TestContext,
  email: string,
  audience: 'STOREFRONT' | 'SELLER' = 'SELLER',
  displayName = 'Usuario de prueba',
): Promise<string> {
  const client = new TestClient(ctx.app, audience === 'SELLER' ? 'seller' : 'storefront');
  const res = await client.post('/auth/register', {
    email,
    password: PASSWORD,
    displayName,
    audience,
  });
  if (res.status !== 202)
    throw new Error(`register falló: ${res.status} ${JSON.stringify(res.body)}`);
  const user = await ctx.prisma.user.findUniqueOrThrow({
    where: { emailNormalized: email.toLowerCase() },
  });
  const event = await ctx.prisma.outboxEvent.findFirstOrThrow({
    where: { eventType: 'EmailVerificationRequested', aggregateId: user.id },
    orderBy: { createdAt: 'desc' },
  });
  const token = ctx.secretBox.decrypt((event.payload as { tokenEnc: string }).tokenEnc);
  const verify = await client.post('/auth/email/verify', { token });
  if (verify.status !== 204) throw new Error(`verify falló: ${verify.status}`);
  return user.id;
}

export async function createPlatformUser(
  ctx: TestContext,
  email: string,
  role:
    | 'SUPER_ADMIN'
    | 'OPERATIONS_ADMIN'
    | 'CATALOG_MODERATOR'
    | 'READ_ONLY'
    | 'FINANCE_ADMIN'
    | 'SUPPORT_AGENT',
) {
  return ctx.prisma.user.create({
    data: {
      email,
      emailNormalized: email.toLowerCase(),
      passwordHash: await hash(PASSWORD),
      displayName: `Admin ${role}`,
      platformRole: role,
      emailVerifiedAt: new Date(),
    },
  });
}

export async function login(
  ctx: TestContext,
  email: string,
  audience: 'STOREFRONT' | 'SELLER' | 'ADMIN',
): Promise<TestClient> {
  const clientApp =
    audience === 'ADMIN' ? 'admin' : audience === 'SELLER' ? 'seller' : 'storefront';
  const client = new TestClient(ctx.app, clientApp);
  const res = await client.post('/auth/login', { email, password: PASSWORD, audience });
  if (res.status !== 200) throw new Error(`login falló: ${res.status} ${JSON.stringify(res.body)}`);
  return client;
}

export const VALID_RUC = '20131312955';

function rucWithCheckDigit(base10: string): string {
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((acc, w, i) => acc + w * Number(base10[i]), 0);
  const r = 11 - (sum % 11);
  return base10 + String(r === 10 ? 0 : r === 11 ? 1 : r);
}
let rucCounter = 0;
/** RUC estructuralmente válido y único por llamada (el RUC activo es único entre comercios). */
export const nextRuc = () => rucWithCheckDigit('2088' + String(++rucCounter).padStart(6, '0'));
export const VALID_RUC_2 = '20100070970';

export async function onboardToSubmit(client: TestClient, slug: string, ruc: string = nextRuc()) {
  const created = await client.post(
    '/seller/merchants',
    {
      name: `Tienda ${slug}`,
      slug,
      contactEmail: 'contacto@example.test',
      contactPhone: '+51 999 888 777',
    },
    { 'idempotency-key': `key-${slug}` },
  );
  const profile = await client.patch('/seller/merchants/current', {
    address: { ubigeo: '150101', addressLine: 'Av. de Prueba 123', reference: null },
    acceptTerms: true,
  });
  const tax = await client.put('/seller/merchants/current/tax-profile', {
    ruc,
    legalName: 'Empresa de Prueba SAC',
    fiscalAddress: 'Av. de Prueba 123',
    ubigeo: '150101',
  });
  return { created, profile, tax };
}

/* ---------------- Catálogo e inventario (Fase 2) ---------------- */

/** PNG 1x1 válido (firma real): pasa la validación por magic bytes. */
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

export async function adminClient(
  ctx: TestContext,
  role:
    | 'SUPER_ADMIN'
    | 'OPERATIONS_ADMIN'
    | 'CATALOG_MODERATOR'
    | 'READ_ONLY'
    | 'FINANCE_ADMIN'
    | 'SUPPORT_AGENT' = 'OPERATIONS_ADMIN',
): Promise<TestClient> {
  const email = uniqueEmail('adm');
  await createPlatformUser(ctx, email, role);
  return login(ctx, email, 'ADMIN');
}

export interface Seller {
  client: TestClient;
  userId: string;
  merchantId: string;
  email: string;
}

let dniCounter = 0;
/** DNI de 8 dígitos único por llamada. */
export const nextDni = () => String(40_000_000 + ++dniCounter);

/** El vendedor informa su DNI («por verificar») y un administrador lo verifica. */
export async function verifySellerIdentity(
  client: TestClient,
  ops: TestClient,
  merchantId: string,
): Promise<void> {
  const put = await client.put('/seller/merchants/current/identity', {
    type: 'DNI',
    number: nextDni(),
  });
  if (put.status !== 200)
    throw new Error(`identidad falló: ${put.status} ${JSON.stringify(put.body)}`);
  const review = await ops.post(`/admin/merchants/${merchantId}/identity`, {
    decision: 'VERIFIED',
  });
  if (review.status !== 200)
    throw new Error(`verificar identidad falló: ${review.status} ${JSON.stringify(review.body)}`);
}

/** Vendedor con comercio ya APROBADO por un admin (flujo real de la Fase 1). */
export async function approvedSeller(
  ctx: TestContext,
  ops: TestClient,
  slug: string,
  opts: { verify?: boolean } = {},
): Promise<Seller> {
  const email = uniqueEmail(slug);
  const userId = await registerVerified(ctx, email, 'SELLER');
  const client = await login(ctx, email, 'SELLER');
  const { created } = await onboardToSubmit(client, slug);
  const submit = await client.post('/seller/merchants/current/submit');
  if (submit.status !== 200) throw new Error(`submit falló: ${submit.status}`);
  const merchantId = created.body.id as string;
  const approve = await ops.post(`/admin/merchants/${merchantId}/approve`, {});
  if (approve.status !== 200) throw new Error(`approve falló: ${approve.status}`);
  // Verificación de identidad (manual): sin ella el comercio muestra catálogo pero no puede vender.
  if (opts.verify !== false) await verifySellerIdentity(client, ops, merchantId);
  // Cuenta de cobro (proveedor simulado): sin ella el comercio no puede recibir pagos.
  const connect = await client.post('/seller/payments/connect');
  if (connect.status !== 200) throw new Error(`connect falló: ${connect.status}`);
  return { client, userId, merchantId, email };
}

let slugCounter = 0;
export const uniqueSlug = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${++slugCounter}`;

export async function makeCategory(
  ops: TestClient,
  name = 'Calzado',
  parentId: string | null = null,
) {
  const res = await ops.post('/admin/catalog/categories', {
    name,
    slug: uniqueSlug('cat'),
    parentId,
  });
  if (res.status !== 201)
    throw new Error(`categoría falló: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.id as string;
}

export interface CatalogItem {
  productId: string;
  variantId: string;
  slug: string;
}

/** Ficha completa: producto + variante + imagen + envío a moderación + aprobación admin. */
export async function approvedProduct(
  ops: TestClient,
  seller: Seller,
  categoryId: string,
  name = 'Zapatilla de prueba',
  attributes: Record<string, string> = { talla: 'M' },
): Promise<CatalogItem> {
  const created = await seller.client.post(
    '/seller/products',
    {
      name,
      description: 'Descripción de prueba suficientemente larga.',
      categoryId,
      brandId: null,
    },
    { 'idempotency-key': uniqueSlug('prod') },
  );
  if (created.status !== 201)
    throw new Error(`producto falló: ${created.status} ${JSON.stringify(created.body)}`);
  const productId = created.body.id as string;
  const variant = await seller.client.post(`/seller/products/${productId}/variants`, {
    attributes,
  });
  if (variant.status !== 201) throw new Error(`variante falló: ${variant.status}`);
  const up = await seller.client.upload(`/seller/products/${productId}/media`, PNG);
  if (up.status !== 201) throw new Error(`imagen falló: ${up.status} ${JSON.stringify(up.body)}`);
  const submit = await seller.client.post(`/seller/products/${productId}/submit`);
  if (submit.status !== 200) throw new Error(`submit producto falló: ${submit.status}`);
  const approve = await ops.post(`/admin/catalog/products/${productId}/approve`, {});
  if (approve.status !== 200) throw new Error(`aprobar producto falló: ${approve.status}`);
  return {
    productId,
    variantId: variant.body.variants[0].id as string,
    slug: created.body.slug as string,
  };
}

export async function makeWarehouse(seller: Seller, name = 'Almacén central') {
  const res = await seller.client.post('/seller/warehouses', {
    name,
    ubigeo: '150101',
    addressLine: 'Av. Almacén 100, Lima',
  });
  if (res.status !== 201)
    throw new Error(`almacén falló: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.id as string;
}

export async function addStock(
  seller: Seller,
  listingId: string,
  warehouseId: string,
  quantity: number,
) {
  const res = await seller.client.post(
    '/seller/inventory/adjust',
    { listingId, warehouseId, type: 'RECEIPT', quantity },
    { 'idempotency-key': uniqueSlug('stock') },
  );
  if (res.status !== 200) throw new Error(`stock falló: ${res.status} ${JSON.stringify(res.body)}`);
}

export async function makeListing(
  seller: Seller,
  variantId: string,
  sku = uniqueSlug('SKU').toUpperCase(),
  priceMinor = '19990',
) {
  const res = await seller.client.post(
    '/seller/listings',
    { variantId, sellerSku: sku, priceMinor },
    { 'idempotency-key': uniqueSlug('lst') },
  );
  if (res.status !== 201)
    throw new Error(`oferta falló: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.id as string;
}

/** Oferta ACTIVA y comprable: creada, enviada, aprobada y con stock. */
export async function activeListing(
  ops: TestClient,
  seller: Seller,
  item: CatalogItem,
  opts: { sku?: string; priceMinor?: string; stock?: number; warehouseId?: string } = {},
) {
  const listingId = await makeListing(seller, item.variantId, opts.sku, opts.priceMinor);
  const submit = await seller.client.post(`/seller/listings/${listingId}/submit`);
  if (submit.status !== 200)
    throw new Error(`submit oferta falló: ${submit.status} ${JSON.stringify(submit.body)}`);
  const approve = await ops.post(`/admin/catalog/listings/${listingId}/approve`, {});
  if (approve.status !== 200)
    throw new Error(`aprobar oferta falló: ${approve.status} ${JSON.stringify(approve.body)}`);
  const warehouseId = opts.warehouseId ?? (await makeWarehouse(seller, uniqueSlug('Almacén')));
  if (opts.stock !== 0) await addStock(seller, listingId, warehouseId, opts.stock ?? 10);
  return { listingId, warehouseId };
}

/* ---------------- Carrito, checkout y pedidos (Fase 3) ---------------- */

export interface Buyer {
  client: TestClient;
  userId: string;
  email: string;
}

let cachedHash: string | undefined;

/** Comprador con correo verificado creado directo en BD (rápido) y con sesión real de tienda. */
export async function quickBuyer(ctx: TestContext, prefix = 'buyer'): Promise<Buyer> {
  cachedHash ??= await hash(PASSWORD);
  const email = uniqueEmail(prefix);
  const user = await ctx.prisma.user.create({
    data: {
      email,
      emailNormalized: email.toLowerCase(),
      passwordHash: cachedHash,
      displayName: `Comprador ${prefix}`,
      emailVerifiedAt: new Date(),
    },
  });
  const client = await login(ctx, email, 'STOREFRONT');
  return { client, userId: user.id, email };
}

export const ADDRESS_LIMA = {
  recipientName: 'Ana Quispe',
  phone: '+51 987 654 321',
  ubigeo: '150101',
  addressLine: 'Av. Arequipa 1234, Lima',
  reference: 'Frente al parque',
};
export const ADDRESS_CUSCO = {
  ...ADDRESS_LIMA,
  ubigeo: '080101',
  addressLine: 'Calle Plateros 45, Cusco',
};

export async function makeAddress(buyer: Buyer, body: Record<string, unknown> = ADDRESS_LIMA) {
  const res = await buyer.client.post('/me/addresses', body);
  if (res.status !== 201)
    throw new Error(`dirección falló: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.id as string;
}

export async function setShippingRate(
  seller: Seller,
  department: string,
  priceMinor: string,
  freeOverMinor: string | null = null,
) {
  const res = await seller.client.put('/seller/shipping-rates', {
    department,
    priceMinor,
    freeOverMinor,
  });
  if (res.status !== 200)
    throw new Error(`tarifa falló: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.id as string;
}

export async function addToCart(buyer: Buyer, listingId: string, quantity = 1) {
  const res = await buyer.client.post('/cart/items', { listingId, quantity });
  if (res.status !== 201)
    throw new Error(`carrito falló: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

export const checkoutBody = (addressId: string, expectedTotalMinor?: string) => ({
  addressId,
  ...(expectedTotalMinor ? { expectedTotalMinor } : {}),
});

/** POST /checkouts con Idempotency-Key nueva (o la indicada). */
export const placeCheckout = (
  buyer: Buyer,
  addressId: string,
  opts: { key?: string; expectedTotalMinor?: string } = {},
) =>
  buyer.client.post('/checkouts', checkoutBody(addressId, opts.expectedTotalMinor), {
    'idempotency-key': opts.key ?? randomUUID(),
  });

/**
 * Simula SOLO EN PRUEBAS el resultado de un pago aprobado (la Fase 4 lo hará con webhooks verificados):
 * deja el pedido PAID con su historial. La API no ofrece ninguna ruta para hacerlo.
 */
export async function markOrderPaid(ctx: TestContext, orderId: string) {
  await ctx.prisma.sellerOrder.update({ where: { id: orderId }, data: { status: 'PAID' } });
  await ctx.prisma.orderStatusHistory.create({
    data: {
      sellerOrderId: orderId,
      fromStatus: 'PENDING_PAYMENT',
      toStatus: 'PAID',
      reason: 'Pago simulado en pruebas',
    },
  });
  const order = await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: orderId } });
  const orders = await ctx.prisma.sellerOrder.findMany({ where: { checkoutId: order.checkoutId } });
  const paid = orders.filter((o) => o.status === 'PAID').length;
  await ctx.prisma.checkout.update({
    where: { id: order.checkoutId },
    data: { status: paid === orders.length ? 'PAID' : 'PARTIALLY_PAID' },
  });
}

/** Checkout vacío en BD para pruebas del servicio de reservas (la FK exige un Checkout real). */
let bareBuyerId: string | undefined;
export async function newCheckoutId(ctx: TestContext): Promise<string> {
  if (!bareBuyerId) {
    const email = uniqueEmail('bare');
    bareBuyerId = (
      await ctx.prisma.user.create({
        data: {
          email,
          emailNormalized: email.toLowerCase(),
          passwordHash: 'x',
          displayName: 'Bare',
        },
      })
    ).id;
  }
  // El usuario "bare" se recrea si se truncó la BD entre archivos de prueba.
  const exists = await ctx.prisma.user.findUnique({ where: { id: bareBuyerId } });
  if (!exists) {
    bareBuyerId = undefined;
    return newCheckoutId(ctx);
  }
  const c = await ctx.prisma.checkout.create({
    data: {
      buyerId: bareBuyerId,
      subtotalMinor: 0n,
      shippingMinor: 0n,
      totalMinor: 0n,
      expiresAt: new Date(Date.now() + 3600_000),
      addressSnapshot: {},
      idempotencyKey: randomUUID(),
    },
  });
  return c.id;
}

/* ---------------- Pagos (Fase 4) ---------------- */

/** Inicia el cobro de un pedido (POST /orders/:id/pay) y devuelve la respuesta HTTP. */
export const startPayment = (buyer: Buyer, orderId: string) =>
  buyer.client.post(`/orders/${orderId}/pay`);

/** Resuelve la pasarela de PRUEBA como lo haría el comprador y entrega el webhook firmado por la ruta real. */
export const resolveFake = (
  buyer: Buyer,
  intentId: string,
  outcome: 'approve' | 'reject' | 'pending',
) => buyer.client.post(`/payments/${intentId}/fake/resolve`, { outcome });

/** Paga un pedido de punta a punta (iniciar + aprobar en la pasarela simulada). Devuelve el id del intento. */
export async function payOrder(buyer: Buyer, orderId: string): Promise<string> {
  const start = await startPayment(buyer, orderId);
  if (start.status !== 200)
    throw new Error(`pagar falló: ${start.status} ${JSON.stringify(start.body)}`);
  const res = await resolveFake(buyer, start.body.id, 'approve');
  if (res.status !== 200)
    throw new Error(`aprobar falló: ${res.status} ${JSON.stringify(res.body)}`);
  return start.body.id as string;
}

/** Envía un webhook al receptor público con el cuerpo EXACTO y la firma indicada (sin cookies ni Origin). */
export function postWebhook(
  ctx: TestContext,
  provider: string,
  raw: string,
  headers: Record<string, string>,
) {
  return request(ctx.app.getHttpServer())
    .post(`/api/v1/webhooks/payments/${provider}`)
    .set('content-type', 'application/json')
    .set(headers)
    .send(raw);
}
