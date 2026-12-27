/**
 * CRM: "Agregar a lista" e "Inscribir en secuencia" sobre todos los que
 * coinciden con la vista ("Seleccionar todos en esta vista"), como HubSpot.
 * El server vuelve a evaluar el listado con quien pide: anónimo, otro
 * workspace, miembro que ve solo lo suyo y owner. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createContact, createList } from '@/lib/crm';
import { createSequence } from '@/lib/crm-sequences';
import { getDb } from '@/lib/db';
import { setMemberVisibility } from '@/lib/crm-visibility';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const members = await import('@/lib/routes/crm/lists/[id]/members/route');
const enroll = await import('@/lib/routes/crm/sequences/[id]/enroll/route');

const uid = () => Math.random().toString(36).slice(2, 8);
const post = (url: string, body: unknown) =>
  new NextRequest(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

const seeded: string[] = [];
beforeEach(() => {
  session.user = null;
});
// El tick de secuencias recorre toda la base: las inscripciones de estas pruebas no quedan activas para otras.
afterEach(async () => {
  for (const ws of seeded.splice(0)) {
    await getDb().prepare("UPDATE crm_sequence_enrollments SET status = 'exited', exit_reason = 'manual' WHERE user_id = ? AND status IN ('active', 'paused')").run(ws);
  }
});

/** Tres contactos con una marca: dos del owner y uno del miembro, con email. */
async function seed(label: string) {
  const w = await workspaceWithMember(label);
  seeded.push(w.owner.id);
  await setMemberVisibility(w.owner.id, 'mine');
  const tag = uid();
  const mk = (n: string, ownerId: string) =>
    createContact(w.owner.id, { firstName: 'Bulk', lastName: `${n} ${tag}`, email: `${n.toLowerCase()}-${tag}@bulk.example`, ownerId });
  const a = await mk('A', w.owner.id);
  const b = await mk('B', w.owner.id);
  const m = await mk('M', w.member.id);
  return { w, tag, a, b, m };
}

const listMembers = async (listId: string) =>
  ((await getDb().prepare('SELECT contact_id FROM crm_list_members WHERE list_id = ?').all(listId)) as Array<{ contact_id: string }>).map((r) => r.contact_id).sort();

describe('add to a static list: every record in the view', () => {
  it('anonymous 401, other workspace 404, member only what they see, owner everything; ids sent along do not count', async () => {
    const { w, tag, a, b, m } = await seed('bm-list');
    const list = await createList(w.owner.id, { name: `Bulk ${tag}`, entity: 'contacts', kind: 'static' });
    const call = (body: unknown) => members.POST(post(`http://test.local/api/crm/lists/${list.id}/members`, body), params(list.id));
    const body = { matching: { query: `q=${tag}` } };

    expect((await call(body)).status).toBe(401);
    session.user = asOwner(w.stranger);
    expect((await call(body)).status).toBe(404);

    session.user = asMember(w.owner, w.member);
    const res = await call({ ...body, recordIds: [a.id] });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { count: number }).count).toBe(1);
    expect(await listMembers(list.id)).toEqual([m.id]);

    session.user = asOwner(w.owner);
    const all = await call(body);
    expect(((await all.json()) as { count: number }).count).toBe(2);
    expect(await listMembers(list.id)).toEqual([a.id, b.id, m.id].sort());
  });

  it('a list of another object only takes records of its own object, and a bad query is rejected', async () => {
    const { w, tag } = await seed('bm-list-co');
    const list = await createList(w.owner.id, { name: `Companies ${tag}`, entity: 'companies', kind: 'static' });
    session.user = asOwner(w.owner);
    const res = await members.POST(post(`http://test.local/api/crm/lists/${list.id}/members`, { matching: { query: `q=${tag}` } }), params(list.id));
    expect(((await res.json()) as { count: number }).count).toBe(0);
    const bad = await members.POST(post(`http://test.local/api/crm/lists/${list.id}/members`, {}), params(list.id));
    expect(bad.status).toBe(400);
  });
});

describe('enroll in a sequence: every contact in the view', () => {
  async function sequence(ws: string) {
    return createSequence(ws, ws, {
      name: 'Follow-up',
      timezone: 'UTC',
      windowStart: '00:00',
      windowEnd: '23:59',
      businessDays: false,
      steps: [{ type: 'task', subject: 'Call back' }],
    });
  }
  const enrolled = async (seqId: string) =>
    ((await getDb().prepare('SELECT contact_id FROM crm_sequence_enrollments WHERE sequence_id = ?').all(seqId)) as Array<{ contact_id: string }>)
      .map((r) => r.contact_id)
      .sort();

  it('anonymous 401, other workspace none, member only their contacts, owner everything', async () => {
    const { w, tag, a, b, m } = await seed('bm-seq');
    const seq = await sequence(w.owner.id);
    const call = (body: unknown) => enroll.POST(post(`http://test.local/api/crm/sequences/${seq.id}/enroll`, body), params(seq.id));
    const body = { matching: { query: `q=${tag}` } };

    expect((await call(body)).status).toBe(401);
    session.user = asOwner(w.stranger);
    expect((await call(body)).status).toBe(404);
    expect(await enrolled(seq.id)).toEqual([]);

    session.user = asMember(w.owner, w.member);
    expect((await call(body)).status).toBe(201);
    expect(await enrolled(seq.id)).toEqual([m.id]);

    session.user = asOwner(w.owner);
    const res = await call(body);
    expect(res.status).toBe(201);
    expect(await enrolled(seq.id)).toEqual([a.id, b.id, m.id].sort());
  });

  it('rejects a body with neither ids nor a query', async () => {
    const { w } = await seed('bm-seq-bad');
    const seq = await sequence(w.owner.id);
    session.user = asOwner(w.owner);
    const res = await enroll.POST(post(`http://test.local/api/crm/sequences/${seq.id}/enroll`, {}), params(seq.id));
    expect(res.status).toBe(400);
  });
});
