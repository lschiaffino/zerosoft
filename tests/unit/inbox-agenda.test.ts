/**
 * Inbox, la agenda del día (lib/inbox/agenda.ts): los calendarios que la persona conectó en Cal (acá el Google
 * Calendar falso), sin las direcciones de los invitados, solo los de la persona. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { upsertIntegration } from '@/lib/integrations';
import { GOOGLE_CALENDAR_PROVIDER } from '@/lib/google-calendar';
import { FAKE_GOOGLE_VOICE_EVENT_ID } from '@/lib/google-calendar-fake';
import { agendaFor, agendaWindow, toAgendaEvent } from '@/lib/inbox/agenda';
import { localDay } from '@/components/inbox/agenda-day';
import { makeUser } from './helpers';

beforeEach(() => {
  process.env.CAL_GOOGLE_FAKE = '1';
});
afterEach(() => {
  delete process.env.CAL_GOOGLE_FAKE;
});

async function connect(userId: string) {
  await upsertIntegration({
    userId,
    provider: GOOGLE_CALENDAR_PROVIDER,
    email: 'demo.google@fake-google.test',
    accessToken: 'fake-gcal-access-1',
    refreshToken: 'fake-gcal-refresh',
    expiresAt: Date.now() + 3_600_000,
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
    expect(e).toEqual({ key: 'google:1', provider: 'google', title: 'x'.repeat(200), startsAt: '2026-12-01T10:00:00.000Z', endsAt: '2026-12-01T10:30:00.000Z', meetingUrl: null, guests: 2 });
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
});
