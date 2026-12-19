/**
 * CRM: una actividad asociada a varios contactos, empresas y deals (lib/crm-activity-links.ts). Queda como propia en
 * el timeline de cada uno, la edición reemplaza los extra, la fusión los mueve, y un member no asocia ni ve nombres
 * de registros fuera de su alcance. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCompany, createContact, createDeal, createPipeline, createStage, listTimeline, mergeContacts } from '@/lib/crm';
import { listRecordActivities, pinOnRecord } from '@/lib/crm-timeline';
import { setMemberVisibility, sessionScope } from '@/lib/crm-visibility';
import type { SessionUser } from '@/lib/session';
import { getDb } from '@/lib/db';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const activitiesRoute = await import('@/app/api/crm/activities/route');
const activityRoute = await import('@/lib/routes/crm/activities/[id]/route');

beforeEach(() => {
  session.user = null;
});

const json = (url: string, method: string, body: unknown) =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const post = (body: unknown) => activitiesRoute.POST(json('http://x/api/crm/activities', 'POST', body));
const patch = (id: string, body: unknown) =>
  activityRoute.PATCH(json(`http://x/api/crm/activities/${id}`, 'PATCH', body), { params: Promise.resolve({ id }) });

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  const c1 = await createContact(ws, { firstName: 'Ana', ownerId: ws });
  const c2 = await createContact(ws, { firstName: 'Beto', ownerId: ws });
  const c3 = await createContact(ws, { firstName: 'Caro', ownerId: ws });
  const co1 = await createCompany(ws, { name: 'Uno SA', ownerId: ws });
  const co2 = await createCompany(ws, { name: 'Dos SA', ownerId: ws });
  const p = await createPipeline(ws, 'Sales');
  const open = (await createStage(ws, p.id, { name: 'Open' }))!;
  const deal = async (name: string) => {
    const d = await createDeal(ws, { name, pipelineId: p.id, stageId: open.id, ownerId: ws });
    if (!d.ok) throw new Error('deal');
    return d.deal;
  };
  return { w, ws, c1, c2, c3, co1, co2, d1: await deal('Deal uno'), d2: await deal('Deal dos'), d3: await deal('Deal tres') };
}

const lastActivity = async (table: 'crm_contacts' | 'crm_deals', id: string) =>
  (await getDb().prepare(`SELECT last_activity_at, next_activity_at FROM ${table} WHERE id = ?`).get(id)) as
    | { last_activity_at: string | null; next_activity_at: string | null }
    | undefined;

const own = async (ws: string, kind: 'contact' | 'company' | 'deal', id: string, activityId: string) =>
  (await listRecordActivities(ws, { kind, id })).rows.find((r) => r.id === activityId);

describe('actividad con varios registros de cada tipo', () => {
  it('queda propia en todos, con los extra en la fila, y la edición los reemplaza', async () => {
    const s = await setup('links-a');
    session.user = asOwner(s.w.owner);
    const res = await post({
      type: 'meeting',
      subject: 'Kickoff',
      dueAt: '2030-01-10T15:00:00.000Z',
      contactId: s.c1.id,
      extraContactIds: [s.c2.id, s.c1.id],
      companyId: s.co1.id,
      extraCompanyIds: [s.co2.id],
      dealId: s.d1.id,
      extraDealIds: [s.d2.id, s.d3.id],
    });
    expect(res.status).toBe(201);
    const id = ((await res.json()) as { id: string }).id;

    for (const [kind, rid] of [
      ['contact', s.c1.id],
      ['contact', s.c2.id],
      ['company', s.co2.id],
      ['deal', s.d2.id],
      ['deal', s.d3.id],
    ] as const) {
      const row = await own(s.ws, kind, rid, id);
      expect(row?.rollup, `${kind} ${rid}`).toBe(0);
    }
    expect(await own(s.ws, 'contact', s.c3.id, id)).toBeUndefined();
    const row = await own(s.ws, 'contact', s.c1.id, id);
    // El principal no se repite como extra.
    expect(row?.links?.map((l) => `${l.kind}:${l.name}`).sort()).toEqual(['company:Dos SA', 'contact:Beto', 'deal:Deal dos', 'deal:Deal tres']);

    // Las fechas de actividad del deal extra la cuentan (triggers de lib/crm-activity-dates.ts, versión 3).
    expect((await lastActivity('crm_deals', s.d2.id))?.next_activity_at).toBeTruthy();
    expect((await lastActivity('crm_contacts', s.c3.id))?.next_activity_at).toBeNull();

    // La lista vieja (GET /api/crm/activities?contactId=) también la trae.
    expect((await listTimeline(s.ws, { contactId: s.c2.id })).some((a) => a.id === id)).toBe(true);

    // Editar: Caro pasa a ser el único extra de contactos; los deals quedan solo con el principal.
    const r2 = await patch(id, { contactId: s.c1.id, extraContactIds: [s.c3.id], extraDealIds: [] });
    expect(r2.status).toBe(200);
    expect(await own(s.ws, 'contact', s.c2.id, id)).toBeUndefined();
    expect((await own(s.ws, 'contact', s.c3.id, id))?.rollup).toBe(0);
    expect(await own(s.ws, 'deal', s.d2.id, id)).toBeUndefined();
    expect((await lastActivity('crm_deals', s.d2.id))?.next_activity_at).toBeNull();
    expect((await lastActivity('crm_contacts', s.c3.id))?.next_activity_at).toBeTruthy();
    // La empresa extra no se tocó (no vino en la edición).
    expect((await own(s.ws, 'company', s.co2.id, id))?.rollup).toBe(0);

    // Un extra que pasa a principal no queda repetido.
    await patch(id, { contactId: s.c3.id, extraContactIds: [s.c1.id, s.c3.id] });
    const after = await own(s.ws, 'contact', s.c3.id, id);
    expect(after?.contact_id).toBe(s.c3.id);
    expect(after?.links?.filter((l) => l.kind === 'contact').map((l) => l.id)).toEqual([s.c1.id]);

    // Fijar desde un registro extra.
    expect(await pinOnRecord(s.ws, id, { kind: 'contact', id: s.c1.id }, true)).toBe(true);
  });

  it('un id que no existe o de otro workspace no se asocia', async () => {
    const s = await setup('links-b');
    const other = await setup('links-b2');
    session.user = asOwner(s.w.owner);
    const res = await post({ type: 'note', body: 'x', contactId: s.c1.id, extraContactIds: [other.c1.id] });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('invalid_contact');
  });

  it('la fusión de contactos pasa los extra al que queda', async () => {
    const s = await setup('links-c');
    session.user = asOwner(s.w.owner);
    const res = await post({ type: 'call', subject: 'Llamada', contactId: s.c1.id, extraContactIds: [s.c2.id] });
    const id = ((await res.json()) as { id: string }).id;
    await mergeContacts(s.ws, s.c3.id, s.c2.id);
    expect((await own(s.ws, 'contact', s.c3.id, id))?.rollup).toBe(0);
  });

  it('un member con alcance propio no asocia ni ve los registros que no ve, y no los borra al editar', async () => {
    const s = await setup('links-d');
    await setMemberVisibility(s.ws, 'mine');
    const mine = await createContact(s.ws, { firstName: 'Mia', ownerId: s.w.member.id });
    const mine2 = await createContact(s.ws, { firstName: 'Mio', ownerId: s.w.member.id });
    session.user = asMember(s.w.owner, s.w.member);
    const denied = await post({ type: 'note', body: 'x', contactId: mine.id, extraContactIds: [s.c2.id] });
    expect(denied.status).toBe(400);

    // El owner la asocia a uno que el member no ve.
    session.user = asOwner(s.w.owner);
    const created = await post({ type: 'note', body: 'y', contactId: mine.id, extraContactIds: [s.c2.id], ownerId: s.w.member.id });
    const id = ((await created.json()) as { id: string }).id;

    session.user = asMember(s.w.owner, s.w.member);
    const scope = await sessionScope(session.user);
    const seen = (await listRecordActivities(s.ws, { kind: 'contact', id: mine.id }, { ownerScope: scope })).rows.find((r) => r.id === id);
    expect(seen).toBeDefined();
    expect(seen?.links ?? []).toEqual([]);

    // El member suma uno suyo: el que no ve sigue asociado.
    expect((await patch(id, { extraContactIds: [mine2.id] })).status).toBe(200);
    expect((await own(s.ws, 'contact', s.c2.id, id))?.rollup).toBe(0);
    expect((await own(s.ws, 'contact', mine2.id, id))?.rollup).toBe(0);
  });
});
