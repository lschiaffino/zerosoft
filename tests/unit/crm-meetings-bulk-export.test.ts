/**
 * CRM › Reuniones: edición en masa (resultado, owner, borrar) y exportar a
 * CSV la lista o las elegidas, con las miradas de siempre: owner, miembro con
 * "mine" y otro workspace. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createActivity, createContact } from '@/lib/crm';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { createView, sessionViewViewer } from '@/lib/crm-views';
import { getDb } from '@/lib/db';
import { pickViewState } from '@/lib/crm-views-shared';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const bulkRoute = await import('@/app/api/crm/meetings/bulk/route');
const exportRoute = await import('@/app/api/crm/meetings/export/route');

beforeEach(() => {
  session.user = null;
});

const post = (body: unknown) =>
  new NextRequest('http://x/api/crm/meetings/bulk', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const json = async <T,>(res: Response) => (await res.json()) as T;
const exportUrl = (params: Record<string, string>) => new NextRequest(`http://x/api/crm/meetings/export?${new URLSearchParams(params).toString()}`);

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  await setMemberVisibility(ws, 'mine');
  const mine = await createContact(ws, { firstName: 'Mina', lastName: 'Member', ownerId: w.member.id });
  const hidden = await createContact(ws, { firstName: 'Otto', lastName: 'Owner', ownerId: ws });
  const a = await createActivity(ws, { type: 'meeting', subject: 'Alpha, "sync"', dueAt: '2030-01-10 15:00', durationMin: 30, contactId: mine.id, ownerId: w.member.id });
  const b = await createActivity(ws, { type: 'meeting', subject: 'Beta review', dueAt: '2020-01-10 15:00', contactId: mine.id, outcome: 'completed' });
  const secret = await createActivity(ws, { type: 'meeting', subject: 'Board prep', dueAt: '2030-01-11 15:00', contactId: hidden.id, ownerId: ws });
  const task = await createActivity(ws, { type: 'task', subject: 'Not a meeting', dueAt: '2030-01-10 10:00' });
  return { w, ws, a, b, secret, task };
}

const outcomeOf = async (id: string) =>
  ((await getDb().prepare('SELECT outcome, owner_id FROM crm_activities WHERE id = ?').get(id)) as {
    outcome: string;
    owner_id: string | null;
  } | undefined);

describe('reuniones en masa', () => {
  it('sin sesión, 401; un resultado que no existe, 400', async () => {
    expect((await bulkRoute.POST(post({ action: 'delete', ids: ['x'] }))).status).toBe(401);
    const s = await setup('mtg-bulk-auth');
    session.user = asOwner(s.w.owner);
    expect((await bulkRoute.POST(post({ action: 'set_property', ids: [s.a.id], field: 'outcome', value: 'won' }))).status).toBe(400);
    expect((await bulkRoute.POST(post({ action: 'set_property', ids: [s.a.id], field: 'subject', value: 'x' }))).status).toBe(400);
  });

  it('fija el resultado y el owner; una tarea u otra cosa no cuenta', async () => {
    const s = await setup('mtg-bulk-set');
    session.user = asOwner(s.w.owner);
    const res = await json<{ count: number; failed: number }>(
      await bulkRoute.POST(post({ action: 'set_property', ids: [s.a.id, s.b.id, s.task.id, 'nope'], field: 'outcome', value: 'no_show' })),
    );
    expect(res).toEqual({ count: 2, failed: 2 });
    expect((await outcomeOf(s.a.id))?.outcome).toBe('no_show');
    expect((await outcomeOf(s.b.id))?.outcome).toBe('no_show');
    // Vaciar el resultado.
    await bulkRoute.POST(post({ action: 'set_property', ids: [s.a.id], field: 'outcome', value: null }));
    expect((await outcomeOf(s.a.id))?.outcome).toBe('');
    // Owner.
    const own = await json<{ count: number }>(await bulkRoute.POST(post({ action: 'set_property', ids: [s.a.id, s.b.id], field: 'ownerId', value: s.w.member.id })));
    expect(own.count).toBe(2);
    expect((await outcomeOf(s.b.id))?.owner_id).toBe(s.w.member.id);
  });

  it('un miembro con "mine" no toca las reuniones de registros ajenos; otro workspace, nada', async () => {
    const s = await setup('mtg-bulk-scope');
    session.user = asMember(s.w.owner, s.w.member);
    const res = await json<{ count: number; failed: number }>(
      await bulkRoute.POST(post({ action: 'set_property', ids: [s.a.id, s.secret.id], field: 'outcome', value: 'canceled' })),
    );
    expect(res).toEqual({ count: 1, failed: 1 });
    expect((await outcomeOf(s.secret.id))?.outcome).toBe('');
    session.user = asOwner(s.w.stranger);
    expect(await json(await bulkRoute.POST(post({ action: 'delete', ids: [s.a.id] })))).toEqual({ count: 0, failed: 1 });
  });

  it('borra las elegidas', async () => {
    const s = await setup('mtg-bulk-delete');
    session.user = asOwner(s.w.owner);
    expect(await json(await bulkRoute.POST(post({ action: 'delete', ids: [s.a.id, s.b.id] })))).toEqual({ count: 2, failed: 0 });
    const left = (await getDb().prepare("SELECT id FROM crm_activities WHERE user_id = ? AND type = 'meeting'").all(s.ws)) as Array<{ id: string }>;
    expect(left.map((r) => r.id)).toEqual([s.secret.id]);
  });
});

describe('exportar reuniones', () => {
  it('solo admins', async () => {
    const s = await setup('mtg-export-auth');
    expect((await exportRoute.GET(exportUrl({ list: '' }))).status).toBe(401);
    session.user = asMember(s.w.owner, s.w.member);
    expect((await exportRoute.GET(exportUrl({ list: '' }))).status).toBe(403);
  });

  it('la lista: sin vista son las próximas; una pestaña de fechas o una vista guardada cambian qué sale', async () => {
    const s = await setup('mtg-export-list');
    session.user = asOwner(s.w.owner);
    const upcoming = await exportRoute.GET(exportUrl({ list: '' }));
    expect(upcoming.headers.get('content-type')).toContain('text/csv');
    const text = await upcoming.text();
    const lines = text.trim().split('\r\n');
    expect(lines[0]).toBe('id,subject,start_utc,duration_min,outcome,contact_name,contact_email,company_name,deal_name,owner_email,created_at');
    // La coma y las comillas del título van escapadas.
    expect(text).toContain('"Alpha, ""sync"""');
    expect(text).toContain('Board prep');
    expect(text).not.toContain('Beta review');
    expect(text).not.toContain('Not a meeting');
    expect(upcoming.headers.get('x-export-total')).toBe('2');

    const past = await (await exportRoute.GET(exportUrl({ list: 'sv=past' }))).text();
    expect(past).toContain('Beta review');
    expect(past).not.toContain('Board prep');

    const view = await createView(await sessionViewViewer(asOwner(s.w.owner)), {
      entity: 'meetings',
      name: 'Completed',
      query: { range: 'all', outcome: 'completed' },
    });
    if (!view.ok) throw new Error('view');
    const saved = await (await exportRoute.GET(exportUrl({ list: `sv=${view.view.id}` }))).text();
    expect(saved.trim().split('\r\n')).toHaveLength(2);
    expect(saved).toContain('Beta review');
    // Con "la URL manda", lo de la URL gana sobre la vista.
    const overridden = await (await exportRoute.GET(exportUrl({ list: `sv=${view.view.id}&m=1&range=all` }))).text();
    expect(overridden.trim().split('\r\n')).toHaveLength(4);
  });

  it('las elegidas; las de otro workspace no salen', async () => {
    const s = await setup('mtg-export-ids');
    const other = await setup('mtg-export-ids-other');
    session.user = asOwner(s.w.owner);
    const text = await (await exportRoute.GET(exportUrl({ ids: [s.b.id, other.a.id].join(',') }))).text();
    const lines = text.trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[1].startsWith(`${s.b.id},Beta review,`)).toBe(true);
    expect((await exportRoute.GET(exportUrl({ ids: '' }))).status).toBe(400);
  });
});

describe('la vista guarda las columnas', () => {
  it('cols y freeze son parte del estado de una vista de reuniones', () => {
    expect(pickViewState('meetings', { cols: 'subject,start,duration', freeze: '1', view: 'calendar' })).toEqual({ cols: 'subject,start,duration', freeze: '1' });
  });
});
