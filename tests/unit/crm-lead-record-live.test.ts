/**
 * CRM en vivo: la ficha de un lead. POST /api/crm/live con { record: { kind: 'lead' } }
 * y las miradas de acceso (anónimo, otro workspace, member sin acceso, member con un
 * campo oculto, owner). La firma nunca cambia por algo que la persona no ve: el lead de
 * otro, un campo oculto, pasar entre dos contactos que no ve. Sí con un cambio visible,
 * una nota en el lead o un cambio de etapa; borrado, 404. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createActivity, createContact, createCustomField } from '@/lib/crm';
import { createLead, ensureLeadStages, updateLead } from '@/lib/crm-leads';
import { MEMBER_SUBJECT, setFieldPermissions } from '@/lib/crm-field-perms';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const route = await import('@/app/api/crm/live/route');

beforeEach(() => {
  session.user = null;
});

const post = (body: unknown) =>
  route.POST(new NextRequest('http://x/api/crm/live', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));

async function sig(body: unknown): Promise<string> {
  const res = await post(body);
  expect(res.status).toBe(200);
  return ((await res.json()) as { sig: string }).sig;
}

/** Visibilidad "solo los suyos": el member ve su lead, no el del compañero. */
async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  await setMemberVisibility(ws, 'mine');
  const secret = await createCustomField(ws, { entity: 'leads', name: 'secret', label: 'Secret', type: 'text' });
  await setFieldPermissions(ws, secret.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
  const hiddenA = await createContact(ws, { firstName: 'Hidden A', ownerId: w.friend.id });
  const hiddenB = await createContact(ws, { firstName: 'Hidden B', ownerId: w.friend.id });
  const mine = await createLead(ws, { name: 'Lead mine', ownerId: w.member.id, contactId: hiddenA.id, custom: { secret: 'a' } });
  const theirs = await createLead(ws, { name: 'Lead theirs', ownerId: w.friend.id });
  return { w, ws, mine, theirs, hiddenB };
}

describe('en vivo: la ficha de un lead', () => {
  it('anónimo 401; otro workspace y el lead de otro member, 404', async () => {
    const s = await setup('lead-live-access');
    expect((await post({ record: { kind: 'lead', id: s.mine.id } })).status).toBe(401);
    session.user = asOwner(s.w.stranger);
    expect((await post({ record: { kind: 'lead', id: s.mine.id } })).status).toBe(404);
    session.user = asMember(s.w.owner, s.w.member);
    expect((await post({ record: { kind: 'lead', id: s.theirs.id } })).status).toBe(404);
    expect((await post({ record: { kind: 'lead', id: s.mine.id } })).status).toBe(200);
    expect((await post({ record: { kind: 'ticket', id: s.mine.id } })).status).toBe(400);
  });

  it('member: un campo oculto o pasar entre dos contactos que no ve no mueve la firma; un cambio visible sí', async () => {
    const s = await setup('lead-live-hidden');
    session.user = asMember(s.w.owner, s.w.member);
    const rec = { record: { kind: 'lead', id: s.mine.id } };
    const r0 = await sig(rec);
    await updateLead(s.ws, s.mine.id, { custom: { secret: 'b' } });
    await updateLead(s.ws, s.mine.id, { contactId: s.hiddenB.id });
    await updateLead(s.ws, s.theirs.id, { name: 'Renamed theirs' });
    expect(await sig(rec)).toBe(r0);
    await updateLead(s.ws, s.mine.id, { name: 'Renamed mine' });
    expect(await sig(rec)).not.toBe(r0);
  });

  it('una nota en el lead y un cambio de etapa mueven la firma; borrado, 404', async () => {
    const s = await setup('lead-live-activity');
    session.user = asMember(s.w.owner, s.w.member);
    const rec = { record: { kind: 'lead', id: s.mine.id } };
    const r0 = await sig(rec);
    await createActivity(s.ws, { type: 'note', subject: 'n', body: 'x', leadId: s.mine.id, ownerId: s.w.member.id });
    const r1 = await sig(rec);
    expect(r1).not.toBe(r0);
    const stages = await ensureLeadStages(s.ws);
    const other = stages.find((st) => st.id !== s.mine.stage_id);
    expect(other).toBeTruthy();
    await updateLead(s.ws, s.mine.id, { stageId: other!.id });
    expect(await sig(rec)).not.toBe(r1);
    await getDb().prepare('DELETE FROM crm_leads WHERE id = ?').run(s.mine.id);
    expect((await post(rec)).status).toBe(404);
  });

  it('owner: ve también el campo oculto para members', async () => {
    const s = await setup('lead-live-owner');
    session.user = asOwner(s.w.owner);
    const rec = { record: { kind: 'lead', id: s.theirs.id } };
    const r0 = await sig(rec);
    await updateLead(s.ws, s.theirs.id, { custom: { secret: 'v' } });
    expect(await sig(rec)).not.toBe(r0);
  });
});
