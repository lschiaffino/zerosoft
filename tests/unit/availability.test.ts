import { afterAll, describe, expect, it, vi } from 'vitest';
import { availabilityText, dayKey, daysWindow, freeSlots, insertBlock, mergeSlots, workDays, zoneLabel } from '@/lib/availability';
import { busyFor, busyWindow } from '@/lib/inbox/agenda';
import { EXTERNAL_BUSY_DEADLINE_MS, createBlockedSlot, registerBusyProvider, withDeadline } from '@/lib/calendar';
import { upsertIntegration } from '@/lib/integrations';
import { GOOGLE_CALENDAR_PROVIDER } from '@/lib/google-calendar';
import { makeUser } from './helpers';

describe('availability: lo ocupado de la persona (lib/inbox/agenda.ts busyFor)', () => {
  it('sus bloqueos de Cal y su Google Calendar, solo horarios; nada de otra persona', async () => {
    process.env.CAL_GOOGLE_FAKE = '1';
    try {
      const a = await makeUser();
      const b = await makeUser();
      const from = new Date(Date.now() + 2 * 86_400_000);
      const start = new Date(Math.floor(from.getTime() / 3_600_000) * 3_600_000 + 3_600_000);
      const end = new Date(start.getTime() + 3_600_000);
      await createBlockedSlot(a.id, { startsAt: start.toISOString(), endsAt: end.toISOString(), reason: 'privado' });
      const window = { from: new Date(start.getTime() - 86_400_000), to: new Date(end.getTime() + 86_400_000) };

      const mine = await busyFor(a.id, window);
      expect(mine.connected).toBe(false);
      expect(mine.busy).toContainEqual({ start: start.getTime(), end: end.getTime() });
      // Solo inicio y fin: ni el motivo ni títulos viajan.
      expect(Object.keys(mine.busy[0]).sort()).toEqual(['end', 'start']);

      const other = await busyFor(b.id, window);
      expect(other.busy).not.toContainEqual({ start: start.getTime(), end: end.getTime() });

      await upsertIntegration({
        userId: a.id,
        provider: GOOGLE_CALENDAR_PROVIDER,
        email: 'demo.google@fake-google.test',
        accessToken: 'fake-gcal-access-1',
        refreshToken: 'fake-gcal-refresh',
        expiresAt: Date.now() + 3_600_000,
        scope: 'calendar.events calendar.freebusy',
      });
      const connected = await busyFor(a.id, window);
      expect(connected.connected).toBe(true);
      expect(connected.incomplete).toBe(false);
    } finally {
      delete process.env.CAL_GOOGLE_FAKE;
    }
  });
});

describe('availability: un calendario externo que no contesta', () => {
  it('withDeadline: el resultado si llega, el de respaldo si no', async () => {
    await expect(withDeadline(Promise.resolve(1), 50, () => 2)).resolves.toBe(1);
    await expect(withDeadline(new Promise<number>(() => {}), 20, () => 2)).resolves.toBe(2);
  });

  it('colgado: lo ocupado vuelve igual al rato, marcado como incompleto (antes esperaba sin fin)', async () => {
    const a = await makeUser();
    let calls = 0;
    // Como un Google o un Outlook que no responde: nunca termina. Solo para esta persona.
    registerBusyProvider((userId) => {
      if (userId !== a.id) return Promise.resolve([]);
      calls += 1;
      return new Promise(() => {});
    });
    const from = new Date(Date.now() + 86_400_000);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const pending = busyFor(a.id, { from, to: new Date(from.getTime() + 86_400_000) });
      // Hasta que se le pregunta al calendario colgado (antes van las consultas a la base).
      while (calls === 0) await new Promise((r) => setImmediate(r));
      vi.advanceTimersByTime(EXTERNAL_BUSY_DEADLINE_MS);
      const res = await pending;
      expect(res.incomplete).toBe(true);
      expect(res.busy).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});

/** "Compartir disponibilidad" (lib/availability.ts): días hábiles, horarios libres y el texto que va al campo. */
describe('availability', () => {
  // La zona va antes de armar las fechas de abajo (se arman al recolectar los tests, antes de beforeAll).
  const tz = process.env.TZ;
  process.env.TZ = 'America/Argentina/Buenos_Aires';
  afterAll(() => {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  });

  // Viernes 4 de diciembre de 2026, 10:00 en Buenos Aires (UTC-3).
  const friday10 = new Date(2026, 11, 4, 10, 0);
  const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();

  it('cinco días hábiles desde hoy, sin fines de semana, y la página siguiente sigue', () => {
    expect(workDays(0, friday10).map(dayKey)).toEqual(['2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']);
    expect(workDays(1, friday10).map(dayKey)).toEqual(['2026-12-11', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']);
  });

  it('hoy no cuenta si ya terminó el horario, ni un sábado', () => {
    expect(dayKey(workDays(0, new Date(2026, 11, 4, 17, 50))[0])).toBe('2026-12-07');
    expect(dayKey(workDays(0, new Date(2026, 11, 5, 9))[0])).toBe('2026-12-07');
  });

  it('la ventana va de la medianoche del primer día a la del día después del último', () => {
    const w = daysWindow(workDays(0, friday10));
    expect(w.from.getTime()).toBe(at(4, 0));
    expect(w.to.getTime()).toBe(at(11, 0));
    // El servidor acepta esa ventana (hasta 9 días) y no una más larga.
    expect(busyWindow(w.from.toISOString(), w.to.toISOString())).not.toBeNull();
    expect(busyWindow(w.from.toISOString(), new Date(at(14, 0)).toISOString())).toBeNull();
    expect(busyWindow('nope', w.to.toISOString())).toBeNull();
  });

  it('bloques de 30 minutos de 9 a 18, sin lo ocupado ni lo que ya pasó', () => {
    const monday = new Date(2026, 11, 7);
    const all = freeSlots(monday, [], friday10.getTime());
    expect(all).toHaveLength(18);
    expect(all[0]).toEqual({ start: at(7, 9), end: at(7, 9, 30) });
    expect(all[17]).toEqual({ start: at(7, 17, 30), end: at(7, 18) });

    const busy = [{ start: at(7, 10, 15), end: at(7, 11) }];
    const free = freeSlots(monday, busy, friday10.getTime()).map((s) => new Date(s.start).getHours() * 60 + new Date(s.start).getMinutes());
    expect(free).not.toContain(10 * 60);
    expect(free).not.toContain(10 * 60 + 30);
    expect(free).toContain(9 * 60 + 30);
    expect(free).toContain(11 * 60);

    // Hoy a las 10:00: lo que empieza en menos de 15 minutos ya no se ofrece.
    const today = freeSlots(new Date(2026, 11, 4), [], friday10.getTime());
    expect(today[0].start).toBe(at(4, 10, 30));
  });

  it('junta los bloques seguidos', () => {
    expect(
      mergeSlots([
        { start: at(7, 10), end: at(7, 10, 30) },
        { start: at(7, 9, 30), end: at(7, 10) },
        { start: at(7, 15), end: at(7, 15, 30) },
      ]),
    ).toEqual([
      { start: at(7, 9, 30), end: at(7, 10, 30) },
      { start: at(7, 15), end: at(7, 15, 30) },
    ]);
  });

  it('el texto: la introducción y un renglón por día con sus horarios', () => {
    const text = availabilityText(
      [
        { start: at(8, 15), end: at(8, 15, 30) },
        { start: at(7, 9, 30), end: at(7, 10) },
        { start: at(7, 10), end: at(7, 10, 30) },
        { start: at(7, 14), end: at(7, 14, 30) },
      ],
      'en-US',
      'Here are some times that work for me (GMT-3):',
    );
    const lines = text.split('\n');
    expect(lines[0]).toBe('Here are some times that work for me (GMT-3):');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toMatch(/^Mon, Dec 7: 9:30\sAM – 10:30\sAM, 2:00\sPM – 2:30\sPM$/);
    expect(lines[2]).toMatch(/^Tue, Dec 8: 3:00\sPM – 3:30\sPM$/);
    // En español, con la hora de 24 horas.
    const es = availabilityText([{ start: at(7, 9, 30), end: at(7, 10) }], 'es', 'Estos horarios me quedan bien:');
    expect(es.split('\n')[1]).toMatch(/9:30 – 10:00$/);
  });

  it('la zona en corto, para que quien lee sepa de qué hora se habla', () => {
    expect(zoneLabel('en-US', friday10, 'UTC')).toBe('UTC');
    expect(zoneLabel('en-US', friday10)).toBe('GMT-3');
  });

  it('se inserta en renglones propios donde está el cursor', () => {
    expect(insertBlock('', 'A\nB', 0)).toEqual({ text: 'A\nB', caret: 3 });
    expect(insertBlock('Hi!', 'A', 3)).toEqual({ text: 'Hi!\nA', caret: 5 });
    expect(insertBlock('Hi! Thanks', 'A', 4)).toEqual({ text: 'Hi! \nA\nThanks', caret: 6 });
    expect(insertBlock('Hi!\n', 'A', 4)).toEqual({ text: 'Hi!\nA', caret: 5 });
    // Con texto seleccionado, lo reemplaza.
    expect(insertBlock('Hi! XX bye', 'A', 4, 6)).toEqual({ text: 'Hi! \nA\n bye', caret: 6 });
  });
});
