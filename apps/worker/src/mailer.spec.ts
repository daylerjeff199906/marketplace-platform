import { describe, expect, it } from 'vitest';
import { createMailer, createResendMailer } from './mailer.js';

const env = {
  RESEND_API_KEY: 're_test_clave_secreta_123',
  RESEND_API_BASE: 'https://api.resend.com',
  SMTP_FROM: 'Mi Marca <hola@ejemplo.test>',
};
const content = { subject: 'Asunto', text: 'texto', html: '<p>html</p>' };

describe('Resend', () => {
  it('envía a la API con Bearer, remitente, destinatario y contenido', async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify({ id: 'abc' }), { status: 200 });
    }) as unknown as typeof fetch;
    await createResendMailer(env, fetchImpl).send('rosa@example.test', content);
    expect(seen!.url).toBe('https://api.resend.com/emails');
    expect((seen!.init.headers as Record<string, string>).Authorization).toBe(
      `Bearer ${env.RESEND_API_KEY}`,
    );
    expect(JSON.parse(String(seen!.init.body))).toEqual({
      from: env.SMTP_FROM,
      to: ['rosa@example.test'],
      subject: 'Asunto',
      html: '<p>html</p>',
      text: 'texto',
    });
  });

  it('un error del proveedor lanza sin filtrar la clave ni el contenido (el outbox reintenta)', async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ name: 'validation_error', message: 'Dominio no verificado' }), {
        status: 403,
      })) as unknown as typeof fetch;
    const err = await createResendMailer(env, fetchImpl)
      .send('rosa@example.test', content)
      .catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain('403');
    expect((err as Error).message).toContain('Dominio no verificado');
    expect((err as Error).message).not.toContain(env.RESEND_API_KEY);
    expect((err as Error).message).not.toContain('rosa@example.test');
    // 429 (límite de envíos) también es un error reintentable.
    const limited = (async () => new Response('{}', { status: 429 })) as unknown as typeof fetch;
    await expect(createResendMailer(env, limited).send('a@b.test', content)).rejects.toThrow('429');
  });

  it('con RESEND_FROM_EMAIL arma el remitente con RESEND_FROM_NAME o, si falta, APP_NAME', async () => {
    const froms: string[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      froms.push((JSON.parse(String(init.body)) as { from: string }).from);
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const withFrom = { ...env, RESEND_FROM_EMAIL: 'noreply@marca.test', APP_NAME: 'dondeki' };
    await createResendMailer({ ...withFrom, RESEND_FROM_NAME: 'Equipo <Marca>' }, fetchImpl).send(
      'a@b.test',
      content,
    );
    await createResendMailer(withFrom, fetchImpl).send('a@b.test', content);
    expect(froms).toEqual(['Equipo Marca <noreply@marca.test>', 'dondeki <noreply@marca.test>']);
  });

  it('exige la clave y el selector elige el proveedor por EMAIL_PROVIDER', () => {
    expect(() => createResendMailer({ ...env, RESEND_API_KEY: undefined })).toThrow(
      'RESEND_API_KEY',
    );
    const base = {
      ...env,
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: 1025,
      SMTP_USER: undefined,
      SMTP_PASSWORD: undefined,
    };
    expect(typeof createMailer({ ...base, EMAIL_PROVIDER: 'smtp' } as never).send).toBe('function');
    expect(typeof createMailer({ ...base, EMAIL_PROVIDER: 'resend' } as never).send).toBe(
      'function',
    );
  });
});
