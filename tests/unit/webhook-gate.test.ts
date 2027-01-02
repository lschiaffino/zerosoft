import { describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';
import { createWebhookGate, gatedWebhook } from '@/lib/webhook-gate';

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('createWebhookGate', () => {
  it('deja pasar hasta el tope y el resto espera su turno', async () => {
    const gate = createWebhookGate(2, 10, 1000);
    const a = await gate.acquire();
    const b = await gate.acquire();
    expect(a && b).toBeTruthy();
    let third: (() => void) | null | undefined;
    void gate.acquire().then((r) => (third = r));
    await tick();
    expect(third).toBeUndefined();
    expect(gate.stats()).toMatchObject({ active: 2, waiting: 1 });
    a!();
    await tick();
    expect(typeof third).toBe('function');
    expect(gate.stats()).toMatchObject({ active: 2, waiting: 0 });
    b!();
    third!();
    expect(gate.stats()).toMatchObject({ active: 0, waiting: 0 });
  });

  it('soltar dos veces no libera dos lugares', async () => {
    const gate = createWebhookGate(1, 10, 1000);
    const a = await gate.acquire();
    a!();
    a!();
    expect(gate.stats().active).toBe(0);
    await gate.acquire();
    expect(gate.stats().active).toBe(1);
  });

  it('con la fila llena rechaza enseguida', async () => {
    const gate = createWebhookGate(1, 1, 1000);
    await gate.acquire();
    void gate.acquire();
    await expect(gate.acquire()).resolves.toBeNull();
    expect(gate.stats().shed).toBe(1);
  });

  it('si la espera se vence, rechaza y sale de la fila', async () => {
    vi.useFakeTimers();
    try {
      const gate = createWebhookGate(1, 10, 500);
      await gate.acquire();
      const p = gate.acquire();
      await vi.advanceTimersByTimeAsync(500);
      await expect(p).resolves.toBeNull();
      expect(gate.stats()).toMatchObject({ active: 1, waiting: 0, shed: 1 });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('gatedWebhook', () => {
  it('una ráfaga nunca pasa del tope de trabajos a la vez, y los que sobran reciben 503', async () => {
    const gate = createWebhookGate(3, 5, 10_000);
    let running = 0;
    let peak = 0;
    const finishers: Array<() => void> = [];
    const calls = Array.from({ length: 20 }, () =>
      gatedWebhook(
        'test',
        async () => {
          running++;
          peak = Math.max(peak, running);
          await new Promise<void>((r) => finishers.push(r));
          running--;
          return NextResponse.json({ ok: true });
        },
        gate,
      ),
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await tick();
    // 3 trabajando, 5 en fila, 12 rechazados sin tocar nada.
    expect(gate.stats()).toMatchObject({ active: 3, waiting: 5, shed: 12 });
    while (finishers.length || gate.stats().active) {
      finishers.shift()?.();
      await tick();
    }
    const statuses = (await Promise.all(calls)).map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(8);
    expect(statuses.filter((s) => s === 503)).toHaveLength(12);
    expect(peak).toBe(3);
  });

  it('el lugar sigue tomado mientras el trabajo sigue después de contestar (202)', async () => {
    const gate = createWebhookGate(1, 0, 1000);
    let finish!: () => void;
    const work = new Promise<void>((r) => (finish = r));
    const res = await gatedWebhook(
      'test',
      async (keep) => {
        keep(work);
        return NextResponse.json({ queued: true }, { status: 202 });
      },
      gate,
    );
    expect(res.status).toBe(202);
    expect(gate.stats().active).toBe(1);
    finish();
    await tick();
    expect(gate.stats().active).toBe(0);
  });

  it('suelta el lugar si el trabajo falla o el handler tira', async () => {
    const gate = createWebhookGate(1, 0, 1000);
    const work = Promise.reject(new Error('base'));
    work.catch(() => {});
    await gatedWebhook('test', async (keep) => (keep(work), NextResponse.json({})), gate);
    await tick();
    expect(gate.stats().active).toBe(0);
    await expect(gatedWebhook('test', async () => Promise.reject(new Error('x')), gate)).rejects.toThrow('x');
    expect(gate.stats().active).toBe(0);
  });
});
