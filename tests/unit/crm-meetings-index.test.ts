/**
 * CRM, página de Reuniones: el estado de la URL, los rangos de días en la zona
 * de quien mira, el armado de la semana y el listado con las miradas de
 * siempre (owner, miembro con "mine", otro workspace). Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { createActivity, createContact, createCompany } from '@/lib/crm';
import { ownerScopeFor, setMemberVisibility } from '@/lib/crm-visibility';
import { createView, listViewContext, sessionViewViewer } from '@/lib/crm-views';
import { DEFAULT_VIEWS, resolveViewState } from '@/lib/crm-views-shared';
import { listMeetings, listMeetingsInDays, listMeetingsInWeek, searchMeetings, type MeetingIndexContext } from '@/lib/crm-meetings-index';
import {
  addDays,
  addMonths,
  buildDays,
  buildWeek,
  calendarWindow,
  daysRangeUtc,
  localDay,
  meetingQuery,
  mondayOf,
  parseMeetingFilter,
  rangeBoundsUtc,
  spanQuery,
} from '@/lib/crm-meetings-shared';
import type { SessionUser } from '@/lib/session';
import type { TeamRole } from '@/lib/teams';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

describe('estado de la URL', () => {
  it('por defecto: lista de próximas, de la más cercana a la más lejana', () => {
    expect(parseMeetingFilter({})).toEqual({ view: 'list', range: 'upcoming', sort: 'start', span: 'week', owner: undefined, outcome: undefined, q: undefined, week: undefined, day: undefined, month: undefined });
  });

  it('las pasadas y todas, de la más reciente a la más vieja', () => {
    expect(parseMeetingFilter({ range: 'past' }).sort).toBe('-start');
    expect(parseMeetingFilter({ range: 'all' }).sort).toBe('-start');
    expect(parseMeetingFilter({ range: 'past', sort: 'subject' }).sort).toBe('subject');
  });

  it('ignora lo que no entiende', () => {
    const f = parseMeetingFilter({ view: 'gantt', range: 'yesterday', outcome: 'won', owner: 'a b;', sort: 'x', week: '2026-02-30', q: ['a', 'b'] });
    expect(f).toMatchObject({ view: 'list', range: 'upcoming', sort: 'start' });
    expect(f.outcome).toBeUndefined();
    expect(f.owner).toBeUndefined();
    expect(f.week).toBeUndefined();
    expect(f.q).toBeUndefined();
  });

  it('la semana del calendario empieza siempre en lunes', () => {
    // 2026-12-10 es jueves.
    expect(parseMeetingFilter({ view: 'calendar', week: '2026-12-10' }).week).toBe('2026-12-07');
    expect(mondayOf('2026-12-13')).toBe('2026-12-07');
    expect(mondayOf('2026-12-07')).toBe('2026-12-07');
  });

  it('meetingQuery reproduce el filtro sin los valores por defecto y aplica los cambios', () => {
    const f = parseMeetingFilter({ range: 'past', owner: 'me', outcome: 'none', q: ' demo ' });
    expect(meetingQuery(f)).toEqual({ range: 'past', owner: 'me', outcome: 'none', q: 'demo' });
    expect(meetingQuery(f, { owner: undefined, page: '2' })).toEqual({ range: 'past', outcome: 'none', q: 'demo', page: '2' });
    expect(meetingQuery(parseMeetingFilter({}))).toEqual({});
  });
});

describe('días en la zona de quien mira', () => {
  it('un día de Buenos Aires son 24 horas desde las 03:00 UTC', () => {
    expect(daysRangeUtc('2026-12-10', 1, 'America/Argentina/Buenos_Aires')).toEqual({ start: '2026-12-10 03:00:00', end: '2026-12-11 02:59:59' });
  });

  it('respeta el cambio de horario dentro de la semana', () => {
    // Nueva York pasa a horario de verano el domingo 2026-03-08.
    const r = daysRangeUtc('2026-03-02', 7, 'America/New_York');
    expect(r.start).toBe('2026-03-02 05:00:00');
    expect(r.end).toBe('2026-03-09 03:59:59');
  });

  it('las pestañas de fechas', () => {
    const now = new Date('2026-12-10T15:30:00Z');
    expect(rangeBoundsUtc('upcoming', 'UTC', now)).toEqual({ start: '2026-12-10 15:30:00' });
    expect(rangeBoundsUtc('past', 'UTC', now)).toEqual({ end: '2026-12-10 15:30:00' });
    expect(rangeBoundsUtc('today', 'UTC', now)).toEqual({ start: '2026-12-10 00:00:00', end: '2026-12-10 23:59:59' });
    expect(rangeBoundsUtc('week', 'UTC', now)).toEqual({ start: '2026-12-07 00:00:00', end: '2026-12-13 23:59:59' });
    expect(rangeBoundsUtc('all', 'UTC', now)).toEqual({});
    // A las 23:30 UTC en Tokio ya es el día siguiente.
    expect(localDay('Asia/Tokyo', new Date('2026-12-10T23:30:00Z'))).toBe('2026-12-11');
  });

  it('arma los siete días con sus reuniones en orden y marca hoy', () => {
    const items = [
      { id: 'b', at: '2026-12-08 18:00:00' },
      { id: 'a', at: '2026-12-08 13:00:00' },
      // 02:00 UTC del miércoles es martes a la noche en Buenos Aires.
      { id: 'c', at: '2026-12-09 02:00:00' },
      { id: 'out', at: '2026-12-20 10:00:00' },
    ];
    const week = buildWeek('2026-12-07', items, (i) => i.at, 'America/Argentina/Buenos_Aires', new Date('2026-12-08T15:00:00Z'));
    expect(week.map((d) => d.day)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
    expect(week[1].items.map((i) => i.id)).toEqual(['a', 'b', 'c']);
    expect(week.filter((d) => d.isToday).map((d) => d.day)).toEqual(['2026-12-08']);
    expect(week.flatMap((d) => d.items).map((i) => i.id)).not.toContain('out');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('calendario de día, semana y mes', () => {
  const tz = 'America/Argentina/Buenos_Aires';
  // Jueves 2026-12-10 a las 12:00 en Buenos Aires.
  const now = new Date('2026-12-10T15:00:00Z');

  it('lee el período y la fecha de la URL, e ignora lo que no entiende', () => {
    expect(parseMeetingFilter({ view: 'calendar', span: 'month', month: '2027-02' })).toMatchObject({ span: 'month', month: '2027-02' });
    expect(parseMeetingFilter({ view: 'calendar', span: 'day', day: '2026-12-31' })).toMatchObject({ span: 'day', day: '2026-12-31' });
    const bad = parseMeetingFilter({ span: 'year', month: '2027-13', day: '2026-02-30' });
    expect(bad).toMatchObject({ span: 'week', month: undefined, day: undefined });
    expect(meetingQuery(parseMeetingFilter({ view: 'calendar', span: 'month', month: '2027-02' }))).toEqual({ view: 'calendar', span: 'month', month: '2027-02' });
  });

  it('el día: sin fecha es hoy; anterior y siguiente cruzan el fin de mes y de año', () => {
    const today = calendarWindow({ span: 'day' }, tz, now);
    expect(today).toMatchObject({ span: 'day', from: '2026-12-10', days: 1, focus: '2026-12-10', isCurrent: true });
    const last = calendarWindow({ span: 'day', day: '2026-12-31' }, tz, now);
    expect(last).toMatchObject({ isCurrent: false, prev: { day: '2026-12-30' }, next: { day: '2027-01-01' } });
  });

  it('la semana: de lunes a domingo; sin fecha, la que contiene hoy', () => {
    expect(calendarWindow({ span: 'week' }, tz, now)).toMatchObject({ from: '2026-12-07', days: 7, focus: '2026-12-10', isCurrent: true });
    const other = calendarWindow({ span: 'week', week: '2026-12-28' }, tz, now);
    expect(other).toMatchObject({ from: '2026-12-28', focus: '2026-12-28', isCurrent: false, prev: { week: '2026-12-21' }, next: { week: '2027-01-04' } });
  });

  it('el mes: semanas completas de lunes a domingo, de 4 a 6 filas', () => {
    // Diciembre 2026 empieza martes y termina jueves: del lunes 30/11 al domingo 3/1, cinco semanas.
    const dec = calendarWindow({ span: 'month' }, tz, now);
    expect(dec).toMatchObject({ from: '2026-11-30', days: 35, month: '2026-12', focus: '2026-12-10', isCurrent: true });
    expect(dec.prev).toEqual({ month: '2026-11' });
    expect(dec.next).toEqual({ month: '2027-01' });
    // Febrero 2027 empieza lunes y termina domingo: cuatro semanas justas.
    expect(calendarWindow({ span: 'month', month: '2027-02' }, tz, now)).toMatchObject({ from: '2027-02-01', days: 28, focus: '2027-02-01', isCurrent: false });
    // Agosto 2027 empieza domingo: seis semanas.
    expect(calendarWindow({ span: 'month', month: '2027-08' }, tz, now)).toMatchObject({ from: '2027-07-26', days: 42 });
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
  });

  it('pasar de período mira el mismo día y limpia las fechas de los otros', () => {
    expect(spanQuery('day', '2026-12-10')).toEqual({ span: 'day', day: '2026-12-10', week: '', month: '' });
    expect(spanQuery('week', '2026-12-10')).toEqual({ span: '', day: '', week: '2026-12-07', month: '' });
    expect(spanQuery('month', '2026-12-10')).toEqual({ span: 'month', day: '', week: '', month: '2026-12' });
    // '' quita el param: de un mes a la semana no queda `span=month`.
    const month = parseMeetingFilter({ view: 'calendar', span: 'month', month: '2026-12' });
    expect(meetingQuery(month, spanQuery('week', '2026-12-10'))).toEqual({ view: 'calendar', week: '2026-12-07' });
  });

  it('el mes reparte las reuniones en sus días, incluidos los de los bordes', () => {
    const items = [
      { id: 'edge', at: '2026-11-30 15:00:00' },
      { id: 'mid', at: '2026-12-15 15:00:00' },
      // 01:00 UTC del 1/1 es todavía 31/12 en Buenos Aires.
      { id: 'eve', at: '2027-01-01 01:00:00' },
    ];
    const days = buildDays('2026-11-30', 35, items, (i) => i.at, tz, now);
    expect(days).toHaveLength(35);
    expect(days[0].items.map((i) => i.id)).toEqual(['edge']);
    expect(days.find((d) => d.day === '2026-12-31')?.items.map((i) => i.id)).toEqual(['eve']);
    expect(days.find((d) => d.isToday)?.day).toBe('2026-12-10');
  });
});

describe('listado de reuniones', () => {
  async function setup(label: string) {
    const w = await workspaceWithMember(label);
    const ws = w.owner.id;
    await setMemberVisibility(ws, 'mine');
    const company = await createCompany(ws, { name: 'Acme Meetings', ownerId: w.member.id });
    // La empresa de otro contacto del miembro es del dueño: el miembro no la ve.
    const ownersCompany = await createCompany(ws, { name: 'Zircon Private', ownerId: ws });
    const another = await createContact(ws, { firstName: 'Ana', lastName: 'Other', ownerId: w.member.id, companyId: ownersCompany.id });
    const mine = await createContact(ws, { firstName: 'Mina', lastName: 'Member', ownerId: w.member.id, companyId: company.id });
    const hidden = await createContact(ws, { firstName: 'Otto', lastName: 'Owner', ownerId: ws });
    const meeting = (subject: string, extra: Record<string, unknown>) => createActivity(ws, { type: 'meeting', subject, ...extra });
    const past = await meeting('Kickoff call', { dueAt: '2026-12-01 14:00', durationMin: 30, contactId: mine.id, ownerId: w.member.id, outcome: 'completed' });
    const soon = await meeting('Pricing review', { dueAt: '2026-12-11 15:00', durationMin: 45, contactId: mine.id, ownerId: w.member.id });
    const secret = await meeting('Board prep', { dueAt: '2026-12-11 16:00', contactId: hidden.id, ownerId: ws, outcome: 'scheduled' });
    const withHiddenCompany = await meeting('Intro call', { dueAt: '2026-11-01 10:00', contactId: another.id, ownerId: w.member.id, outcome: 'no_show' });
    // Una tarea no es una reunión.
    await createActivity(ws, { type: 'task', subject: 'Not a meeting', dueAt: '2026-12-11 10:00' });
    return { w, ws, past, soon, secret, company, withHiddenCompany };
  }

  type Setup = Awaited<ReturnType<typeof setup>>;
  const now = new Date('2026-12-10T12:00:00Z');
  async function ctxOf(u: SessionUser): Promise<MeetingIndexContext> {
    const personId = u.actingUser?.id ?? u.id;
    return {
      workspaceId: u.id,
      personId,
      ownerScope: await ownerScopeFor({ workspaceId: u.id, personId, role: u.role as TeamRole }),
      timeZone: 'UTC',
      now,
    };
  }
  async function subjects(u: SessionUser, state: Record<string, string> = {}) {
    const { rows } = await listMeetings(parseMeetingFilter(state), await ctxOf(u));
    return rows.map((r) => r.subject);
  }
  const owner = (s: Setup) => asOwner(s.w.owner);
  const member = (s: Setup) => asMember(s.w.owner, s.w.member);
  const stranger = (s: Setup) => asOwner(s.w.stranger);

  it('pestañas de fechas, orden y solo reuniones', async () => {
    const s = await setup('mtg-ranges');
    expect(await subjects(owner(s))).toEqual(['Pricing review', 'Board prep']);
    expect(await subjects(owner(s), { range: 'past' })).toEqual(['Kickoff call', 'Intro call']);
    expect(await subjects(owner(s), { range: 'all' })).toEqual(['Board prep', 'Pricing review', 'Kickoff call', 'Intro call']);
    expect(await subjects(owner(s), { range: 'all', sort: 'subject' })).toEqual(['Board prep', 'Intro call', 'Kickoff call', 'Pricing review']);
    expect(await subjects(owner(s), { range: 'week' })).toEqual(['Pricing review', 'Board prep']);
    const { rows, total } = await listMeetings(parseMeetingFilter({ range: 'all' }), await ctxOf(owner(s)), 1, 2);
    expect(rows).toHaveLength(2);
    expect(total).toBe(4);
  });

  it('filtros por resultado, responsable y texto (también el contacto y su empresa)', async () => {
    const s = await setup('mtg-filters');
    expect(await subjects(owner(s), { range: 'all', outcome: 'completed' })).toEqual(['Kickoff call']);
    expect(await subjects(owner(s), { range: 'all', outcome: 'none' })).toEqual(['Pricing review']);
    expect(await subjects(owner(s), { range: 'all', owner: s.w.member.id })).toEqual(['Pricing review', 'Kickoff call', 'Intro call']);
    expect(await subjects(owner(s), { range: 'all', owner: 'me' })).toEqual(['Board prep']);
    expect(await subjects(owner(s), { range: 'all', q: 'pricing' })).toEqual(['Pricing review']);
    expect(await subjects(owner(s), { range: 'all', q: 'Mina' })).toEqual(['Pricing review', 'Kickoff call']);
    // La empresa del contacto también cuenta, aunque la reunión no la tenga asociada.
    expect(await subjects(owner(s), { range: 'all', q: 'Acme' })).toEqual(['Pricing review', 'Kickoff call']);
    // Con el % no trae todo.
    expect(await subjects(owner(s), { range: 'all', q: '%' })).toEqual([]);
  });

  it('trae el inicio, la duración y los registros asociados', async () => {
    const s = await setup('mtg-fields');
    const { rows } = await listMeetings(parseMeetingFilter({}), await ctxOf(owner(s)));
    const row = rows.find((r) => r.id === s.soon.id)!;
    expect(row.starts_at).toBe('2026-12-11 15:00');
    expect(row.duration_min).toBe(45);
    expect(row.contact_name).toBe('Mina Member');
    expect(row.company_name).toBe('Acme Meetings');
  });

  it('un miembro con "mine" no ve las reuniones de registros ajenos, y otro workspace no ve nada', async () => {
    const s = await setup('mtg-scope');
    expect(await subjects(member(s), { range: 'all' })).toEqual(['Pricing review', 'Kickoff call', 'Intro call']);
    // La empresa del contacto que el miembro no ve: ni se muestra ni se encuentra por su nombre.
    expect(await subjects(owner(s), { range: 'all', q: 'Zircon' })).toEqual(['Intro call']);
    expect(await subjects(member(s), { range: 'all', q: 'Zircon' })).toEqual([]);
    const intro = (await listMeetings(parseMeetingFilter({ range: 'all' }), await ctxOf(member(s)))).rows.find((r) => r.id === s.withHiddenCompany.id);
    expect(intro?.company_name).toBeNull();
    expect(await subjects(member(s), { range: 'all', q: 'Board' })).toEqual([]);
    expect(await subjects(stranger(s), { range: 'all' })).toEqual([]);
    const week = await listMeetingsInWeek(parseMeetingFilter({ view: 'calendar' }), await ctxOf(member(s)), '2026-12-07');
    expect(week.rows.map((r) => r.subject)).toEqual(['Pricing review']);
    expect(week.truncated).toBe(false);
  });

  it('la semana trae solo las reuniones de esos siete días', async () => {
    const s = await setup('mtg-week');
    const ctx = await ctxOf(owner(s));
    const thisWeek = await listMeetingsInWeek(parseMeetingFilter({ view: 'calendar' }), ctx, '2026-12-07');
    expect(thisWeek.rows.map((r) => r.subject)).toEqual(['Pricing review', 'Board prep']);
    const lastWeek = await listMeetingsInWeek(parseMeetingFilter({ view: 'calendar' }), ctx, '2026-11-30');
    expect(lastWeek.rows.map((r) => r.subject)).toEqual(['Kickoff call']);
    const filtered = await listMeetingsInWeek(parseMeetingFilter({ view: 'calendar', outcome: 'scheduled' }), ctx, '2026-12-07');
    expect(filtered.rows.map((r) => r.subject)).toEqual(['Board prep']);
  });

  it('un día y un mes traen solo las reuniones de esos días', async () => {
    const s = await setup('mtg-days');
    const ctx = await ctxOf(owner(s));
    const day = await listMeetingsInDays(parseMeetingFilter({ view: 'calendar', span: 'day' }), ctx, '2026-12-11', 1);
    expect(day.rows.map((r) => r.subject)).toEqual(['Pricing review', 'Board prep']);
    const before = await listMeetingsInDays(parseMeetingFilter({ view: 'calendar', span: 'day' }), ctx, '2026-12-10', 1);
    expect(before.rows).toEqual([]);
    const month = await listMeetingsInDays(parseMeetingFilter({ view: 'calendar', span: 'month' }), ctx, '2026-11-30', 35);
    expect(month.rows.map((r) => r.subject).sort()).toEqual(['Board prep', 'Kickoff call', 'Pricing review'].sort());
  });

  it('Cmd+K encuentra reuniones sin registro asociado, de cualquier fecha, con las reglas de la lista', async () => {
    const s = await setup('mtg-cmdk');
    const loose = await createActivity(s.ws, { type: 'meeting', subject: 'Loose standup', dueAt: '2026-10-01 09:00', ownerId: s.w.member.id });
    const found = await searchMeetings('loose', await ctxOf(owner(s)));
    expect(found.map((r) => r.id)).toEqual([loose.id]);
    expect(found[0].contact_id ?? null).toBeNull();
    // Las más recientes primero, pasadas y futuras.
    expect((await searchMeetings('call', await ctxOf(owner(s)))).map((r) => r.subject)).toEqual(['Kickoff call', 'Intro call']);
    // Las que el miembro no ve, tampoco las encuentra; otro workspace, ninguna.
    expect((await searchMeetings('board', await ctxOf(member(s)))).length).toBe(0);
    expect((await searchMeetings('loose', await ctxOf(stranger(s)))).length).toBe(0);
    expect(await searchMeetings('   ', await ctxOf(owner(s)))).toEqual([]);
    expect((await searchMeetings('a', await ctxOf(owner(s)), 2)).length).toBe(2);
  });
});

describe('vistas guardadas de reuniones', () => {
  it('las pestañas de fechas son las vistas por defecto; Próximas se abre sin `sv`', async () => {
    expect(DEFAULT_VIEWS.meetings.map((d) => d.key)).toEqual(['upcoming', 'today', 'week', 'past', 'all']);
    const w = await workspaceWithMember('mtg-views-default');
    const viewer = await sessionViewViewer(asOwner(w.owner));
    const ctx = await listViewContext(viewer, 'meetings', undefined, new Set());
    expect(ctx.activeKey).toBe('upcoming');
    expect(ctx.tabs.map((x) => x.key)).toEqual(['upcoming', 'today', 'week', 'past', 'all']);
    expect((await listViewContext(viewer, 'meetings', 'past', new Set())).activeQuery).toEqual({ range: 'past' });
    // Un `sv` que no existe cae en la primera.
    expect((await listViewContext(viewer, 'meetings', 'nope', new Set())).activeKey).toBe('upcoming');
  });

  it('guarda fechas, filtros y orden; la lista o el calendario no son de la vista', async () => {
    const w = await workspaceWithMember('mtg-views-save');
    const viewer = await sessionViewViewer(asOwner(w.owner));
    const res = await createView(viewer, {
      entity: 'meetings',
      name: 'Mis pasadas sin resultado',
      query: { range: 'past', owner: 'me', outcome: 'none', q: 'demo', sort: 'subject', view: 'calendar', span: 'month', bucket: 'today' },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.view.query).toEqual({ range: 'past', owner: 'me', outcome: 'none', q: 'demo', sort: 'subject' });
    const ctx = await listViewContext(viewer, 'meetings', res.view.id, new Set());
    expect(ctx.activeKey).toBe(res.view.id);
    // Abierta en el calendario: la URL pone la lista o el calendario, la vista el resto.
    const { state, modified } = resolveViewState('meetings', { sv: res.view.id, view: 'calendar' }, ctx.activeQuery);
    expect(modified).toBe(false);
    expect(parseMeetingFilter({ view: 'calendar', ...state })).toMatchObject({ view: 'calendar', range: 'past', owner: 'me', outcome: 'none', q: 'demo', sort: 'subject' });
    // Con "la URL manda" (m=1), quitar un filtro de la vista la deja modificada.
    const cleared = resolveViewState('meetings', { sv: res.view.id, m: '1', range: 'past', sort: 'subject' }, ctx.activeQuery);
    expect(cleared.state).toEqual({ range: 'past', sort: 'subject' });
    expect(cleared.modified).toBe(true);
    // Otro workspace no la ve.
    const stranger = await sessionViewViewer(asOwner(w.stranger));
    expect((await listViewContext(stranger, 'meetings', res.view.id, new Set())).activeKey).toBe('upcoming');
  });
});
