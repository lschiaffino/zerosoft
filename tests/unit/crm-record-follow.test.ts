/**
 * CRM — seguir un registro (lib/crm-follows.ts): el owner lo sigue por
 * defecto, Seguir y Dejar de seguir desde la ficha y desde la tabla, el
 * filtro "Registros que sigo" y los avisos (nota, comentario, cambio de
 * etapa) con dedupe y respetando lo que cada persona ve. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createContact, createDeal, createPipeline, createStage, listContacts } from '@/lib/crm';
import { createLead, createLeadStage } from '@/lib/crm-leads';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { followCopyKey, followersOf, followingSql, isFollowing, notifyFollowers, setFollow, visibleFollowIds } from '@/lib/crm-follows';
import { listNotifications } from '@/lib/notifications';
import { compileRule } from '@/lib/crm-filters';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const followsRoute = await import('@/app/api/crm/follows/route');
const activitiesRoute = await import('@/app/api/crm/activities/route');
const commentsRoute = await import('@/lib/routes/crm/activities/[id]/comments/route');
const moveRoute = await import('@/lib/routes/crm/deals/[id]/move/route');
const leadRoute = await import('@/lib/routes/crm/leads/[id]/route');
const contactsBulk = await import('@/app/api/crm/contacts/bulk/route');

beforeEach(() => {
  session.user = null;
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const send = (method: string, body: unknown, url = 'http://x/api/crm/follows') =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

async function follows(userId: string) {
  return (await listNotifications(userId)).filter((n) => (n.type as string) === 'crm_follow');
}

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  const contact = await createContact(ws, { firstName: 'Ada', lastName: 'Follow', email: `${label}-ada@example.test`, ownerId: ws });
  const memberContact = await createContact(ws, { firstName: 'Mo', lastName: 'Member', email: `${label}-mo@example.test`, ownerId: w.member.id });
  const p = await createPipeline(ws, 'Sales');
  const s1 = (await createStage(ws, p.id, { name: 'Open' }))!;
  const s2 = (await createStage(ws, p.id, { name: 'Proposal' }))!;
  const d = await createDeal(ws, { name: 'Big deal', pipelineId: p.id, stageId: s1.id, ownerId: ws });
  if (!d.ok) throw new Error('deal');
  return { w, ws, contact, memberContact, deal: d.deal, s1, s2 };
}

describe('seguir: estado y permisos', () => {
  it('el owner sigue sus registros por defecto y puede dejar de seguirlos', async () => {
    const s = await setup('fw-default');
    expect(await isFollowing(s.ws, s.ws, { entity: 'contact', id: s.contact.id })).toBe(true);
    expect(await isFollowing(s.ws, s.w.member.id, { entity: 'contact', id: s.contact.id })).toBe(false);
    session.user = asOwner(s.w.owner);
    const off = await followsRoute.POST(send('POST', { entity: 'contact', ids: [s.contact.id], follow: false }));
    expect(off.status).toBe(200);
    expect(await isFollowing(s.ws, s.ws, { entity: 'contact', id: s.contact.id })).toBe(false);
    const get = await followsRoute.GET(new NextRequest(`http://x/api/crm/follows?entity=contact&id=${s.contact.id}`));
    expect(await get.json()).toMatchObject({ following: false });
    // Sin owner propio cuenta el dueño del workspace; quien no eligió nada no aparece.
    const map = await followersOf(s.ws, [{ entity: 'contact', id: s.memberContact.id }]);
    expect([...map.keys()]).toEqual([s.w.member.id]);
  });

  it('nadie sigue lo que no ve: otro workspace o un registro fuera de su alcance responde 404', async () => {
    const s = await setup('fw-perms');
    await setMemberVisibility(s.ws, 'mine');
    session.user = asMember(s.w.owner, s.w.member);
    expect((await followsRoute.POST(send('POST', { entity: 'contact', ids: [s.contact.id], follow: true }))).status).toBe(404);
    expect((await followsRoute.GET(new NextRequest(`http://x/api/crm/follows?entity=contact&id=${s.contact.id}`))).status).toBe(404);
    // Uno visible y uno no: solo cuenta el visible.
    const mixed = await followsRoute.POST(send('POST', { entity: 'contact', ids: [s.contact.id, s.memberContact.id], follow: true }));
    expect(await mixed.json()).toMatchObject({ count: 1 });
    // Un workspace ajeno no ve nada de este.
    session.user = asOwner(s.w.stranger);
    expect((await followsRoute.POST(send('POST', { entity: 'contact', ids: [s.memberContact.id], follow: true }))).status).toBe(404);
    expect(await visibleFollowIds(s.w.stranger.id, 'contact', [s.memberContact.id], null)).toEqual([]);
    // Sin sesión, 401; entidad inválida, 400.
    session.user = null;
    expect((await followsRoute.POST(send('POST', { entity: 'contact', ids: ['x'], follow: true }))).status).toBe(401);
    session.user = asOwner(s.w.owner);
    expect((await followsRoute.POST(send('POST', { entity: 'ticket', ids: ['x'], follow: true }))).status).toBe(400);
  });

  it('la acción masiva sigue los elegidos y el filtro "Registros que sigo" los devuelve', async () => {
    const s = await setup('fw-bulk');
    session.user = asMember(s.w.owner, s.w.friend);
    const res = await contactsBulk.POST(send('POST', { action: 'follow', ids: [s.contact.id] }, 'http://x/api/crm/contacts/bulk'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ count: 1 });
    const filters = { v: 1 as const, groups: [{ rules: [{ f: 'following', o: 'true' }] }] };
    const mine = await listContacts(s.ws, { filters, filterEnv: { viewerId: s.w.friend.id } });
    expect(mine.rows.map((r) => r.id)).toEqual([s.contact.id]);
    // El owner del workspace sigue el suyo por defecto (no el de member).
    const owner = await listContacts(s.ws, { filters, filterEnv: { viewerId: s.ws } });
    expect(owner.rows.map((r) => r.id)).toEqual([s.contact.id]);
    const not = await listContacts(s.ws, { filters: { v: 1, groups: [{ rules: [{ f: 'following', o: 'false' }] }] }, filterEnv: { viewerId: s.w.friend.id } });
    expect(not.rows.map((r) => r.id)).toEqual([s.memberContact.id]);
    // Sin quien mira, la regla no se aplica; fuera de contactos/empresas/deals tampoco.
    expect(compileRule({ alias: 'c', fields: {} }, { f: 'following', o: 'true' })).toBeNull();
    expect(compileRule({ alias: 'zz', fields: {}, viewerId: 'u' }, { f: 'following', o: 'true' })).toBeNull();
    // Dejar de seguir desde la tabla.
    await contactsBulk.POST(send('POST', { action: 'unfollow', ids: [s.contact.id] }, 'http://x/api/crm/contacts/bulk'));
    expect(await isFollowing(s.ws, s.w.friend.id, { entity: 'contact', id: s.contact.id })).toBe(false);
  });

  it('la condición SQL solo toma la entidad de la lista conocida', () => {
    expect(followingSql('c', 'contact', 'u1').args).toEqual(['u1', 'u1']);
    expect(() => followingSql('c', "contact'; --" as never, 'u1')).toThrow();
    expect(followCopyKey({ kind: 'stage', record: { entity: 'deal', id: 'd' }, stageName: 'X' })).toBe('crmFollowStage');
    expect(followCopyKey({ kind: 'activity', activity: { type: 'call' } as never })).toBe('crmFollowCall');
    expect(followCopyKey({ kind: 'activity', activity: { type: 'other' } as never })).toBe('crmFollowActivity');
  });
});

describe('seguir: avisos', () => {
  it('una nota avisa a quien sigue (no a quien la escribe), sin el texto de la nota', async () => {
    const s = await setup('fw-note');
    await setFollow(s.ws, s.w.friend.id, 'contact', [s.contact.id], true);
    session.user = asMember(s.w.owner, s.w.member);
    const res = await activitiesRoute.POST(send('POST', { type: 'note', body: 'secret pricing detail', contactId: s.contact.id }, 'http://x/api/crm/activities'));
    expect(res.status).toBe(201);
    const owner = await follows(s.ws);
    const friend = await follows(s.w.friend.id);
    expect(owner).toHaveLength(1);
    expect(friend).toHaveLength(1);
    expect(friend[0].href).toBe(`/app/crm/contacts/${s.contact.id}`);
    expect(friend[0].title).toContain('Ada Follow');
    expect(`${friend[0].title} ${friend[0].body ?? ''}`).not.toContain('secret pricing');
    expect(await follows(s.w.member.id)).toHaveLength(0);
  });

  it('dedupe: el mismo evento en dos registros que sigue avisa una vez, y a quien mencionaron solo le llega la mención', async () => {
    const s = await setup('fw-dedupe');
    await setFollow(s.ws, s.w.friend.id, 'contact', [s.contact.id], true);
    await setFollow(s.ws, s.w.friend.id, 'deal', [s.deal.id], true);
    await setFollow(s.ws, s.w.member.id, 'contact', [s.contact.id], true);
    session.user = asOwner(s.w.owner);
    const member = (await listNotifications(s.w.member.id))[0];
    expect(member).toBeUndefined();
    const memberName = s.w.member.name ?? s.w.member.email;
    const res = await activitiesRoute.POST(
      send('POST', { type: 'note', subject: 'Intro', body: `@${memberName} please check`, contactId: s.contact.id, dealId: s.deal.id }, 'http://x/api/crm/activities'),
    );
    expect(res.status).toBe(201);
    const friend = await follows(s.w.friend.id);
    expect(friend).toHaveLength(1);
    // El deal es el registro más específico: el aviso apunta ahí.
    expect(friend[0].href).toBe(`/app/crm/deals/${s.deal.id}`);
    const memberAll = await listNotifications(s.w.member.id);
    expect(memberAll.filter((n) => (n.type as string) === 'crm_follow')).toHaveLength(0);
    expect(memberAll.filter((n) => n.type === 'mention')).toHaveLength(1);
    // Volver a avisar lo mismo no duplica.
    const { getDb } = await import('@/lib/db');
    const activity = (await getDb().prepare("SELECT * FROM crm_activities WHERE user_id = ? AND subject = 'Intro'").get(s.ws)) as never;
    await notifyFollowers({ workspaceId: s.ws, actor: { id: s.ws, name: null, email: s.w.owner.email }, event: { kind: 'activity', activity } });
    expect(await follows(s.w.friend.id)).toHaveLength(1);
  });

  it('quien sigue pero ya no ve el registro no recibe nada', async () => {
    const s = await setup('fw-lost');
    await setFollow(s.ws, s.w.member.id, 'contact', [s.contact.id], true);
    await setMemberVisibility(s.ws, 'mine');
    session.user = asMember(s.w.owner, s.w.friend, 'admin');
    expect((await activitiesRoute.POST(send('POST', { type: 'note', body: 'hello', contactId: s.contact.id }, 'http://x/api/crm/activities'))).status).toBe(201);
    expect(await follows(s.w.member.id)).toHaveLength(0);
    expect(await follows(s.ws)).toHaveLength(1);
    // Quien dejó el workspace tampoco: no tiene el CRM ahí.
    await setFollow(s.ws, s.w.stranger.id, 'contact', [s.contact.id], true);
    expect((await activitiesRoute.POST(send('POST', { type: 'note', body: 'again', contactId: s.contact.id }, 'http://x/api/crm/activities'))).status).toBe(201);
    expect(await follows(s.w.stranger.id)).toHaveLength(0);
  });

  it('un comentario avisa a quien sigue; el cambio de etapa de un deal y de un lead también', async () => {
    const s = await setup('fw-stage');
    await setFollow(s.ws, s.w.friend.id, 'deal', [s.deal.id], true);
    session.user = asOwner(s.w.owner);
    const note = await activitiesRoute.POST(send('POST', { type: 'note', body: 'first', dealId: s.deal.id }, 'http://x/api/crm/activities'));
    const { id: activityId } = (await note.json()) as { id: string };
    const res = await commentsRoute.POST(send('POST', { body: 'a comment' }, `http://x/api/crm/activities/${activityId}/comments`), ctx(activityId));
    expect(res.status).toBe(201);
    const afterComment = await follows(s.w.friend.id);
    expect(afterComment).toHaveLength(2);
    expect(afterComment.some((n) => n.source_type === 'crm_activity_comment')).toBe(true);

    const move = await moveRoute.POST(send('POST', { stageId: s.s2.id }, `http://x/api/crm/deals/${s.deal.id}/move`), ctx(s.deal.id));
    expect(move.status).toBe(200);
    const all = await follows(s.w.friend.id);
    expect(all).toHaveLength(3);
    const stage = all.find((n) => n.source_type === 'crm_deal');
    expect(stage?.title).toContain('Proposal');
    expect(stage?.title).toContain('Big deal');
    // Moverlo a la misma etapa no avisa.
    await moveRoute.POST(send('POST', { stageId: s.s2.id }, `http://x/api/crm/deals/${s.deal.id}/move`), ctx(s.deal.id));
    expect(await follows(s.w.friend.id)).toHaveLength(3);

    // Lead: el owner (member) lo sigue por defecto y recibe el cambio de etapa que hace otra persona.
    const lead = await createLead(s.ws, { name: 'Warm lead', ownerId: s.w.member.id });
    const next = await createLeadStage(s.ws, { name: 'Contacted', kind: 'open' });
    const patch = await leadRoute.PATCH(send('PATCH', { stageId: next.id }, `http://x/api/crm/leads/${lead.id}`), ctx(lead.id));
    expect(patch.status).toBe(200);
    const leadNotes = await follows(s.w.member.id);
    expect(leadNotes).toHaveLength(1);
    expect(leadNotes[0].href).toBe(`/app/crm/leads/${lead.id}`);
  });
});
