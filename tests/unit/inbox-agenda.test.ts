/**
 * Inbox, la agenda del día (lib/inbox/agenda.ts): los calendarios que la persona conectó en Cal (acá el Google
 * Calendar falso), sin las direcciones de los invitados, solo los de la persona. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { upsertIntegration } from '@/lib/integrations';
import { GOOGLE_CALENDAR_PROVIDER } from '@/lib/google-calendar';
import { allDayDates, listGoogleEvents } from '@/lib/google-calendar';
import { FAKE_GOOGLE_ALLDAY, FAKE_GOOGLE_VOICE_EVENT_ID } from '@/lib/google-calendar-fake';
import { outlookAllDayDate } from '@/lib/outlook-calendar';
import { listCalendarEvents } from '@/lib/voice-calendar';
import { agendaFor, agendaWindow, inAgendaWindow, toAgendaEvent } from '@/lib/inbox/agenda';
import { allDayLast, allDayOn, localDay } from '@/components/inbox/agenda-day';
import { makeUser } from './helpers';

beforeEach(() => {
  process.env.CAL_GOOGLE_FAKE = '1';
});
afterEach(() => {
  delete process.env.CAL_GOOGLE_FAKE;
});

async function connect(userId: string, expiresAt = Date.now() + 3_600_000) {
  await upsertIntegration({
    userId,
    provider: GOOGLE_CALENDAR_PROVIDER,
    email: 'demo.google@fake-google.test',
    accessToken: 'fake-gcal-access-1',
    refreshToken: 'fake-gcal-refresh',
    expiresAt,
    scope: 'calendar.events calendar.freebusy',
  });
}

/** Una hora antes y seis después de ahora: el evento de ejemplo empieza 4 minutos después de cada pedido. */
const around = () => ({ from: new Date(Date.now() - 3_600_000), to: new Date(Date.now() + 6 * 3_600_000) });

describe('Inbox: agenda', () => {
  it('lo que viaja a la pantalla: sin direcciones, cuántos invitados y solo links https', () => {
    const e = toAgendaEvent({
      key: 'google:1',
      provider: 'google',
      title: 'x'.repeat(300),
      startsAt: '2026-12-01T10:00:00.000Z',
      endsAt: '2026-12-01T10:30:00.000Z',
      attendees: [
        { name: 'Ana', email: 'ana@example.test' },
        { name: '', email: 'bo@example.test' },
      ],
      meetingUrl: 'javascript:alert(1)',
      sessionId: 's1',
    });
    expect(e).toEqual({ key: 'google:1', provider: 'google', title: 'x'.repeat(200), startsAt: '2026-12-01T10:00:00.000Z', endsAt: '2026-12-01T10:30:00.000Z', meetingUrl: null, guests: 2, allDay: null });
    expect(JSON.stringify(e)).not.toContain('@');
    expect(toAgendaEvent({ key: 'cal:1', provider: 'cal', title: 'Intro', startsAt: 'a', endsAt: 'b', attendees: [], meetingUrl: 'https://meet.example.test/x', sessionId: null }).meetingUrl).toBe(
      'https://meet.example.test/x',
    );
  });

  it('la ventana: un día local (hasta 36 h), nada más', () => {
    expect(agendaWindow('2026-12-01T03:00:00.000Z', '2026-12-02T03:00:00.000Z')).not.toBeNull();
    expect(agendaWindow('2026-12-01T03:00:00.000Z', '2026-12-04T03:00:00.000Z')).toBeNull();
    expect(agendaWindow('2026-12-02T03:00:00.000Z', '2026-12-01T03:00:00.000Z')).toBeNull();
    expect(agendaWindow(null, '2026-12-01T03:00:00.000Z')).toBeNull();
    expect(agendaWindow('ayer', 'hoy')).toBeNull();
  });

  it('el día local de la pantalla: de medianoche a medianoche, con su fecha', () => {
    const now = new Date(2026, 11, 31, 23, 50);
    const today = localDay(0, now);
    expect(today.iso).toBe('2026-12-31');
    expect(today.from.getHours()).toBe(0);
    const tomorrow = localDay(1, now);
    expect(tomorrow.iso).toBe('2027-01-01');
    expect(tomorrow.from.getTime()).toBe(today.to.getTime());
    expect(localDay(-1, now).iso).toBe('2026-12-30');
  });

  it('con Google conectado: sus eventos; otra persona del mismo workspace no los ve', async () => {
    const ws = await makeUser('agenda-ws');
    const me = await makeUser('agenda-me');
    const other = await makeUser('agenda-other');
    await connect(me.id);

    const mine = await agendaFor(ws.id, me.id, around());
    expect(mine.connected).toEqual({ google: true, outlook: false });
    const demo = mine.events.find((e) => e.key === `google:${FAKE_GOOGLE_VOICE_EVENT_ID}`);
    expect(demo).toBeTruthy();
    expect(demo?.guests).toBe(1);
    expect(demo?.meetingUrl).toMatch(/^https:\/\/meet\.google\.com\//);
    expect(JSON.stringify(mine)).not.toContain('@');

    const theirs = await agendaFor(ws.id, other.id, around());
    expect(theirs).toEqual({ connected: { google: false, outlook: false }, events: [] });
  });

  it('solo lo que cae en la ventana', async () => {
    const ws = await makeUser('agenda-ws2');
    const me = await makeUser('agenda-me2');
    await connect(me.id);
    const far = { from: new Date(Date.now() + 2 * 86_400_000), to: new Date(Date.now() + 3 * 86_400_000) };
    const res = await agendaFor(ws.id, me.id, far);
    expect(res.events.some((e) => e.key === `google:${FAKE_GOOGLE_VOICE_EVENT_ID}`)).toBe(false);
  });

  it('todo el día: las fechas de Google y de Outlook, sin hora ni zona', () => {
    expect(allDayDates('2030-01-14', '2030-01-16')).toEqual({ start: '2030-01-14', end: '2030-01-16' });
    // Sin fin o con uno que no avanza: un día.
    expect(allDayDates('2030-01-15', undefined)).toEqual({ start: '2030-01-15', end: '2030-01-16' });
    expect(allDayDates('2030-01-15', '2030-01-15')).toEqual({ start: '2030-01-15', end: '2030-01-16' });
    expect(allDayDates('2030-01-15T10:00:00Z', undefined)).toBeNull();
    expect(allDayDates(undefined, '2030-01-16')).toBeNull();
    // Graph en UTC: la medianoche de la zona del evento llega corrida.
    expect(outlookAllDayDate({ dateTime: '2030-01-15T00:00:00.0000000' })).toBe('2030-01-15');
    expect(outlookAllDayDate({ dateTime: '2030-01-15T03:00:00.0000000' })).toBe('2030-01-15');
    expect(outlookAllDayDate({ dateTime: '2030-01-14T15:00:00.0000000' })).toBe('2030-01-15');
    expect(outlookAllDayDate({ dateTime: '2030-12-31T15:00:00.0000000' })).toBe('2031-01-01');
    expect(outlookAllDayDate(undefined)).toBeUndefined();
  });

  it('todo el día en la pantalla: los días locales que cubre y hasta cuándo', () => {
    const offsite = { start: '2030-01-14', end: '2030-01-16' };
    expect(allDayOn(offsite, '2030-01-13')).toBe(false);
    expect(allDayOn(offsite, '2030-01-14')).toBe(true);
    expect(allDayOn(offsite, '2030-01-15')).toBe(true);
    expect(allDayOn(offsite, '2030-01-16')).toBe(false);
    expect(allDayLast(offsite)).toBe('2030-01-15');
    expect(allDayLast({ start: '2030-01-15', end: '2030-01-16' })).toBeNull();
    expect(allDayLast({ start: '2030-12-31', end: '2031-01-02' })).toBe('2031-01-01');
  });

  it('la ventana del servidor: con hora, si se pisa; todo el día, con un día de margen para cualquier zona', () => {
    // El 15 de enero en Buenos Aires (UTC-3) y en Tokio (UTC+9).
    const ba = { from: new Date('2030-01-15T03:00:00.000Z'), to: new Date('2030-01-16T03:00:00.000Z') };
    const tokyo = { from: new Date('2030-01-14T15:00:00.000Z'), to: new Date('2030-01-15T15:00:00.000Z') };
    const day = (start: string, end: string) => ({ startsAt: `${start}T00:00:00.000Z`, endsAt: `${end}T00:00:00.000Z`, allDay: { start, end } });
    for (const w of [ba, tokyo]) {
      expect(inAgendaWindow(day('2030-01-15', '2030-01-16'), w)).toBe(true);
      expect(inAgendaWindow(day('2030-01-10', '2030-01-11'), w)).toBe(false);
      expect(inAgendaWindow(day('2030-01-20', '2030-01-21'), w)).toBe(false);
    }
    const timed = { startsAt: '2030-01-15T02:00:00.000Z', endsAt: '2030-01-15T02:30:00.000Z', allDay: null };
    expect(inAgendaWindow(timed, ba)).toBe(false);
    expect(inAgendaWindow(timed, tokyo)).toBe(true);
  });

  it('el Google falso con el token vencido (conectado hace más de una hora) sigue andando sin salir a Google', async () => {
    const ws = await makeUser('agenda-ws4');
    const me = await makeUser('agenda-me4');
    await connect(me.id, Date.now() - 60_000);
    const real = globalThis.fetch;
    const out = vi.fn(real);
    globalThis.fetch = out as typeof fetch;
    try {
      const res = await agendaFor(ws.id, me.id, around());
      expect(res.events.some((e) => e.key === `google:${FAKE_GOOGLE_VOICE_EVENT_ID}`)).toBe(true);
      expect(out.mock.calls.map((c) => String(c[0])).filter((u) => u.includes('googleapis.com'))).toEqual([]);
    } finally {
      globalThis.fetch = real;
    }
  });

  it('con Google conectado: los de todo el día solo en la agenda (Voice y Calls no los ven)', async () => {
    const ws = await makeUser('agenda-ws3');
    const me = await makeUser('agenda-me3');
    await connect(me.id);
    const window = { from: new Date('2030-01-15T03:00:00.000Z'), to: new Date('2030-01-16T03:00:00.000Z') };
    const res = await agendaFor(ws.id, me.id, window);
    const allDay = res.events.filter((e) => e.allDay);
    expect(allDay.map((e) => e.key).sort()).toEqual([`google:${FAKE_GOOGLE_ALLDAY.offsite.id}`, `google:${FAKE_GOOGLE_ALLDAY.holiday.id}`].sort());
    expect(allDay.find((e) => e.key === `google:${FAKE_GOOGLE_ALLDAY.offsite.id}`)?.allDay).toEqual({ start: '2030-01-14', end: '2030-01-16' });
    expect(allDay.every((e) => e.guests === 0 && e.meetingUrl === null)).toBe(true);

    expect((await listGoogleEvents(me.id, window.from, window.to)).some((e) => e.allDay)).toBe(false);
    const voice = await listCalendarEvents({ workspaceId: ws.id, personId: me.id, bookingScope: me.id }, { window, fresh: true });
    expect(voice.some((e) => e.allDay)).toBe(false);
  });
});
