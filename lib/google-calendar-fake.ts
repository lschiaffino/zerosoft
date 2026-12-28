/**
 * Google Calendar falso para tests y demo de Cal: un `fetch` que imita lo que
 * usa lib/google-calendar.ts (calendarList, freeBusy, events) con calendarios
 * en memoria, más el OAuth (el "consentimiento" vuelve directo al callback).
 * Solo con CAL_GOOGLE_FAKE=1 y además NODE_ENV=test o DEMO_MODE=true (mismo
 * patrón que MS_GRAPH_FAKE). En producción nunca.
 *
 * Calendarios: el principal (vacío), "Team" (un evento ocupado mañana de 13 a
 * 14 UTC) y "Holidays" (solo lectura).
 *
 * Para Voice, la lista de eventos del principal (GET /calendars/primary/events)
 * suma una invitación de otra persona que no bloquea horarios
 * (transparency: transparent, como un evento "disponible"): "Pricing review"
 * con Ana, que siempre empieza 4 minutos después del pedido. No está en
 * freeBusy, así que no cambia los horarios de Cal.
 */
export const FAKE_GOOGLE_VOICE_EVENT_ID = 'fake-gcal-voice-1';
/**
 * Para Inbox: la invitación de la cuenta de Gmail de prueba (lib/inbox/gmail.ts, invite.ics) está en el calendario
 * principal con este UID; se encuentra pidiendo events?iCalUID= y se responde con PATCH. La respuesta queda por token
 * (cada conexión de prueba tiene el suyo), así una prueba no ve lo que respondió otra. No está en freeBusy ni en la
 * lista por fechas.
 */
export const FAKE_GOOGLE_INVITE_UID = 'fake-invite-1@example.test';
export const FAKE_GOOGLE_INVITE_EVENT_ID = 'fake-gcal-invite-1';
const FAKE_INVITE_ORGANIZER = 'lucia@example.test';
export const FAKE_GOOGLE_VOICE_GUEST = 'ana@fake-guest.test';
/**
 * Para la agenda de Inbox: eventos de todo el día en el principal, en fechas fijas lejos de hoy (las pruebas fijan
 * el reloj del navegador ahí): "Offsite" del 14 al 15 de enero de 2030 (dos días) y "Holiday" el 15. Como en
 * Google, son "disponible" (transparent): no están en freeBusy, no cambian los horarios de Cal.
 */
export const FAKE_GOOGLE_ALLDAY = {
  offsite: { id: 'fake-gcal-allday-1', start: '2030-01-14', end: '2030-01-16' },
  holiday: { id: 'fake-gcal-allday-2', start: '2030-01-15', end: '2030-01-16' },
} as const;

export const FAKE_GOOGLE_EMAIL = 'demo.google@fake-google.test';
export const FAKE_GOOGLE_TEAM_CALENDAR = 'team@group.fake-google.test';
export const FAKE_GOOGLE_HOLIDAYS_CALENDAR = 'holidays@group.fake-google.test';
const API = 'https://www.googleapis.com/calendar/v3';

export function fakeGoogleCalendarAllowed(): boolean {
  if (process.env.CAL_GOOGLE_FAKE !== '1') return false;
  return process.env.NODE_ENV === 'test' || process.env.DEMO_MODE === 'true';
}

interface FakeEvent {
  id: string;
  calendarId: string;
  /** ISO con hora; en uno de todo el día, la fecha (YYYY-MM-DD, `end` exclusivo). */
  start: string;
  end: string;
  allDay?: boolean;
  summary: string;
  hangoutLink?: string;
  attendees?: Array<{ email: string; displayName?: string; self?: boolean; responseStatus?: string }>;
}

function voiceDemoEvent(): FakeEvent {
  const start = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 4 * 60_000);
  return {
    id: FAKE_GOOGLE_VOICE_EVENT_ID,
    calendarId: FAKE_GOOGLE_EMAIL,
    start: start.toISOString(),
    end: new Date(start.getTime() + 30 * 60_000).toISOString(),
    summary: 'Pricing review',
    hangoutLink: 'https://meet.google.com/fak-voic-xyz',
    attendees: [
      { email: FAKE_GOOGLE_EMAIL, self: true, responseStatus: 'accepted' },
      { email: FAKE_GOOGLE_VOICE_GUEST, displayName: 'Ana Guest', responseStatus: 'accepted' },
    ],
  };
}

/**
 * "Team sync" del calendario Team: siempre mañana (UTC) de 13 a 14, calculado en cada pedido. Si se fijara
 * una vez por proceso, una corrida que cruza la medianoche UTC lo dejaba en "hoy" y los tests que piden
 * los horarios de mañana no lo veían.
 */
function teamSyncEvent(): FakeEvent {
  const tomorrow = new Date(Date.now() + 86_400_000);
  tomorrow.setUTCHours(13, 0, 0, 0);
  return {
    id: 'fake-gcal-team-1',
    calendarId: FAKE_GOOGLE_TEAM_CALENDAR,
    start: tomorrow.toISOString(),
    end: new Date(tomorrow.getTime() + 3_600_000).toISOString(),
    summary: 'Team sync',
  };
}

const g = globalThis as unknown as { __zsFakeGcal?: { seq: number; events: FakeEvent[]; invite: Map<string, string> } };

/** Eventos que Cal creó en el Google falso, y la respuesta a la invitación de Inbox de cada token. */
function state(): { seq: number; events: FakeEvent[]; invite: Map<string, string> } {
  g.__zsFakeGcal ??= { seq: 0, events: [], invite: new Map() };
  g.__zsFakeGcal.invite ??= new Map();
  return g.__zsFakeGcal;
}

function inviteItem(token: string) {
  return {
    id: FAKE_GOOGLE_INVITE_EVENT_ID,
    status: 'confirmed',
    iCalUID: FAKE_GOOGLE_INVITE_UID,
    organizer: { email: FAKE_INVITE_ORGANIZER },
    attendees: [
      { email: FAKE_GOOGLE_EMAIL, self: true, responseStatus: state().invite.get(token) ?? 'needsAction' },
      { email: FAKE_INVITE_ORGANIZER, organizer: true, responseStatus: 'accepted' },
    ],
  };
}

function allDayEvents(): FakeEvent[] {
  return [
    { ...FAKE_GOOGLE_ALLDAY.offsite, calendarId: FAKE_GOOGLE_EMAIL, allDay: true, summary: 'Offsite' },
    { ...FAKE_GOOGLE_ALLDAY.holiday, calendarId: FAKE_GOOGLE_EMAIL, allDay: true, summary: 'Holiday' },
  ];
}

/** Eventos del Google falso: los fijos más los que creó Cal (para tests). Sin los de todo el día (no ocupan). */
export function fakeGoogleEvents(): FakeEvent[] {
  return [teamSyncEvent(), ...state().events];
}

export function fakeGoogleTokens(): { access_token: string; refresh_token: string; expires_in: number; scope: string } {
  return {
    access_token: `fake-gcal-access-${Date.now()}`,
    refresh_token: 'fake-gcal-refresh',
    expires_in: 3600,
    scope:
      'openid email https://www.googleapis.com/auth/calendar.freebusy https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  };
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

export async function fakeGoogleFetch(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const auth = new Headers(init.headers).get('authorization') ?? '';
  if (!auth.startsWith('Bearer fake-gcal-access')) return json({ error: { code: 401 } }, 401);
  if (!url.href.startsWith(API)) return json({ error: { code: 404 } }, 404);
  const s = state();
  const method = (init.method ?? 'GET').toUpperCase();
  const path = url.pathname.replace('/calendar/v3', '');

  if (path === '/users/me/calendarList') {
    return json({
      items: [
        { id: FAKE_GOOGLE_EMAIL, summary: FAKE_GOOGLE_EMAIL, primary: true, accessRole: 'owner' },
        { id: FAKE_GOOGLE_TEAM_CALENDAR, summary: 'Team', accessRole: 'writer' },
        { id: FAKE_GOOGLE_HOLIDAYS_CALENDAR, summary: 'Holidays', accessRole: 'reader' },
      ],
    });
  }
  if (path === '/freeBusy' && method === 'POST') {
    const body = JSON.parse(String(init.body ?? '{}')) as { timeMin: string; timeMax: string; items: Array<{ id: string }> };
    const from = Date.parse(body.timeMin);
    const to = Date.parse(body.timeMax);
    const calendars: Record<string, { busy: Array<{ start: string; end: string }> }> = {};
    for (const item of body.items ?? []) {
      const id = item.id === 'primary' ? FAKE_GOOGLE_EMAIL : item.id;
      calendars[item.id] = {
        busy: fakeGoogleEvents()
          .filter((e) => e.calendarId === id && Date.parse(e.start) < to && Date.parse(e.end) > from)
          .map((e) => ({ start: e.start, end: e.end })),
      };
    }
    return json({ calendars });
  }
  const create = /^\/calendars\/([^/]+)\/events$/.exec(path);
  // La invitación de Inbox, buscada por su UID (solo en el principal).
  if (create && method === 'GET' && url.searchParams.has('iCalUID')) {
    const primary = decodeURIComponent(create[1]) === 'primary' || decodeURIComponent(create[1]) === FAKE_GOOGLE_EMAIL;
    return json({ items: primary && url.searchParams.get('iCalUID') === FAKE_GOOGLE_INVITE_UID ? [inviteItem(auth)] : [] });
  }
  if (create && method === 'GET') {
    const calendarId = decodeURIComponent(create[1]) === 'primary' ? FAKE_GOOGLE_EMAIL : decodeURIComponent(create[1]);
    const from = Date.parse(url.searchParams.get('timeMin') ?? '');
    const to = Date.parse(url.searchParams.get('timeMax') ?? '');
    // Los de todo el día, como en Google: en la zona del calendario (acá UTC).
    const list = [...fakeGoogleEvents(), ...(calendarId === FAKE_GOOGLE_EMAIL ? [voiceDemoEvent(), ...allDayEvents()] : [])]
      .filter((e) => e.calendarId === calendarId && Date.parse(e.start) < to && Date.parse(e.end) > from)
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    return json({
      items: list.map((e) => ({
        id: e.id,
        status: 'confirmed',
        summary: e.summary,
        start: e.allDay ? { date: e.start } : { dateTime: e.start },
        end: e.allDay ? { date: e.end } : { dateTime: e.end },
        ...(e.allDay ? { transparency: 'transparent' } : {}),
        ...(e.hangoutLink ? { hangoutLink: e.hangoutLink } : {}),
        ...(e.attendees ? { attendees: e.attendees } : {}),
      })),
    });
  }
  if (create && method === 'POST') {
    const body = JSON.parse(String(init.body ?? '{}')) as {
      summary?: string;
      start?: { dateTime: string };
      end?: { dateTime: string };
      conferenceData?: unknown;
    };
    s.seq += 1;
    const calendarId = decodeURIComponent(create[1]) === 'primary' ? FAKE_GOOGLE_EMAIL : decodeURIComponent(create[1]);
    const ev: FakeEvent = {
      id: `fake-gcal-event-${s.seq}`,
      calendarId,
      start: body.start?.dateTime ?? '',
      end: body.end?.dateTime ?? '',
      summary: body.summary ?? '',
      ...(body.conferenceData ? { hangoutLink: `https://meet.google.com/fak-${String(s.seq).padStart(4, '0')}-xyz` } : {}),
    };
    s.events.push(ev);
    return json(ev);
  }
  const one = /^\/calendars\/([^/]+)\/events\/([^/]+)$/.exec(path);
  if (one && decodeURIComponent(one[2]) === FAKE_GOOGLE_INVITE_EVENT_ID && method === 'PATCH') {
    const body = JSON.parse(String(init.body ?? '{}')) as { attendees?: Array<{ self?: boolean; responseStatus?: string }> };
    const mine = body.attendees?.find((a) => a.self)?.responseStatus;
    if (mine) s.invite.set(auth, mine);
    return json(inviteItem(auth));
  }
  if (one) {
    const i = s.events.findIndex((e) => e.id === decodeURIComponent(one[2]));
    if (i < 0) return json({ error: { code: 404 } }, 404);
    if (method === 'DELETE') {
      s.events.splice(i, 1);
      return new Response(null, { status: 204 });
    }
    if (method === 'PATCH') {
      const body = JSON.parse(String(init.body ?? '{}')) as { start?: { dateTime: string }; end?: { dateTime: string } };
      if (body.start) s.events[i].start = body.start.dateTime;
      if (body.end) s.events[i].end = body.end.dateTime;
      return json(s.events[i]);
    }
  }
  return json({ error: { code: 404, path } }, 404);
}
