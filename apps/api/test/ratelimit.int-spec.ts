import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, TestClient, startTestApp, uniqueEmail, type TestContext } from './helpers.js';

let ctx: TestContext;
beforeAll(async () => {
  // Multiplicador 1: límites reales de producción.
  ctx = await startTestApp({ RATE_LIMIT_MULTIPLIER: '1' });
});
afterAll(async () => {
  await ctx.close();
});

describe('rate limiting con Redis real', () => {
  it('limita los intentos de login por correo (fuerza bruta distribuida) con 429', async () => {
    // Correo inexistente: aísla el límite por correo del bloqueo de cuenta (que actúa tras 5 fallos).
    const email = uniqueEmail('ghost-brute');
    const client = new TestClient(ctx.app, 'storefront');
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      const res = await client.post('/auth/login', {
        email,
        password: `mala-contraseña-${i}`,
        audience: 'STOREFRONT',
      });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  it('limita el registro por IP', async () => {
    const client = new TestClient(ctx.app, 'storefront');
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      const res = await client.post('/auth/register', {
        email: uniqueEmail('rl'),
        password: PASSWORD,
        displayName: 'Prueba',
      });
      statuses.push(res.status);
    }
    expect(statuses.filter((s) => s === 202)).toHaveLength(10);
    expect(statuses.filter((s) => s === 429)).toHaveLength(2);
  });
});
