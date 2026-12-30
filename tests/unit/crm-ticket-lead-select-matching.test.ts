/**
 * CRM: "Elegir los N de esta vista" en las tablas de tickets y de leads, y
 * Agregar a lista con esa selección. El server vuelve a evaluar la query de la
 * tabla con quien pide (filtros, vista y alcance), con tope. Acceso: anónimo,
 * otro workspace, compañero que solo ve lo suyo y owner. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createList, getList } from '@/lib/crm';
import { createTicket } from '@/lib/crm-tickets';
import { createLead } from '@/lib/crm-leads';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { resolveRecordMatching } from '@/lib/crm-record-matching';
import { matchingCount, RECORD_MATCHING_CAP } from '@/components/crm/recordSelectionModel';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const membersRoute = await import('@/lib/routes/crm/lists/[id]/members/route');

beforeEach(() => {
  session.user = null;
});

const req = (url: string, body: unknown) =>
  new NextRequest(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const add = (listId: string, query: string) => membersRoute.POST(req(`http://x/api/crm/lists/${listId}/members`, { matching: { query } }), params(listId));

describe('matchingCount', () => {
  it('toma hasta el tope y recuerda cuántos coinciden', () => {
    expect(matchingCount(30)).toEqual({ count: 30, total: 30 });
    expect(matchingCount(RECORD_MATCHING_CAP + 250)).toEqual({ count: RECORD_MATCHING_CAP, total: RECORD_MATCHING_CAP + 250 });
    expect(matchingCount(-3)).toEqual({ count: 0, total: 0 });
  });
});

describe('tickets: todos los de la vista', () => {
  it('agrega a la lista solo los que la tabla muestra con sus filtros', async () => {
    const w = await workspaceWithMember('tsm-tickets');
    const a = await createTicket(w.owner.id, { name: 'Urgente uno', priority: 'urgent' });
    const b = await createTicket(w.owner.id, { name: 'Urgente dos', priority: 'urgent' });
    await createTicket(w.owner.id, { name: 'Bajo', priority: 'low' });
    const list = await createList(w.owner.id, { name: 'Escalados', entity: 'tickets', kind: 'static' });

    session.user = null;
    expect((await add(list.id, 'sv=all&priority=urgent')).status).toBe(401);

    session.user = asOwner(w.owner);
    const res = await add(list.id, '?sv=all&priority=urgent&page=3');
    expect(res.status).toBe(200);
    expect(((await res.json()) as { count: number }).count).toBe(2);
    expect((await getList(w.owner.id, list.id))!.tickets.map((t) => t.id).sort()).toEqual([a.id, b.id].sort());

    // Una query inválida (demasiado larga) no agrega nada.
    expect((await add(list.id, 'q='.padEnd(20_001, 'x'))).status).toBe(400);

    // Otro workspace no ve la lista.
    session.user = asOwner(w.stranger);
    expect((await add(list.id, '')).status).toBe(404);
  });

  it('resolveRecordMatching: en el orden de la tabla, con tope y el total', async () => {
    const w = await workspaceWithMember('tsm-cap');
    for (const n of ['Alfa', 'Beta', 'Gama']) await createTicket(w.owner.id, { name: n });
    const res = await resolveRecordMatching(asOwner(w.owner), 'tickets', 'sv=all&sort=name', 2);
    if ('error' in res) throw new Error(res.error);
    expect(res.total).toBe(3);
    expect(res.ids).toHaveLength(2);
    // El tablero no tiene casillas: `view=board` no cambia lo que se elige.
    const board = await resolveRecordMatching(asOwner(w.owner), 'tickets', 'sv=all&sort=name&view=board', 2);
    expect(board).toEqual(res);
  });
});

describe('leads: todos los de la vista', () => {
  it('un compañero que solo ve lo suyo agrega solo sus leads', async () => {
    const w = await workspaceWithMember('tsm-leads');
    await setMemberVisibility(w.owner.id, 'mine');
    const mine = await createLead(w.owner.id, { name: 'Mío', ownerId: w.member.id });
    await createLead(w.owner.id, { name: 'Del owner', ownerId: w.owner.id });
    const list = await createList(w.owner.id, { name: 'Para llamar', entity: 'leads', kind: 'static' });

    session.user = asMember(w.owner, w.member);
    const res = await add(list.id, 'sv=all');
    expect(res.status).toBe(200);
    expect(((await res.json()) as { count: number }).count).toBe(1);
    expect((await getList(w.owner.id, list.id))!.leads.map((l) => l.id)).toEqual([mine.id]);

    // El owner, con la búsqueda de la tabla: solo el que coincide.
    session.user = asOwner(w.owner);
    const q = await add(list.id, 'sv=all&q=owner');
    expect(((await q.json()) as { count: number }).count).toBe(1);
    expect((await getList(w.owner.id, list.id))!.memberCount).toBe(2);
  });
});
