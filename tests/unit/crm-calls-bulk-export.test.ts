/**
 * CRM › Llamadas: edición en masa (resultado, owner, borrar) y exportar a CSV
 * la lista o las elegidas, con las miradas de siempre: owner, miembro con
 * "mine" y otro workspace. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createActivity, createContact } from '@/lib/crm';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { createView, sessionViewViewer } from '@/lib/crm-views';
import { exportPathFor, exportQuery } from '@/lib/crm-export-jobs';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const bulkRoute = await import('@/app/api/crm/calls/bulk/route');
const exportRoute = await import('@/app/api/crm/calls/export/route');

beforeEach(() => {
  session.user = null;
});

const post = (body: unknown) =>
  new NextRequest('http://x/api/crm/calls/bulk', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const json = async <T,>(res: Response) => (await res.json()) as T;
const exportUrl = (params: Record<string, string>) => new NextRequest(`http://x/api/crm/calls/export?${new URLSearchParams(params).toString()}`);

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  await setMemberVisibility(ws, 'mine');
  const mine = await createContact(ws, { firstName: 'Mina', lastName: 'Member', ownerId: w.member.id });
  const hidden = await createContact(ws, { firstName: 'Otto', lastName: 'Owner', ownerId: ws });
  const a = await createActivity(ws, { type: 'call', subject: 'Alpha, "intro"', dueAt: '2026-12-10 15:00', durationMin: 12, direction: 'outbound', contactId: mine.id, ownerId: w.member.id });
  const b = await createActivity(ws, { type: 'call', subject: 'Beta callback', dueAt: '2026-11-10 15:00', direction: 'inbound', contactId: mine.id, outcome: 'connected' });
  const secret = await createActivity(ws, { type: 'call', subject: 'Board call', dueAt: '2026-12-11 15:00', contactId: hidden.id, ownerId: ws });
  const wa = await createActivity(ws, { type: 'call', subject: 'WhatsApp ping', dueAt: '2026-12-09 15:00', channel: 'whatsapp', contactId: mine.id });
  const meeting = await createActivity(ws, { type: 'meeting', subject: 'Not a call', dueAt: '2026-12-10 10:00', contactId: mine.id });
  return { w, ws, a, b, secret, wa, meeting };
}

const rowOf = async (id: string) =>
  ((await getDb().prepare('SELECT outcome, owner_id FROM crm_activities WHERE id = ?').get(id)) as { outcome: string; owner_id: string | null } | undefined);

describe('llamadas en masa', () => {
  it('sin sesión, 401; otro campo o un resultado demasiado largo, 400', async () => {
    expect((await bulkRoute.POST(post({ action: 'delete', ids: ['x'] }))).status).toBe(401);
    const s = await setup('calls-bulk-auth');
    session.user = asOwner(s.w.owner);
    expect((await bulkRoute.POST(post({ action: 'set_property', ids: [s.a.id], field: 'subject', value: 'x' }))).status).toBe(400);
    expect((await bulkRoute.POST(post({ action: 'set_property', ids: [s.a.id], field: 'outcome', value: 'x'.repeat(61) }))).status).toBe(400);
  });

  it('fija el resultado (también uno propio del workspace) y el owner; una reunión no cuenta', async () => {
    const s = await setup('calls-bulk-set');
    session.user = asOwner(s.w.owner);
    const res = await json<{ count: number; failed: number }>(
      await bulkRoute.POST(post({ action: 'set_property', ids: [s.a.id, s.b.id, s.meeting.id, 'nope'], field: 'outcome', value: 'left_voicemail' })),
    );
    expect(res).toEqual({ count: 2, failed: 2 });
    expect((await rowOf(s.a.id))?.outcome).toBe('left_voicemail');
    expect((await rowOf(s.meeting.id))?.outcome).toBe('');
    await bulkRoute.POST(post({ action: 'set_property', ids: [s.a.id], field: 'outcome', value: '  Demo   booked ' }));
    expect((await rowOf(s.a.id))?.outcome).toBe('Demo booked');
    await bulkRoute.POST(post({ action: 'set_property', ids: [s.a.id], field: 'outcome', value: null }));
    expect((await rowOf(s.a.id))?.outcome).toBe('');
    const own = await json<{ count: number }>(await bulkRoute.POST(post({ action: 'set_property', ids: [s.a.id, s.b.id], field: 'ownerId', value: s.w.member.id })));
    expect(own.count).toBe(2);
    expect((await rowOf(s.b.id))?.owner_id).toBe(s.w.member.id);
  });

  it('un miembro con "mine" no toca las llamadas de registros ajenos; otro workspace, nada', async () => {
    const s = await setup('calls-bulk-scope');
    session.user = asMember(s.w.owner, s.w.member);
    const res = await json<{ count: number; failed: number }>(
      await bulkRoute.POST(post({ action: 'set_property', ids: [s.a.id, s.secret.id], field: 'outcome', value: 'busy' })),
    );
    expect(res).toEqual({ count: 1, failed: 1 });
    expect((await rowOf(s.secret.id))?.outcome).toBe('');
    session.user = asOwner(s.w.stranger);
    expect(await json(await bulkRoute.POST(post({ action: 'delete', ids: [s.a.id] })))).toEqual({ count: 0, failed: 1 });
  });

  it('borra las elegidas', async () => {
    const s = await setup('calls-bulk-delete');
    session.user = asOwner(s.w.owner);
    expect(await json(await bulkRoute.POST(post({ action: 'delete', ids: [s.a.id, s.b.id] })))).toEqual({ count: 2, failed: 0 });
    const left = (await getDb().prepare("SELECT id FROM crm_activities WHERE user_id = ? AND type = 'call' ORDER BY subject").all(s.ws)) as Array<{ id: string }>;
    expect(left.map((r) => r.id).sort()).toEqual([s.secret.id, s.wa.id].sort());
  });
});

describe('exportar llamadas', () => {
  it('solo admins (o el permiso de exportar)', async () => {
    const s = await setup('calls-export-auth');
    expect((await exportRoute.GET(exportUrl({ list: '' }))).status).toBe(401);
    session.user = asMember(s.w.owner, s.w.member);
    expect((await exportRoute.GET(exportUrl({ list: '' }))).status).toBe(403);
  });

  it('la lista: sin vista son todas las de teléfono; un canal, una pestaña o una vista guardada cambian qué sale', async () => {
    const s = await setup('calls-export-list');
    session.user = asOwner(s.w.owner);
    const all = await exportRoute.GET(exportUrl({ list: '' }));
    expect(all.headers.get('content-type')).toContain('text/csv');
    const text = await all.text();
    const lines = text.trim().split('\r\n');
    expect(lines[0]).toBe('id,subject,date_utc,duration_min,direction,channel,outcome,contact_name,contact_email,company_name,deal_name,owner_email,created_at');
    expect(text).toContain('"Alpha, ""intro"""');
    expect(text).toContain('Beta callback');
    expect(text).toContain('Board call');
    expect(text).not.toContain('WhatsApp ping');
    expect(text).not.toContain('Not a call');
    expect(all.headers.get('x-export-total')).toBe('3');

    const wa = await (await exportRoute.GET(exportUrl({ list: 'channel=whatsapp' }))).text();
    expect(wa).toContain('WhatsApp ping');
    expect(wa).toContain(',whatsapp,');

    const view = await createView(await sessionViewViewer(asOwner(s.w.owner)), { entity: 'calls', name: 'Inbound', query: { direction: 'inbound' } });
    if (!view.ok) throw new Error('view');
    const saved = await (await exportRoute.GET(exportUrl({ list: `sv=${view.view.id}` }))).text();
    expect(saved.trim().split('\r\n')).toHaveLength(2);
    expect(saved).toContain('Beta callback');
  });

  it('las elegidas; las de otro workspace no salen', async () => {
    const s = await setup('calls-export-ids');
    const other = await setup('calls-export-ids-other');
    session.user = asOwner(s.w.owner);
    const text = await (await exportRoute.GET(exportUrl({ ids: [s.b.id, other.a.id].join(',') }))).text();
    const lines = text.trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[1].startsWith(`${s.b.id},Beta callback,`)).toBe(true);
    expect((await exportRoute.GET(exportUrl({ ids: '' }))).status).toBe(400);
  });

  it('el export por mail usa el export propio de llamadas', () => {
    expect(exportPathFor('calls')).toBe('/api/crm/calls/export');
    expect(exportQuery('calls', 'xlsx', 'sv=mine', ['subject'])).toBe('list=sv%3Dmine');
  });
});
