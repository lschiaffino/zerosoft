/**
 * Inbox, "Insertar mi disponibilidad" al escribir un correo (components/inbox/agenda-day.ts,
 * components/inbox/availability.ts): los huecos libres de 9 a 18 en los próximos días hábiles, sin lo que ya pasó, y
 * sin inventar disponibilidad si no hay calendario conectado. Fechas fijas en hora local (no depende de la hora).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { availabilityLines, freeWindows, localDay, nextWorkdays } from '@/components/inbox/agenda-day';
import { loadAvailability } from '@/components/inbox/availability';

/** Un evento ese día (local) de hh:mm a hh:mm. */
const ev = (day: Date, from: string, to: string) => {
  const at = (hm: string) => {
    const [h, m] = hm.split(':').map(Number);
    return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).toISOString();
  };
  return { startsAt: at(from), endsAt: at(to) };
};
const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const spans = (list: Array<{ from: Date; to: Date }>) => list.map((s) => `${hm(s.from)}-${hm(s.to)}`);

// Martes 8 de diciembre de 2026, hora local.
const TUE = new Date(2026, 11, 8);

describe('huecos libres', () => {
  it('de 9 a 18 sin los eventos (que se pisan o se tocan), y sin los huecos de menos de 30 minutos', () => {
    const busy = [ev(TUE, '10:00', '11:00'), ev(TUE, '10:30', '12:00'), ev(TUE, '12:15', '13:00'), ev(TUE, '17:45', '19:00'), ev(TUE, '07:00', '08:00')];
    expect(spans(freeWindows(busy, TUE))).toEqual(['09:00-10:00', '13:00-17:45']);
  });

  it('hoy, desde la próxima media hora', () => {
    const now = new Date(2026, 11, 8, 14, 10);
    expect(spans(freeWindows([ev(TUE, '15:00', '16:00')], TUE, { now }))).toEqual(['14:30-15:00', '16:00-18:00']);
    // Pasado el horario, nada.
    expect(freeWindows([], TUE, { now: new Date(2026, 11, 8, 18, 5) })).toEqual([]);
  });

  it('un día lleno no ofrece nada; un horario distinto se respeta', () => {
    expect(freeWindows([ev(TUE, '08:00', '19:00')], TUE)).toEqual([]);
    expect(spans(freeWindows([], TUE, { startHour: 8, endHour: 12 }))).toEqual(['08:00-12:00']);
  });

  it('los próximos días hábiles saltan el fin de semana', () => {
    // Viernes 11: viernes, lunes 14, martes 15.
    const fri = new Date(2026, 11, 11, 10);
    expect(nextWorkdays(3, fri).map((o) => localDay(o, fri).iso)).toEqual(['2026-12-11', '2026-12-14', '2026-12-15']);
  });

  it('el texto: una línea por día con sus huecos, hasta tres', () => {
    const day = (h: number) => new Date(2026, 11, 8, h);
    const lines = availabilityLines(
      [
        { day: TUE, spans: [1, 2, 3, 4].map((h) => ({ from: day(8 + h * 2), to: day(9 + h * 2) })) },
        { day: new Date(2026, 11, 9), spans: [] },
      ],
      'en-US',
      (a, b) => `${a} to ${b}`,
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^- Tue, Dec 8: /);
    expect(lines[0].split(', ').length).toBe(4); // "Tue, Dec 8: …" más los tres huecos separados por coma
    expect(lines[0]).toContain(' to ');
  });
});

describe('cargar la disponibilidad', () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubAgenda(body: (from: Date) => unknown, status = 200) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const from = new Date(new URL(url, 'http://x').searchParams.get('from') ?? '');
        return new Response(JSON.stringify(body(from)), { status, headers: { 'content-type': 'application/json' } });
      }),
    );
  }

  it('con calendario: los primeros tres días hábiles con huecos', async () => {
    const now = new Date(2026, 11, 8, 8, 0);
    stubAgenda((from) => ({ connected: { google: true, outlook: false }, events: from.getDate() === 9 ? [ev(from, '08:00', '19:00')] : [] }));
    const r = await loadAvailability('en-US', (a, b) => `${a}-${b}`, now);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // El miércoles 9 está lleno: martes 8, jueves 10 y viernes 11.
    expect(r.lines.map((l) => /Dec (\d+)/.exec(l)?.[1])).toEqual(['8', '10', '11']);
  });

  it('sin calendario conectado no inventa disponibilidad; si falla, lo dice', async () => {
    const now = new Date(2026, 11, 8, 8, 0);
    stubAgenda(() => ({ connected: { google: false, outlook: false }, events: [] }));
    expect(await loadAvailability('en-US', (a, b) => `${a}-${b}`, now)).toEqual({ ok: false, code: 'availability_no_calendar' });
    stubAgenda(() => ({ error: 'unauthorized' }), 401);
    expect(await loadAvailability('en-US', (a, b) => `${a}-${b}`, now)).toEqual({ ok: false, code: 'availability_failed' });
    stubAgenda((from) => ({ connected: { google: true, outlook: false }, events: [ev(from, '00:00', '23:59')] }));
    expect(await loadAvailability('en-US', (a, b) => `${a}-${b}`, now)).toEqual({ ok: false, code: 'availability_none' });
  });
});
