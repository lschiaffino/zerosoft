/**
 * CRM, página de Llamadas: el estado de la URL, los rangos de fechas en la zona
 * de quien mira y el listado con las miradas de siempre (owner, miembro con
 * "mine", otro workspace) y sus vistas por defecto. Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { createActivity, createCompany, createContact } from '@/lib/crm';
import { ownerScopeFor, setMemberVisibility } from '@/lib/crm-visibility';
import { createView, listViewContext, sessionViewViewer } from '@/lib/crm-views';
import { DEFAULT_VIEWS } from '@/lib/crm-views-shared';
import { listCalls, type CallIndexContext } from '@/lib/crm-calls-index';
import { callQuery, callRangeBoundsUtc, channelValues, parseCallFilter } from '@/lib/crm-calls-index-shared';
import type { SessionUser } from '@/lib/session';
import type { TeamRole } from '@/lib/teams';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

describe('estado de la URL', () => {
  it('por defecto: todas las llamadas de teléfono, la más reciente primero', () => {
    expect(parseCallFilter({})).toEqual({
      range: 'all',
      channel: 'phone',
      sort: '-start',
      owner: undefined,
      outcome: undefined,
      direction: undefined,
      q: undefined,
    });
    expect(callQuery(parseCallFilter({}))).toEqual({});
  });

  it('ignora lo que no entiende y acepta resultados configurados con texto libre', () => {
    const f = parseCallFilter({ range: 'yesterday', direction: 'sideways', channel: 'fax', owner: 'a b;', sort: 'x', q: ['a', 'b'], outcome: '  Left   a message  ' });
    expect(f).toMatchObject({ range: 'all', channel: 'phone', sort: '-start' });
    expect(f.direction).toBeUndefined();
    expect(f.owner).toBeUndefined();
    expect(f.q).toBeUndefined();
    expect(f.outcome).toBe('Left a message');
  });

  it('callQuery reproduce el filtro sin los valores por defecto y aplica los cambios', () => {
    const f = parseCallFilter({ range: 'week', owner: 'me', outcome: 'none', direction: 'inbound', channel: 'any', q: ' demo ', sort: 'duration' });
    expect(callQuery(f)).toEqual({ range: 'week', owner: 'me', outcome: 'none', direction: 'inbound', channel: 'any', q: 'demo', sort: 'duration' });
    expect(callQuery(f, { owner: undefined, page: '2' })).toEqual({ range: 'week', outcome: 'none', direction: 'inbound', channel: 'any', q: 'demo', sort: 'duration', page: '2' });
  });

  it('canales: teléfono incluye las del navegador; todos no filtra', () => {
    expect(channelValues('phone')).toEqual(['', 'browser']);
    expect(channelValues('whatsapp')).toEqual(['whatsapp']);
    expect(channelValues('any')).toBeNull();
  });

  it('este mes son los días del mes en la zona de quien mira', () => {
    const now = new Date('2026-12-10T15:30:00Z');
    expect(callRangeBoundsUtc('month', 'UTC', now)).toEqual({ start: '2026-12-01 00:00:00', end: '2026-12-31 23:59:59' });
    expect(callRangeBoundsUtc('month', 'America/Argentina/Buenos_Aires', new Date('2027-02-01T01:00:00Z'))).toEqual({
      start: '2027-01-01 03:00:00',
      end: '2027-02-01 02:59:59',
    });
    expect(callRangeBoundsUtc('today', 'UTC', now)).toEqual({ start: '2026-12-10 00:00:00', end: '2026-12-10 23:59:59' });
    expect(callRangeBoundsUtc('all', 'UTC', now)).toEqual({});
  });
});

describe('listado de llamadas', () => {
  async function setup(label: string) {
    const w = await workspaceWithMember(label);
    const ws = w.owner.id;
    await setMemberVisibility(ws, 'mine');
    const company = await createCompany(ws, { name: 'Acme Calls', ownerId: w.member.id });
    const mine = await createContact(ws, { firstName: 'Mina', lastName: 'Member', ownerId: w.member.id, companyId: company.id, phone: '+54 11 5555 0101' });
    const hidden = await createContact(ws, { firstName: 'Otto', lastName: 'Owner', ownerId: ws });
    const call = (subject: string, extra: Record<string, unknown>) => createActivity(ws, { type: 'call', subject, ...extra });
    const discovery = await call('Discovery call', { dueAt: '2026-12-10 14:00', durationMin: 25, direction: 'outbound', outcome: 'connected', contactId: mine.id, ownerId: w.member.id });
    const callback = await call('Callback', { dueAt: '2026-12-02 10:00', durationMin: 5, direction: 'inbound', contactId: mine.id, ownerId: w.member.id });
    const voicemail = await call('Voicemail', { dueAt: '2026-11-20 09:00', direction: 'outbound', outcome: 'left_voicemail', contactId: hidden.id, ownerId: ws });
    const browser = await call('Browser call', { dueAt: '2026-12-09 18:00', durationMin: 12, direction: 'outbound', channel: 'browser', contactId: mine.id, ownerId: w.member.id });
    const whatsapp = await call('WhatsApp ping', { dueAt: '2026-12-10 11:00', channel: 'whatsapp', outcome: 'replied', contactId: mine.id, ownerId: w.member.id });
    // Una reunión no es una llamada.
    await createActivity(ws, { type: 'meeting', subject: 'Not a call', dueAt: '2026-12-10 10:00', contactId: mine.id });
    return { w, ws, discovery, callback, voicemail, browser, whatsapp };
  }

  type Setup = Awaited<ReturnType<typeof setup>>;
  const now = new Date('2026-12-10T20:00:00Z');
  async function ctxOf(u: SessionUser): Promise<CallIndexContext> {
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
    const { rows } = await listCalls(parseCallFilter(state), await ctxOf(u));
    return rows.map((r) => r.subject);
  }
  const owner = (s: Setup) => asOwner(s.w.owner);
  const member = (s: Setup) => asMember(s.w.owner, s.w.member);
  const stranger = (s: Setup) => asOwner(s.w.stranger);

  it('solo llamadas de teléfono por defecto, de la más reciente a la más vieja; fechas y paginado', async () => {
    const s = await setup('calls-ranges');
    expect(await subjects(owner(s))).toEqual(['Discovery call', 'Browser call', 'Callback', 'Voicemail']);
    expect(await subjects(owner(s), { sort: 'start' })).toEqual(['Voicemail', 'Callback', 'Browser call', 'Discovery call']);
    expect(await subjects(owner(s), { sort: 'subject' })).toEqual(['Browser call', 'Callback', 'Discovery call', 'Voicemail']);
    // Sin duración, al final en los dos sentidos.
    expect(await subjects(owner(s), { sort: '-duration' })).toEqual(['Discovery call', 'Browser call', 'Callback', 'Voicemail']);
    expect(await subjects(owner(s), { sort: 'duration' })).toEqual(['Callback', 'Browser call', 'Discovery call', 'Voicemail']);
    expect(await subjects(owner(s), { range: 'today' })).toEqual(['Discovery call']);
    expect(await subjects(owner(s), { range: 'week' })).toEqual(['Discovery call', 'Browser call']);
    expect(await subjects(owner(s), { range: 'month' })).toEqual(['Discovery call', 'Browser call', 'Callback']);
    const { rows, total } = await listCalls(parseCallFilter({}), await ctxOf(owner(s)), 2, 3);
    expect(rows.map((r) => r.subject)).toEqual(['Voicemail']);
    expect(total).toBe(4);
  });

  it('filtros por canal, resultado, dirección, responsable y texto (también el teléfono y la empresa del contacto)', async () => {
    const s = await setup('calls-filters');
    expect(await subjects(owner(s), { channel: 'whatsapp' })).toEqual(['WhatsApp ping']);
    expect(await subjects(owner(s), { channel: 'any' })).toEqual(['Discovery call', 'WhatsApp ping', 'Browser call', 'Callback', 'Voicemail']);
    expect(await subjects(owner(s), { outcome: 'connected' })).toEqual(['Discovery call']);
    expect(await subjects(owner(s), { outcome: 'none' })).toEqual(['Browser call', 'Callback']);
    expect(await subjects(owner(s), { direction: 'inbound' })).toEqual(['Callback']);
    expect(await subjects(owner(s), { owner: 'me' })).toEqual(['Voicemail']);
    expect(await subjects(owner(s), { owner: s.w.member.id })).toEqual(['Discovery call', 'Browser call', 'Callback']);
    expect(await subjects(owner(s), { q: 'discovery' })).toEqual(['Discovery call']);
    expect(await subjects(owner(s), { q: '5555' })).toEqual(['Discovery call', 'Browser call', 'Callback']);
    expect(await subjects(owner(s), { q: 'Acme' })).toEqual(['Discovery call', 'Browser call', 'Callback']);
    expect(await subjects(owner(s), { q: '%' })).toEqual([]);
  });

  it('trae la fecha, la duración, la dirección y los registros asociados', async () => {
    const s = await setup('calls-fields');
    const { rows } = await listCalls(parseCallFilter({}), await ctxOf(owner(s)));
    const row = rows.find((r) => r.id === s.discovery.id)!;
    expect(row.starts_at).toBe('2026-12-10 14:00');
    expect(row.duration_min).toBe(25);
    expect(row.direction).toBe('outbound');
    expect(row.contact_name).toBe('Mina Member');
    expect(row.company_name).toBe('Acme Calls');
  });

  it('un miembro con "mine" no ve las llamadas de registros ajenos, y otro workspace no ve nada', async () => {
    const s = await setup('calls-scope');
    expect(await subjects(member(s))).toEqual(['Discovery call', 'Browser call', 'Callback']);
    expect(await subjects(member(s), { q: 'Voicemail' })).toEqual([]);
    expect(await subjects(stranger(s), { channel: 'any' })).toEqual([]);
  });
});

describe('vistas de llamadas', () => {
  it('las vistas por defecto son las de HubSpot (todas y mías) más hoy y esta semana', async () => {
    expect(DEFAULT_VIEWS.calls.map((d) => d.key)).toEqual(['all', 'mine', 'today', 'week']);
    const w = await workspaceWithMember('calls-views-default');
    const viewer = await sessionViewViewer(asOwner(w.owner));
    const ctx = await listViewContext(viewer, 'calls', undefined, new Set());
    expect(ctx.activeKey).toBe('all');
    expect((await listViewContext(viewer, 'calls', 'mine', new Set())).activeQuery).toEqual({ owner: 'me' });
  });

  it('una vista guarda fechas, filtros, canal y orden', async () => {
    const w = await workspaceWithMember('calls-views-save');
    const viewer = await sessionViewViewer(asOwner(w.owner));
    const res = await createView(viewer, {
      entity: 'calls',
      name: 'Entrantes sin resultado',
      query: { range: 'week', direction: 'inbound', outcome: 'none', channel: 'any', sort: 'duration', view: 'calendar' },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.view.query).toEqual({ range: 'week', direction: 'inbound', outcome: 'none', channel: 'any', sort: 'duration' });
  });
});
