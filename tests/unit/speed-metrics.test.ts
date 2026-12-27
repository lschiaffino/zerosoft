/**
 * Velocidad (lib/speed/, sección "Velocidad" de status.zerosoft.ai): los histogramas dan percentiles correctos, las
 * mediciones se guardan como mucho cada 15 minutos por instancia en una fila por día (nunca una por pedido ni por
 * aviso del navegador), lo público no lleva nada que identifique a nadie y el aviso del navegador no escribe en la base.
 * Días fijos lejos de hoy: no se cruza con lo que dejen otros tests.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureMigrated, getDb } from '@/lib/db';
import { BOUNDS, emptyHist, addTo, percentile } from '@/lib/speed/hist';
import { dayOf, FLUSH_MS, flushSpeed, flushSpeedIfDue, parseDay, pendingSpeed, recordSpeed, resetSpeedForTests } from '@/lib/speed/collector';
import { buildPublicSpeed, MIN_SAMPLES, publicSpeed } from '@/lib/speed/store';
import { SPEED_METRICS } from '@/lib/speed/catalog';
import { SPEED_LOG } from '@/content/speed-log';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', async (orig) => ({
  ...(await orig<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

/** Filas escritas por `fn` (sentencias y triggers), en la conexión de la app. */
async function rowsWritten(fn: () => Promise<unknown>): Promise<number> {
  const total = async () => Number(((await getDb().prepare('SELECT total_changes() AS n').get()) as { n: number }).n);
  const before = await total();
  await fn();
  return (await total()) - before;
}

const BASE = Date.UTC(2031, 0, 10, 0, 0, 0);

beforeAll(async () => {
  await ensureMigrated();
}, 120_000);
beforeEach(() => {
  resetSpeedForTests(BASE - FLUSH_MS);
  session.user = null;
});
afterEach(() => {
  resetSpeedForTests();
});

describe('histogramas', () => {
  it('percentiles dentro del balde y el tope para lo que se pasa', () => {
    const h = emptyHist();
    for (let i = 1; i <= 100; i++) addTo(h, i * 10); // 10..1000 ms, parejo
    const p50 = percentile(h, 0.5)!;
    const p95 = percentile(h, 0.95)!;
    expect(p50).toBeGreaterThanOrEqual(400);
    expect(p50).toBeLessThanOrEqual(500);
    expect(p95).toBeGreaterThanOrEqual(800);
    expect(p95).toBeLessThanOrEqual(1000);
    expect(percentile(emptyHist(), 0.5)).toBeNull();
    const slow = emptyHist();
    addTo(slow, 60_000);
    expect(percentile(slow, 0.5)).toBe(BOUNDS[BOUNDS.length - 1]);
    // Fuera de rango o inválido: no se anota.
    expect(addTo(h, -1)).toBe(false);
    expect(addTo(h, Number.NaN)).toBe(false);
    expect(addTo(h, 10 * 60_000)).toBe(false);
  });
});

describe('guardado', () => {
  it('miles de mediciones no escriben nada hasta el guardado; el guardado escribe una fila por día', async () => {
    const day = dayOf(BASE);
    await getDb().prepare('DELETE FROM speed_days WHERE day = ?').run(day);
    const writes = await rowsWritten(async () => {
      for (let i = 0; i < 5000; i++) {
        recordSpeed('lines.list', 50 + (i % 400), undefined, BASE + i);
        recordSpeed('lines.rum.open', 120 + (i % 300), i % 2 ? 'mobile' : 'desktop', BASE + i);
      }
    });
    expect(writes).toBe(0);
    const flushed = await rowsWritten(() => flushSpeed(BASE + 10_000));
    expect(flushed).toBe(1);
    const row = (await getDb().prepare('SELECT data, ver FROM speed_days WHERE day = ?').get(day)) as { data: string; ver: number };
    const data = parseDay(row.data);
    expect(Object.keys(data).sort()).toEqual(['lines.list', 'lines.rum.open:d', 'lines.rum.open:m']);
    expect(data['lines.list'].reduce((a, b) => a + b, 0)).toBe(5000);
    // Otra instancia (o el próximo guardado) suma sobre lo que hay.
    recordSpeed('lines.list', 80, undefined, BASE + 20_000);
    await flushSpeed(BASE + 20_000 + FLUSH_MS);
    const again = parseDay(((await getDb().prepare('SELECT data FROM speed_days WHERE day = ?').get(day)) as { data: string }).data);
    expect(again['lines.list'].reduce((a, b) => a + b, 0)).toBe(5001);
  });

  it('un día entero de tráfico escribe como mucho 96 filas por instancia (una cada 15 min)', async () => {
    const day = dayOf(BASE) + 1;
    const start = day * 86_400_000;
    resetSpeedForTests(start);
    await getDb().prepare('DELETE FROM speed_days WHERE day = ?').run(day);
    let rows = 0;
    // Un pedido cada 5 s todo el día, y el cron cada minuto: lo único que escribe es el guardado.
    for (let now = start; now < start + 86_400_000; now += 5_000) {
      recordSpeed('lines.poll', 40, undefined, now);
      if (now % 60_000 === 0) rows += await rowsWritten(() => flushSpeedIfDue(now));
    }
    expect(rows).toBeGreaterThan(0);
    expect(rows).toBeLessThanOrEqual(96);
  });

  it('si la base no contesta, lo medido queda pendiente para el próximo guardado', async () => {
    const day = dayOf(BASE) + 2;
    const now = day * 86_400_000 + 1000;
    recordSpeed('inbox.open', 90, undefined, now);
    const spy = vi.spyOn(getDb(), 'prepare').mockImplementation(() => {
      throw new Error('db down');
    });
    try {
      expect(await flushSpeed(now)).toBe(0);
    } finally {
      spy.mockRestore();
    }
    expect(pendingSpeed()[day]?.['inbox.open']?.reduce((a, b) => a + b, 0)).toBe(1);
  });

  it('una métrica que no está en el catálogo no se anota', () => {
    expect(recordSpeed('lines.open:chat-123', 10, undefined, BASE)).toBe(false);
    expect(recordSpeed('/app/lines/inbox/abc', 10, undefined, BASE)).toBe(false);
    expect(pendingSpeed()).toEqual({});
  });
});

describe('lo público', () => {
  it('solo ids del catálogo y números; nada de personas, chats ni URLs aunque la fila guardada traiga basura', () => {
    const day = dayOf(BASE);
    const h = emptyHist();
    for (let i = 0; i < 50; i++) addTo(h, 100 + i);
    const junk = {
      'lines.list': h,
      'lines.rum.open:m': h,
      'lines.open:7f0c1f5e-2f5b-4b1e-9a7a-1c2d3e4f5a6b': h,
      'user@example.com': h,
      '/es/app/lines/inbox/7f0c1f5e': h,
      'inbox.open': ['x', 'y'],
    };
    const out = buildPublicSpeed([{ day, data: JSON.stringify(junk) }], BASE + 3600_000);
    const json = JSON.stringify(out);
    expect(json).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
    expect(json).not.toMatch(/@|\/app\/|inbox\/|chat-/);
    const ids = new Set(SPEED_METRICS.map((m) => m.id));
    for (const r of out.rows) {
      expect(ids.has(r.id)).toBe(true);
      expect(Object.keys(r).sort()).toEqual(['app', 'budget', 'device', 'id', 'kind', 'today', 'trend', 'week']);
      expect(r.trend).toHaveLength(30);
    }
    const list = out.rows.find((r) => r.id === 'lines.list')!;
    expect(list.week?.n).toBe(50);
    expect(list.week!.p50).toBeGreaterThanOrEqual(100);
    expect(out.rows.find((r) => r.id === 'lines.rum.open' && r.device === 'mobile')!.week?.n).toBe(50);
    expect(out.rows.find((r) => r.id === 'lines.rum.open' && r.device === 'desktop')!.week).toBeNull();
    expect(out.rows.find((r) => r.id === 'inbox.open')!.week).toBeNull();
  });

  it(`menos de ${MIN_SAMPLES} mediciones no se publican`, () => {
    const day = dayOf(BASE);
    const h = emptyHist();
    for (let i = 0; i < MIN_SAMPLES - 1; i++) addTo(h, 100);
    const out = buildPublicSpeed([{ day, data: { 'lines.send': h } }], BASE);
    const row = out.rows.find((r) => r.id === 'lines.send')!;
    expect(row.week).toBeNull();
    expect(row.today).toBeNull();
    expect(row.trend.every((v) => v === null)).toBe(true);
  });

  it('la página lee hasta 30 filas, una por día', async () => {
    const out = await publicSpeed(BASE);
    expect(out.rows.length).toBe(SPEED_METRICS.reduce((n, m) => n + (m.kind === 'rum' ? 2 : 1), 0));
  });

  it('el registro de mejoras tiene número de PR y antes y después', () => {
    for (const e of SPEED_LOG) {
      expect(e.pr).toBeGreaterThan(0);
      expect(e.before && e.after).toBeTruthy();
      expect(e.title.en && e.title.es && e.title.pt).toBeTruthy();
    }
  });
});

describe('aviso del navegador (POST /api/status/speed)', () => {
  const post = async (body: unknown) => {
    const { POST } = await import('@/app/api/status/speed/route');
    return POST(new Request('http://zerosoft.test/api/status/speed', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
  };

  it('sin sesión, 401; con sesión suma en memoria sin escribir en la base y descarta lo desconocido', async () => {
    expect((await post({ d: 'm', s: [['lines.rum.open', 100]] })).status).toBe(401);
    session.user = { id: 'ws-speed', email: 'speed@test.local', name: 'speed', team: null, role: 'owner' };
    let res: Response | null = null;
    const writes = await rowsWritten(async () => {
      res = await post({ d: 'm', s: [['lines.rum.open', 100], ['lines.list', 50], ['nope', 1], ['lines.rum.send', -5], 'x', ['inbox.rum.inp', 180]] });
    });
    expect(writes).toBe(0);
    expect(res!.status).toBe(204);
    expect(res!.headers.get('x-recorded')).toBe('2');
    const today = Object.values(pendingSpeed())[0];
    expect(Object.keys(today).sort()).toEqual(['inbox.rum.inp:m', 'lines.rum.open:m']);
    expect((await post({ d: 'tablet', s: [] })).status).toBe(400);
  });
});
