import type { ApiErrorBody, ErrorCode } from '@marketplace/contracts';

export type ClientApp = 'storefront' | 'seller' | 'admin';

/** Error tipado de la API ({error:{code,message,details?,requestId}}). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | 'NETWORK',
    message: string,
    readonly details?: unknown,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Errores de campo del formulario: { campo: [mensajes] }. */
  get fieldErrors(): Record<string, string[]> {
    const fields = (this.details as { fields?: Record<string, string[]> } | undefined)?.fields;
    return fields ?? {};
  }
}

export interface ApiClientOptions {
  app: ClientApp;
  /** En el navegador: '/api/v1' (mismo origen vía rewrite de Next). En servidor: URL interna absoluta. */
  baseUrl?: string;
  /** Cabeceras extra (p. ej. cookie reenviada desde Server Components). */
  headers?: Record<string, string>;
}

export interface RequestOptions {
  body?: unknown;
  query?: Record<string, string | number | undefined | null>;
  idempotencyKey?: string;
  /** Subida multipart: el navegador fija el Content-Type con su boundary. */
  formData?: FormData;
  signal?: AbortSignal;
}

export class HttpClient {
  constructor(private readonly options: ApiClientOptions) {}

  async request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    const base = this.options.baseUrl ?? '/api/v1';
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.query ?? {})) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    }
    const url = `${base}${path}${qs.size ? `?${qs}` : ''}`;
    const headers: Record<string, string> = {
      accept: 'application/json',
      'x-client-app': this.options.app,
      ...this.options.headers,
    };
    if (opts.body !== undefined && !opts.formData) headers['content-type'] = 'application/json';
    if (opts.idempotencyKey) headers['idempotency-key'] = opts.idempotencyKey;

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers,
        body: opts.formData ?? (opts.body !== undefined ? JSON.stringify(opts.body) : null),
        credentials: 'same-origin',
        cache: 'no-store',
        signal: opts.signal ?? AbortSignal.timeout(opts.formData ? 60_000 : 15_000),
      });
    } catch {
      throw new ApiError(
        0,
        'NETWORK',
        'No pudimos conectar con el servidor. Revisa tu conexión e intenta de nuevo.',
      );
    }

    if (response.status === 204) return undefined as T;
    const text = await response.text();
    const json = text ? (JSON.parse(text) as unknown) : undefined;
    if (!response.ok) {
      const err = (json as ApiErrorBody | undefined)?.error;
      throw new ApiError(
        response.status,
        err?.code ?? 'INTERNAL',
        err?.message ?? 'Ocurrió un error inesperado. Intenta de nuevo.',
        err?.details,
        err?.requestId,
      );
    }
    return json as T;
  }
}
