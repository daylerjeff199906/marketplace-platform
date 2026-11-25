import nodemailer from 'nodemailer';
import type { WorkerEnv } from '@marketplace/core';
import type { Mailer } from './handlers.js';

/** Adaptador SMTP (en desarrollo: Mailpit). Con timeouts explícitos; el outbox aporta el reintento. */
export function createSmtpMailer(env: WorkerEnv): Mailer {
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: false,
    connectionTimeout: 5_000,
    greetingTimeout: 5_000,
    socketTimeout: 10_000,
    ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD ?? '' } } : {}),
  });
  return {
    async send(to, content) {
      await transport.sendMail({
        from: env.SMTP_FROM,
        to,
        subject: content.subject,
        text: content.text,
        html: content.html,
      });
    },
  };
}

const RESEND_TIMEOUT_MS = 10_000;

/**
 * Adaptador de Resend (https://resend.com/docs/api-reference/emails/send-email) por HTTP, sin SDK. La clave solo viaja
 * en la cabecera Authorization y nunca se registra. Un error del proveedor lanza una excepción SIN el cuerpo de la
 * petición (no se filtran destinatarios ni contenido); el outbox reintenta con backoff.
 */
export function createResendMailer(
  env: Pick<WorkerEnv, 'RESEND_API_KEY' | 'RESEND_API_BASE' | 'SMTP_FROM'> &
    Partial<Pick<WorkerEnv, 'RESEND_FROM_EMAIL' | 'RESEND_FROM_NAME' | 'APP_NAME'>>,
  fetchImpl: typeof fetch = fetch,
): Mailer {
  if (!env.RESEND_API_KEY)
    throw new Error('RESEND_API_KEY es obligatorio con EMAIL_PROVIDER=resend');
  // Remitente: RESEND_FROM_EMAIL (+ nombre) si está definido; si no, el mismo SMTP_FROM de siempre.
  const from = env.RESEND_FROM_EMAIL
    ? `${(env.RESEND_FROM_NAME ?? env.APP_NAME ?? 'sumatia').replace(/[<>"]/g, '')} <${env.RESEND_FROM_EMAIL}>`
    : env.SMTP_FROM;
  return {
    async send(to, content) {
      const res = await fetchImpl(`${env.RESEND_API_BASE}/emails`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [to],
          subject: content.subject,
          html: content.html,
          text: content.text,
        }),
        signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          name?: string;
          message?: string;
        } | null;
        throw new Error(
          `Resend respondió ${res.status}${body?.name ? ` (${body.name})` : ''}${body?.message ? `: ${body.message}` : ''}`,
        );
      }
    },
  };
}

/** Elige el proveedor de correo según EMAIL_PROVIDER (smtp en desarrollo, resend en producción). */
export function createMailer(env: WorkerEnv): Mailer {
  return env.EMAIL_PROVIDER === 'resend' ? createResendMailer(env) : createSmtpMailer(env);
}
