/**
 * Inbox, la tarjeta de una invitación de calendario (lib/inbox/invite-ics.ts, lib/inbox/invite.ts): leer el .ics,
 * buscar el evento en el Google Calendar conectado en Cal (el falso), responder, marcar choques y que solo la dueña del
 * correo lo vea. Cuenta de Gmail de prueba (INBOX_FAKE=1) y Google falso (CAL_GOOGLE_FAKE=1). Datos inventados.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { upsertIntegration } from '@/lib/integrations';
import { GOOGLE_CALENDAR_PROVIDER } from '@/lib/google-calendar';
import { FAKE_GOOGLE_VOICE_EVENT_ID } from '@/lib/google-calendar-fake';
import { connectFakeGmail, syncGmail } from '@/lib/inbox/gmail';
import { overlapping, parseInvite } from '@/lib/inbox/invite-ics';
import { inviteAttachmentIndex } from '@/lib/inbox/invite';
import { hasInvite } from '@/components/inbox/invite-match';
import { asMember, asOwner, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

const ICS = [
  'BEGIN:VCALENDAR',
  'METHOD:REQUEST',
  'BEGIN:VTIMEZONE',
  'TZID:America/Argentina/Buenos_Aires',
  'END:VTIMEZONE',
  'BEGIN:VEVENT',
  'UID:abc-123@example.test',
  'DTSTART;TZID=America/Argentina/Buenos_Aires:20261210T100000',
  'DTEND;TZID=America/Argentina/Buenos_Aires:20261210T110000',
  'SUMMARY:Revisión del contrato\\, versión 2',
  'LOCATION:Oficina\\; piso 3',
  'DESCRIPTION:Entrá acá: https://meet.google.com/abc-defg-hij\\nGracias',
  'ORGANIZER;CN="Gómez, Lucía":mailto:Lucia@Example.test',
  'ATTENDEE;CN=Lucía;PARTSTAT=ACCEPTED:mailto:lucia@example.test',
  'ATTENDEE;CN=Yo;PARTSTAT=TENTATIVE;RSVP=TRUE:mailto:me@example.test',
  'ATTENDEE;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:otro@exam',
  ' ple.test',
  'BEGIN:VALARM',
  'TRIGGER:-PT10M',
  'DESCRIPTION:Recordatorio',
  'END:VALARM',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

describe('leer una invitación (.ics)', () => {
  it('el primer evento: título, hora con su zona, lugar, quién organiza, invitados y el link de la reunión', () => {
    const inv = parseInvite(ICS)!;
    expect(inv.uid).toBe('abc-123@example.test');
    expect(inv.method).toBe('REQUEST');
    expect(inv.title).toBe('Revisión del contrato, versión 2');
    // 10:00 en Buenos Aires (UTC-3) = 13:00 UTC.
    expect(inv.start.toISOString()).toBe('2026-12-10T13:00:00.000Z');
    expect(inv.end.toISOString()).toBe('2026-12-10T14:00:00.000Z');
    expect(inv.allDay).toBe(false);
    expect(inv.location).toBe('Oficina; piso 3');
    expect(inv.meetingUrl).toBe('https://meet.google.com/abc-defg-hij');
    expect(inv.organizer).toEqual({ name: 'Gómez, Lucía', email: 'lucia@example.test' });
    expect(inv.attendees).toEqual([
      { name: 'Lucía', email: 'lucia@example.test', partstat: 'accepted' },
      { name: 'Yo', email: 'me@example.test', partstat: 'tentative' },
      // Una línea doblada (RFC 5545) se vuelve a unir.
      { name: '', email: 'otro@example.test', partstat: 'needsAction' },
    ]);
    expect(inv.cancelled).toBe(false);
  });

  it('todo el día, duración, cancelaciones y lo que no es una invitación', () => {
    const allDay = parseInvite('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:d1\r\nDTSTART;VALUE=DATE:20261224\r\nSUMMARY:Feriado\r\nEND:VEVENT\r\nEND:VCALENDAR')!;
    expect(allDay.allDay).toBe(true);
    expect(allDay.end.getTime() - allDay.start.getTime()).toBe(86_400_000);
    const dur = parseInvite('BEGIN:VEVENT\nUID:d2\nDTSTART:20261210T100000Z\nDURATION:PT45M\nEND:VEVENT')!;
    expect(dur.end.toISOString()).toBe('2026-12-10T10:45:00.000Z');
    expect(parseInvite('BEGIN:VCALENDAR\nMETHOD:CANCEL\nBEGIN:VEVENT\nUID:d3\nDTSTART:20261210T100000Z\nEND:VEVENT')!.cancelled).toBe(true);
    expect(parseInvite('BEGIN:VEVENT\nUID:d4\nDTSTART:20261210T100000Z\nSTATUS:CANCELLED\nEND:VEVENT')!.cancelled).toBe(true);
    // Un link que no es https no se ofrece para entrar.
    expect(parseInvite('BEGIN:VEVENT\nUID:d5\nDTSTART:20261210T100000Z\nURL:javascript:alert(1)\nEND:VEVENT')!.meetingUrl).toBeNull();
    expect(parseInvite('Archivo de ejemplo')).toBeNull();
    expect(parseInvite('BEGIN:VEVENT\nSUMMARY:sin uid\nDTSTART:20261210T100000Z\nEND:VEVENT')).toBeNull();
    expect(parseInvite('')).toBeNull();
  });

  it('qué se pisa con la invitación', () => {
    const ev = (s: string, e: string) => ({ startsAt: `2026-12-10T${s}:00.000Z`, endsAt: `2026-12-10T${e}:00.000Z` });
    const list = [ev('09:00', '10:00'), ev('09:30', '10:30'), ev('10:59', '12:00'), ev('11:00', '12:00')];
    expect(overlapping(new Date('2026-12-10T10:00:00Z'), new Date('2026-12-10T11:00:00Z'), list)).toEqual([list[1], list[2]]);
  });

  it('cuál adjunto es la invitación (mismo criterio en el servidor y en la pantalla)', () => {
    const meta = (attachments: Array<{ name: string; type: string }>) => JSON.stringify({ attachments: attachments.map((a, i) => ({ ...a, part: String(i), size: 10 })) });
    expect(inviteAttachmentIndex(meta([{ name: 'a.pdf', type: 'application/pdf' }, { name: 'invite.ics', type: 'text/calendar' }]))).toBe(1);
    expect(inviteAttachmentIndex(meta([{ name: 'cita.ICS', type: 'application/octet-stream' }]))).toBe(0);
    expect(inviteAttachmentIndex(meta([{ name: 'x', type: 'application/ics' }]))).toBe(0);
    expect(inviteAttachmentIndex(meta([{ name: 'a.pdf', type: 'application/pdf' }]))).toBe(-1);
    expect(inviteAttachmentIndex('no json')).toBe(-1);
    expect(inviteAttachmentIndex(null)).toBe(-1);
    expect(hasInvite([{ name: 'invite.ics', type: 'text/calendar; method=REQUEST' }])).toBe(true);
    expect(hasInvite([{ name: 'a.pdf', type: 'application/pdf' }])).toBe(false);
    expect(hasInvite(undefined)).toBe(false);
  });
});

describe('la tarjeta de la invitación: solo la dueña del correo, con su calendario', () => {
  let w: AccessWorkspace;
  let messageId = '';

  beforeEach(() => {
    vi.stubEnv('INBOX_FAKE', '1');
    vi.stubEnv('CAL_GOOGLE_FAKE', '1');
    session.user = null;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    session.user = null;
  });

  beforeAll(async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    w = await workspaceWithMember('ib-invite');
    const { getAccount } = await import('@/lib/inbox/core');
    const created = await connectFakeGmail(w.member.id);
    await syncGmail(await getAccount(w.member.id, created.id));
    const row = (await getDb()
      .prepare("SELECT m.id FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.owner_id = ? AND t.external_id = 'fake-t4'")
      .get(w.member.id)) as { id: string };
    messageId = row.id;
    vi.unstubAllEnvs();
  });

  async function get() {
    const { GET } = await import('@/app/api/inbox/invite/route');
    return GET(new Request(`http://localhost/api/inbox/invite?message=${encodeURIComponent(messageId)}`));
  }
  async function post(response: string) {
    const { POST } = await import('@/app/api/inbox/invite/route');
    return POST(new Request('http://localhost/api/inbox/invite', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: messageId, response }) }));
  }

  it('anónimo 401; otro workspace, otra persona del equipo y el owner del workspace 404', async () => {
    expect((await get()).status).toBe(401);
    expect((await post('accepted')).status).toBe(401);
    for (const user of [asOwner(w.stranger), asMember(w.owner, w.friend), asOwner(w.owner)]) {
      session.user = user;
      expect((await get()).status).toBe(404);
      expect((await post('accepted')).status).toBe(404);
    }
  });

  it('sin calendario conectado: la invitación se lee, sin responder desde acá', async () => {
    session.user = asMember(w.owner, w.member);
    const res = await get();
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ reason: 'no_calendar', respondVia: null, myStatus: 'needsAction', cancelled: false, organizer: { email: 'lucia@example.test' }, guests: 1 });
    expect((await post('accepted')).status).toBe(409);
    expect((await post('maybe')).status).toBe(400);
  });

  it('con Google conectado: choques con la agenda, Sí / Quizás / No y la respuesta queda', async () => {
    await upsertIntegration({
      userId: w.member.id,
      provider: GOOGLE_CALENDAR_PROVIDER,
      email: 'demo.google@fake-google.test',
      accessToken: `fake-gcal-access-invite-${w.member.id}`,
      refreshToken: 'fake-gcal-refresh',
      expiresAt: Date.now() + 3_600_000,
      scope: 'calendar.events calendar.freebusy',
    });
    session.user = asMember(w.owner, w.member);
    const first = (await (await get()).json()) as { reason: string | null; respondVia: string; myStatus: string; conflicts: Array<{ title: string }> };
    expect(first.reason).toBeNull();
    expect(first.respondVia).toBe('google');
    expect(first.myStatus).toBe('needsAction');
    // El evento de ejemplo del Google falso (empieza a los 4 minutos) se pisa con la invitación (a los 15).
    expect(first.conflicts.length).toBeGreaterThanOrEqual(1);
    expect(FAKE_GOOGLE_VOICE_EVENT_ID).toBeTruthy();

    const res = await post('tentative');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, myStatus: 'tentative' });
    expect(((await (await get()).json()) as { myStatus: string }).myStatus).toBe('tentative');
    expect(((await (await post('declined')).json()) as { myStatus: string }).myStatus).toBe('declined');
    expect(((await (await get()).json()) as { myStatus: string }).myStatus).toBe('declined');
  });
});
