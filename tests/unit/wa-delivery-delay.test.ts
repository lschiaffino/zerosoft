/**
 * Una línea de WhatsApp que recibe en tandas atrasadas (lib/wa-delivery-delay.ts): la detección en el webhook, el
 * reinicio automático con espera y tope, la recuperación de lo que pudo perderse, el aviso para volver a vincular
 * en Inbox y Lines y el resumen interno de estado. Con el WhatsApp falso; nombres y números inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { accountDto, getAccountById } from '@/lib/inbox/core';
import { connectWhatsapp } from '@/lib/inbox/whatsapp';
import { connectNumber, createNumber, delayedNumbers, getNumberRowById, toNumberDto } from '@/lib/groups';
import { evolutionProvider } from '@/lib/groups-provider-bridge';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import type { InboundEvent } from '@/lib/groups-provider';
import {
  BURST_GAP_MS,
  EPISODE_MS,
  LATE_MIN,
  MAX_RESTARTS,
  SYNC_AFTER_MS,
  healStep,
  isFlagged,
  lagsOf,
  needsRelink,
  nextDelay,
  noteInboundBatch,
  parseDelay,
  runDelayHealing,
  summarizeDelivery,
  type DelayState,
  type HealTarget,
} from '@/lib/wa-delivery-delay';
import { checkWaDelivery } from '@/lib/status/checks';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  resetFakeProvider();
});
afterEach(() => vi.unstubAllEnvs());

const MIN = 60_000;
const T0 = Date.parse('2026-12-15T12:00:00.000Z');
const uid = () => Math.random().toString(36).slice(2, 10);

function msg(sentAt: number, over: Partial<Extract<InboundEvent, { type: 'message' }>> = {}): InboundEvent {
  return {
    type: 'message',
    chatId: '5491100007001@s.whatsapp.net',
    isGroup: false,
    fromMe: false,
    senderPhone: '5491100007001',
    senderName: 'Julieta Prueba',
    providerMessageId: `m-${uid()}`,
    body: 'hola',
    timestamp: new Date(sentAt).toISOString(),
    ...over,
  };
}

/** Lo que pasa en una línea trabada: cada 50 minutos llega de golpe lo retenido, con mensajes de hasta 50 minutos atrás. */
const burst = (at: number) => [msg(at - 45 * MIN), msg(at - 20 * MIN), msg(at - 1 * MIN)];

describe('detección (puro)', () => {
  it('solo cuentan los mensajes recibidos en vivo: lo propio y el historial no', () => {
    const now = T0;
    const lags = lagsOf([msg(now - 30 * MIN), msg(now - 30 * MIN, { fromMe: true }), msg(now - 30 * MIN, { history: true }), { type: 'presence', chatId: 'x', who: '', state: 'composing' } as InboundEvent], now);
    expect(lags).toEqual([30]);
  });

  it('una tanda atrasada sola no abre el aviso (puede ser un reinicio del gateway); la segunda, sí, con el reinicio ya', () => {
    const first = nextDelay(null, lagsOf(burst(T0), T0), T0) as DelayState;
    expect(first).toMatchObject({ bursts: 1, restarts: 0, maxMin: 45 });
    expect(isFlagged(first, T0)).toBe(false);
    // La misma tanda en otra llamada al webhook, segundos después: no se escribe nada.
    expect(nextDelay(first, [30], T0 + 20_000)).toBeUndefined();
    const t2 = T0 + 50 * MIN;
    const second = nextDelay(first, lagsOf(burst(t2), t2), t2) as DelayState;
    expect(second).toMatchObject({ bursts: 2, next: new Date(t2).toISOString() });
    expect(isFlagged(second, t2)).toBe(true);
  });

  it('un mensaje a tiempo bastante después de la última tanda cierra el episodio; uno pegado a la tanda, no', () => {
    const s = nextDelay(null, [LATE_MIN + 1], T0) as DelayState;
    expect(nextDelay(s, [0.2], T0 + 60_000)).toBeUndefined();
    expect(nextDelay(s, [0.2], T0 + BURST_GAP_MS + 1)).toBeNull();
    // Sin episodio, un mensaje a tiempo no escribe.
    expect(nextDelay(null, [0.2], T0)).toBeUndefined();
  });

  it('tres horas sin tandas atrasadas: el aviso se apaga y la próxima tanda abre un episodio nuevo', () => {
    const s: DelayState = { since: new Date(T0).toISOString(), last: new Date(T0).toISOString(), bursts: 4, maxMin: 50, restarts: 3 };
    expect(isFlagged(s, T0 + EPISODE_MS)).toBe(false);
    expect(nextDelay(s, [20], T0 + EPISODE_MS)).toMatchObject({ bursts: 1, restarts: 0 });
  });

  it('el aviso de volver a vincular sale cuando los reinicios no alcanzaron, o enseguida si el gateway no sabe reiniciar', () => {
    const s: DelayState = { since: new Date(T0).toISOString(), last: new Date(T0).toISOString(), bursts: 2, maxMin: 50, restarts: 1 };
    expect(needsRelink(s, T0, true)).toBe(false);
    expect(needsRelink(s, T0, false)).toBe(true);
    expect(needsRelink({ ...s, restarts: MAX_RESTARTS }, T0, true)).toBe(true);
    expect(parseDelay('no es json')).toBeNull();
  });
});

describe('curarse sola (puro)', () => {
  it('reinicia enseguida, a los 10 y a los 20 minutos más; recupera 2 minutos después de cada reinicio; después, nada', () => {
    let s: DelayState = { since: new Date(T0).toISOString(), last: new Date(T0).toISOString(), bursts: 2, maxMin: 50, restarts: 0, next: new Date(T0).toISOString() };
    const restartsAt: number[] = [];
    const syncsAt: number[] = [];
    for (let t = T0; t < T0 + 90 * MIN; t += MIN) {
      // Una tanda atrasada cada 50 minutos mantiene el episodio abierto.
      if ((t - T0) % (50 * MIN) === 0 && t > T0) s = nextDelay(s, [40], t) as DelayState;
      const step = healStep(s, t, true);
      if (step.action === 'restart') restartsAt.push((t - T0) / MIN);
      if (step.action === 'sync') {
        syncsAt.push((t - T0) / MIN);
        expect(step.from).toBe(Date.parse(s.restartedAt as string) - 90 * MIN);
      }
      if (step.action === 'restart' || step.action === 'sync') s = step.state;
    }
    expect(restartsAt).toEqual([0, 10, 30]);
    expect(syncsAt).toEqual([2, 12, 32]);
    expect(s.restarts).toBe(MAX_RESTARTS);
    expect(needsRelink(s, T0 + 60 * MIN, true)).toBe(true);
  });

  it('sin gateway que reinicie no hace nada; un episodio viejo se borra', () => {
    const s: DelayState = { since: new Date(T0).toISOString(), last: new Date(T0).toISOString(), bursts: 2, maxMin: 50, restarts: 0, next: new Date(T0).toISOString() };
    expect(healStep(s, T0, false)).toEqual({ action: 'none' });
    expect(healStep(s, T0 + EPISODE_MS, true)).toEqual({ action: 'clear' });
    expect(healStep(null, T0, true)).toEqual({ action: 'clear' });
  });
});

describe('Lines: webhook, aviso y cron', () => {
  async function line(): Promise<string> {
    const u = await makeUser('wa-delay-lines');
    const n = await createNumber(u.id, u.id, { provider: 'fake' });
    await connectNumber(u.id, n.id);
    await getDb().prepare("UPDATE groups_numbers SET status = 'connected' WHERE id = ?").run(n.id);
    return n.id;
  }

  it('dos tandas atrasadas muestran el aviso en la bandeja y en Ajustes; un mensaje en vivo lo saca', async () => {
    const id = await line();
    const row = async () => (await getNumberRowById(id))!;
    await noteInboundBatch('lines', await row(), burst(T0), T0);
    const after1 = await row();
    expect(parseDelay(after1.wa_delay)).toMatchObject({ bursts: 1 });
    expect(after1.wa_last_inbound_at).toBe(new Date(T0).toISOString());
    expect(toNumberDto(after1).deliveryDelay).toBeNull();

    // La misma tanda en otra llamada: ni el episodio ni la hora del último mensaje cambian (no se escribe).
    await noteInboundBatch('lines', after1, burst(T0 + 10_000), T0 + 10_000);
    expect((await row()).wa_delay).toBe(after1.wa_delay);
    expect((await row()).wa_last_inbound_at).toBe(after1.wa_last_inbound_at);

    const t2 = T0 + 50 * MIN;
    await noteInboundBatch('lines', await row(), burst(t2), t2);
    // El WhatsApp falso no sabe reiniciar: el aviso sale ya.
    const ws = (await getDb().prepare('SELECT user_id FROM groups_numbers WHERE id = ?').get(id)) as { user_id: string };
    vi.useFakeTimers({ now: t2 + MIN, toFake: ['Date'] });
    try {
      expect(toNumberDto(await row()).deliveryDelay).toEqual({ maxMin: 45 });
      expect(await delayedNumbers(ws.user_id)).toEqual([expect.objectContaining({ id, maxMin: 45 })]);
    } finally {
      vi.useRealTimers();
    }

    const t3 = t2 + 10 * MIN;
    await noteInboundBatch('lines', await row(), [msg(t3 - 10_000)], t3);
    expect((await row()).wa_delay).toBe('');
  });

  it('una escritura vieja no pisa una nueva (compare-and-set sobre lo leído)', async () => {
    const id = await line();
    const stale = (await getNumberRowById(id))!;
    await noteInboundBatch('lines', stale, burst(T0), T0);
    const fresh = (await getNumberRowById(id))!.wa_delay;
    // Otro webhook con la fila leída antes: no cambia nada.
    await noteInboundBatch('lines', stale, burst(T0 + 50 * MIN), T0 + 50 * MIN);
    expect((await getNumberRowById(id))!.wa_delay).toBe(fresh);
  });

  it('el cron reinicia la línea con tope y espera, recupera lo perdido y no repite un reinicio ya reclamado', async () => {
    const id = await line();
    await getDb().prepare("UPDATE groups_numbers SET provider = 'evolution' WHERE id = ?").run(id);
    const s: DelayState = { since: new Date(T0).toISOString(), last: new Date(T0).toISOString(), bursts: 2, maxMin: 50, restarts: 0, next: new Date(T0).toISOString() };
    await getDb().prepare('UPDATE groups_numbers SET wa_delay = ? WHERE id = ?').run(JSON.stringify(s), id);
    const calls: string[] = [];
    const ingested: InboundEvent[][] = [];
    const recovered = [msg(T0 - 30 * MIN)];
    const target: HealTarget = {
      provider: {
        restart: async () => void calls.push('restart'),
        recentMessages: async (from, to, limit) => {
          calls.push(`recent ${to - from} ${limit}`);
          return recovered;
        },
      },
      ingest: async (events) => void ingested.push(events),
    };
    const resolve = async (app: string, rid: string) => (app === 'lines' && rid === id ? target : null);
    await runDelayHealing({ now: T0, resolve });
    // Mismo minuto otra vez (dos crons superpuestos): el reinicio ya está reclamado.
    await runDelayHealing({ now: T0, resolve });
    expect(calls).toEqual(['restart']);
    await runDelayHealing({ now: T0 + SYNC_AFTER_MS, resolve });
    expect(calls).toEqual(['restart', `recent ${(90 * MIN + SYNC_AFTER_MS) / 1000} 300`]);
    expect(ingested).toEqual([recovered]);
    expect(parseDelay((await getNumberRowById(id))!.wa_delay)).toMatchObject({ restarts: 1, sync: false });
  });
});

describe('Inbox: webhook y aviso', () => {
  it('la cuenta de WhatsApp lleva el aviso cuando recibe en tandas y el gateway no lo pudo curar', async () => {
    const u = await makeUser('wa-delay-inbox');
    const { account } = await connectWhatsapp(u.id);
    await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(account.id);
    const now = Date.now();
    await noteInboundBatch('inbox', (await getAccountById(account.id))!, burst(now - 50 * MIN), now - 50 * MIN);
    await noteInboundBatch('inbox', (await getAccountById(account.id))!, burst(now), now);
    expect(accountDto((await getAccountById(account.id))!).deliveryDelay).toEqual({ maxMin: 45 });
  });
});

describe('Evolution: reiniciar y recuperar', () => {
  it('reinicia con /instance/restart y trata { error: true } como fallo', async () => {
    const seen: Array<{ url: string; method: string; body?: string }> = [];
    let reply: unknown = { instance: { state: 'connecting' } };
    const fetch = async (url: string, init?: RequestInit) => {
      seen.push({ url, method: String(init?.method), body: init?.body as string | undefined });
      return new Response(JSON.stringify(reply), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const p = evolutionProvider({ baseUrl: 'https://evo.example.com', apiKey: 'k', session: 'zs-test' }, { fetch });
    await p.restart!();
    expect(seen[0]).toMatchObject({ url: 'https://evo.example.com/instance/restart/zs-test', method: 'POST' });
    reply = { error: true, message: 'Error: not connected' };
    await expect(p.restart!()).rejects.toThrow();
  });

  it('pide los mensajes de la ventana a findMessages y los devuelve en orden, como eventos en vivo', async () => {
    let body: Record<string, unknown> = {};
    const rec = (id: string, ts: number) => ({ key: { remoteJid: '5491100007002@s.whatsapp.net', fromMe: false, id }, pushName: 'Ana Prueba', message: { conversation: 'hola' }, messageTimestamp: ts, messageType: 'conversation' });
    const fetch = async (_url: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ messages: { total: 2, pages: 1, currentPage: 1, records: [rec('B', 1_797_000_200), rec('A', 1_797_000_100)] } }), { status: 200 });
    };
    const p = evolutionProvider({ baseUrl: 'https://evo.example.com', apiKey: 'k', session: 'zs-test' }, { fetch });
    const events = await p.recentMessages!(1_797_000_000, 1_797_005_400, 300);
    expect(body).toEqual({ where: { messageTimestamp: { gte: new Date(1_797_000_000_000).toISOString(), lte: new Date(1_797_005_400_000).toISOString() } }, offset: 300, page: 1 });
    expect(events.map((e) => (e.type === 'message' ? [e.providerMessageId, !!e.history] : null))).toEqual([
      ['A', false],
      ['B', false],
    ]);
  });
});

describe('estado interno', () => {
  it('resume sin identificar líneas y se degrada solo si alguna necesita volver a vincularse', async () => {
    const now = T0;
    const late: DelayState = { since: new Date(now).toISOString(), last: new Date(now).toISOString(), bursts: 2, maxMin: 50, restarts: MAX_RESTARTS };
    const s = summarizeDelivery(
      [
        { provider: 'managed', wa_delay: JSON.stringify(late), wa_last_inbound_at: new Date(now - 10 * MIN).toISOString() },
        { provider: 'managed', wa_delay: '', wa_last_inbound_at: new Date(now - 3 * 60 * MIN).toISOString() },
        { provider: 'evolution', wa_delay: '', wa_last_inbound_at: null },
      ],
      now,
    );
    expect(s).toEqual({ lines: 3, late: 1, relink: 1, inboundUnder1h: 1, inbound1to6h: 1, inboundOver6h: 0, inboundUnknown: 1 });
    const r = await checkWaDelivery();
    expect(['up', 'degraded']).toContain(r.status);
    expect(r.detail).toMatch(/^\d+ lines; late \d+; relink \d+; last inbound/);
  });
});
