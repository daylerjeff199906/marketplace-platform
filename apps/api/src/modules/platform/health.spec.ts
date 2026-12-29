import type { Response } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HealthController } from './platform.controller.js';

const ready = async (storageMs: number) => {
  const up = () => Promise.resolve('PONG');
  const storage = { ping: () => new Promise((resolve) => setTimeout(resolve, storageMs)) };
  const controller = new HealthController(
    { $queryRaw: up } as never,
    { ping: up } as never,
    storage as never,
  );
  const status = vi.fn();
  const result = controller.ready({ status } as unknown as Response);
  await vi.advanceTimersByTimeAsync(10_000);
  return { body: await result, status };
};

describe('GET /health/ready', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('no da por caído un almacenamiento externo que tarda 3 s', async () => {
    const { body, status } = await ready(3000);
    expect(body.checks.storage).toBe('up');
    expect(status).toHaveBeenCalledWith(200);
  });

  it('responde 503 si el almacenamiento no contesta en 5 s', async () => {
    const { body, status } = await ready(6000);
    expect(body.checks.storage).toBe('down');
    expect(status).toHaveBeenCalledWith(503);
  });
});
