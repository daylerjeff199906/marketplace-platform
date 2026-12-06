import { z } from 'zod';

/**
 * Entorno compartido por API y worker. Valida al arrancar y falla rápido.
 * Reglas de producción (docs/12_DEPLOYMENT.md): proveedores fake => error de arranque.
 */
const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

export const baseEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_NAME: z.string().default('dondeki'),
    DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().min(1),
    TOKEN_ENCRYPTION_KEY: z
      .string()
      .regex(/^[A-Za-z0-9+/=]{43,}$/, 'TOKEN_ENCRYPTION_KEY debe ser 32 bytes en base64'),
    /** none = sin cobros (modo vitrina): no hay proveedor de pagos; solo válido con SALES_MODE=catalog en producción. */
    PAYMENT_PROVIDER: z.enum(['fake', 'mercadopago', 'none']).default('fake'),
    /** Mercado Pago (solo con PAYMENT_PROVIDER=mercadopago). Nunca se versionan. */
    MP_CLIENT_ID: z.string().optional(),
    MP_CLIENT_SECRET: z.string().optional(),
    MP_WEBHOOK_SECRET: z.string().optional(),
    /** Base de la API de MP; configurable para pruebas con un servidor simulado. */
    MP_API_BASE: z.url().default('https://api.mercadopago.com'),
    MP_AUTH_BASE: z.url().default('https://auth.mercadopago.com.pe'),
    /** none = sin facturación (modo vitrina). */
    FISCAL_PROVIDER: z.enum(['fake', 'pse', 'none']).default('fake'),
    /** Inicio de sesión federado: none = desactivado, fake = IdP simulado (solo DEV/TEST), google = Google real. */
    OIDC_PROVIDER: z.enum(['none', 'fake', 'google']).default('none'),
    /** Credenciales OAuth de Google (solo con OIDC_PROVIDER=google). Nunca se versionan. */
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    /**
     * catalog = vitrina: se publican productos con precios y el comprador pide por WhatsApp (sin carrito ni pago en
     * línea). online = marketplace con carrito, checkout y pagos. Las compras en línea se activarán más adelante.
     */
    SALES_MODE: z.enum(['catalog', 'online']).default('online'),
    /**
     * Segundo factor (TOTP) del personal de plataforma. required = ningún administrador opera sin MFA (la sesión queda
     * limitada al enrolamiento); optional = quien lo activa queda protegido y el resto no. En producción debe ser required.
     */
    ADMIN_MFA: z.enum(['optional', 'required']).default('optional'),
    /** off = los productos y ofertas de comercios aprobados se publican al enviarlos (sin cola de moderación). */
    CATALOG_MODERATION: z.enum(['on', 'off']).default('on'),
    /** invite = los negocios solo se crean desde el backoffice y se activan con un enlace; open = registro público. */
    SELLER_SIGNUP: z.enum(['open', 'invite']).default('open'),
    /** WhatsApp de la plataforma (solo dígitos con código de país) para que un negocio pida su acceso. */
    PLATFORM_WHATSAPP: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z
        .string()
        .regex(/^\d{8,15}$/, 'PLATFORM_WHATSAPP debe tener solo dígitos con código de país')
        .optional(),
    ),
    STOREFRONT_URL: z.url().default('http://127.0.0.1:3410'),
    SELLER_URL: z.url().default('http://127.0.0.1:3411'),
    ADMIN_URL: z.url().default('http://127.0.0.1:3412'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
  })
  .superRefine((env, ctx) => {
    if (env.PAYMENT_PROVIDER === 'mercadopago') {
      for (const key of ['MP_CLIENT_ID', 'MP_CLIENT_SECRET', 'MP_WEBHOOK_SECRET'] as const) {
        if (!env[key]) {
          ctx.addIssue({
            code: 'custom',
            message: `${key} es obligatorio con PAYMENT_PROVIDER=mercadopago`,
            path: [key],
          });
        }
      }
    }
    if (env.OIDC_PROVIDER === 'google') {
      for (const key of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'] as const) {
        if (!env[key]) {
          ctx.addIssue({
            code: 'custom',
            message: `${key} es obligatorio con OIDC_PROVIDER=google`,
            path: [key],
          });
        }
      }
    }
    if (env.NODE_ENV === 'production') {
      if (env.ADMIN_MFA !== 'required') {
        ctx.addIssue({
          code: 'custom',
          message: 'ADMIN_MFA debe ser «required» en producción (docs/13: MFA para el personal)',
          path: ['ADMIN_MFA'],
        });
      }
      if (env.OIDC_PROVIDER === 'fake') {
        ctx.addIssue({
          code: 'custom',
          message: 'OIDC_PROVIDER=fake no se permite en producción',
          path: ['OIDC_PROVIDER'],
        });
      }
      if (
        env.SALES_MODE === 'online' &&
        (env.PAYMENT_PROVIDER === 'none' || env.FISCAL_PROVIDER === 'none')
      ) {
        ctx.addIssue({
          code: 'custom',
          message:
            'SALES_MODE=online requiere un proveedor de pagos y de facturación reales (no «none»)',
          path: ['SALES_MODE'],
        });
      }
      if (env.PAYMENT_PROVIDER === 'fake') {
        ctx.addIssue({
          code: 'custom',
          message: 'PAYMENT_PROVIDER=fake no se permite en producción',
          path: ['PAYMENT_PROVIDER'],
        });
      }
      if (env.FISCAL_PROVIDER === 'fake') {
        ctx.addIssue({
          code: 'custom',
          message: 'FISCAL_PROVIDER=fake no se permite en producción',
          path: ['FISCAL_PROVIDER'],
        });
      }
    }
  });

export const apiEnvSchema = baseEnvSchema.safeExtend({
  API_PORT: z.coerce.number().int().default(4410),
  API_BASE_URL: z.url().default('http://127.0.0.1:4410'),
  SWAGGER_ENABLED: bool.default(true),
  COOKIE_SECURE: bool.optional(),
  /** Almacenamiento S3-compatible (MinIO en desarrollo). Sin ENDPOINT se usa AWS S3. */
  S3_ENDPOINT: z.preprocess((v) => (v === '' ? undefined : v), z.url().optional()),
  S3_BUCKET: z.string().min(3).default('marketplace-dev'),
  S3_REGION: z.string().default('us-east-1'),
  S3_ACCESS_KEY: z.string().min(1, 'S3_ACCESS_KEY es obligatorio'),
  S3_SECRET_KEY: z.string().min(1, 'S3_SECRET_KEY es obligatorio'),
  S3_FORCE_PATH_STYLE: bool.default(true),
  /** Crea el bucket al arrancar si falta (solo desarrollo/pruebas; en producción lo provisiona infraestructura). */
  S3_AUTO_CREATE_BUCKET: bool.optional(),
  SESSION_TTL_HOURS: z.coerce
    .number()
    .int()
    .min(1)
    .default(24 * 7),
  ADMIN_SESSION_TTL_HOURS: z.coerce.number().int().min(1).default(8),
  /** Detrás de proxy inverso: cuántos saltos confiar para X-Forwarded-For. */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  /** Solo pruebas: multiplica los límites de rate limit (1 en producción). */
  RATE_LIMIT_MULTIPLIER: z.coerce.number().min(1).default(1),
});
export type ApiEnv = z.infer<typeof apiEnvSchema>;

export const workerEnvSchema = baseEnvSchema
  .safeExtend({
    /** smtp = servidor SMTP (Mailpit en desarrollo); resend = API de Resend (requiere RESEND_API_KEY). */
    EMAIL_PROVIDER: z.enum(['smtp', 'resend']).default('smtp'),
    RESEND_API_KEY: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(10).optional()),
    RESEND_API_BASE: z.url().default('https://api.resend.com'),
    /** Remitente con Resend (dominio verificado en Resend). Si falta se usa SMTP_FROM. */
    RESEND_FROM_EMAIL: z.preprocess((v) => (v === '' ? undefined : v), z.email().optional()),
    /** Nombre visible del remitente con Resend; por omisión APP_NAME. */
    RESEND_FROM_NAME: z.preprocess((v) => (v === '' ? undefined : v), z.string().optional()),
    SMTP_HOST: z.string().default('127.0.0.1'),
    SMTP_PORT: z.coerce.number().int().default(1125),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    SMTP_FROM: z.string().default('dondeki <no-reply@marketplace.test>'),
    OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(500).default(2000),
    OUTBOX_BATCH_SIZE: z.coerce.number().int().min(1).max(200).default(25),
    OUTBOX_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(8),
  })
  .superRefine((env, ctx) => {
    if (env.EMAIL_PROVIDER === 'resend' && !env.RESEND_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        message: 'RESEND_API_KEY es obligatorio con EMAIL_PROVIDER=resend',
        path: ['RESEND_API_KEY'],
      });
    }
  });
export type WorkerEnv = z.infer<typeof workerEnvSchema>;

export function parseEnv<S extends z.ZodType>(
  schema: S,
  source: NodeJS.ProcessEnv = process.env,
): z.output<S> {
  const result = schema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map(
      (i) => `  - ${i.path.join('.') || '(env)'}: ${i.message}`,
    );
    throw new Error(`Configuración de entorno inválida:\n${lines.join('\n')}`);
  }
  return result.data;
}
