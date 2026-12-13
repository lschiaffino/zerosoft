/**
 * Documentos de projects e iniciativas (lib/track-documents): acceso por
 * mirada (anónimo, otro workspace, invitado de Track, compañera y owner),
 * crear una página nueva, sumar una existente (solo del workspace), quitarla
 * sin borrar la página, permisos de Docs (teamspace privado, rol de lectura),
 * borrar el project y la migración que pasa los links del importador.
 */
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import { getClient, getDb } from '@/lib/db';
import { createProject, deleteProject } from '@/lib/track-data';
import { runAsTrackViewer, setGuest, setProjectVisibility } from '@/lib/track-access';
import { createPlan, deletePlan } from '@/lib/track-plans';
import { createInitiative, deleteInitiative } from '@/lib/track-initiatives';
import { initiativeCreateSchema, planCreateSchema } from '@/lib/track-planning-schema';
import { createDocPage } from '@/lib/docs';
import { createTeamspace, updateDocsSettings } from '@/lib/docs-access';
import migration from '@/lib/schema/migration-files/20261210_0930_track_documents';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const planDocs = await import('@/lib/routes/track/plans/[id]/documents/route');
const planDoc = await import('@/lib/routes/track/plans/[id]/documents/[pageId]/route');
const iniDocs = await import('@/lib/routes/track/initiatives/[id]/documents/route');
const iniDoc = await import('@/lib/routes/track/initiatives/[id]/documents/[pageId]/route');

const inTeam = (u: SessionUser, teamId: string) => ({ ...u, team: { id: teamId } }) as unknown as SessionUser;
const req = (method: string, body?: unknown) =>
  new NextRequest('http://localhost/x', { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const P = (id: string, pageId = '') => ({ params: Promise.resolve({ id, pageId }) });

async function run<T>(who: SessionUser | null, viewerId: string | null, fn: () => Promise<T>): Promise<T> {
  session.user = who;
  return viewerId ? runAsTrackViewer(viewerId, fn, 'app') : fn();
}

type Doc = { id: string; title: string };

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const guest = await makeUser(`${label}-guest`);
  const { addMember } = await import('@/lib/teams');
  await addMember(w.team.id, guest.id, 'member');
  const team = await createProject(w.owner.id, w.team.id, { name: 'Team' });
  await setGuest(w.team.id, guest.email, [team.id], w.owner.id);
  const scope = { teamId: w.team.id, ownerId: w.owner.id };
  const created = await createPlan(scope, w.owner.id, planCreateSchema.parse({ name: 'Launch plan' }));
  if (!created.ok) throw new Error(created.error);
  const initiative = await createInitiative(scope, w.owner.id, initiativeCreateSchema.parse({ name: 'Grow' }));
  const owner = inTeam(asOwner(w.owner), w.team.id);
  const member = inTeam(asMember(w.owner, w.member), w.team.id);
  const guestUser = inTeam(asMember(w.owner, guest), w.team.id);
  return { w, guest, plan: created.plan, initiative, owner, member, guestUser };
}

async function list(who: SessionUser, viewerId: string, planId: string): Promise<Doc[]> {
  const res = await run(who, viewerId, () => planDocs.GET(req('GET'), P(planId)));
  expect(res.status).toBe(200);
  return ((await res.json()) as { rows: Doc[] }).rows;
}

describe('documentos de projects e iniciativas: acceso', () => {
  it('anónimo 401; otro workspace e invitado de Track 404', async () => {
    const { w, guest, plan, initiative, guestUser } = await setup('tdoc-a');
    expect((await run(null, null, () => planDocs.GET(req('GET'), P(plan.id)))).status).toBe(401);
    expect((await run(null, null, () => planDocs.POST(req('POST', { title: 'x' }), P(plan.id)))).status).toBe(401);
    expect((await run(null, null, () => planDoc.DELETE(req('DELETE'), P(plan.id, 'x')))).status).toBe(401);
    expect((await run(asOwner(w.stranger), w.stranger.id, () => planDocs.GET(req('GET'), P(plan.id)))).status).toBe(404);
    expect((await run(asOwner(w.stranger), w.stranger.id, () => iniDocs.POST(req('POST', { title: 'x' }), P(initiative.id)))).status).toBe(404);
    expect((await run(guestUser, guest.id, () => planDocs.GET(req('GET'), P(plan.id)))).status).toBe(404);
    expect((await run(guestUser, guest.id, () => iniDocs.POST(req('POST', { title: 'x' }), P(initiative.id)))).status).toBe(404);
    // Nada se creó en Docs por esos intentos.
    const n = (await getDb().prepare("SELECT COUNT(*) AS n FROM docs_pages WHERE user_id = ? AND title = 'x'").get(w.owner.id)) as { n: number };
    expect(Number(n.n)).toBe(0);
  });
});

describe('documentos de projects e iniciativas: crear, sumar y quitar', () => {
  it('una compañera crea un documento: página de Docs del workspace, en la lista del project y no en la iniciativa', async () => {
    const { w, plan, initiative, owner, member } = await setup('tdoc-b');
    const res = await run(member, w.member.id, () => planDocs.POST(req('POST', { title: '  Spec  ' }), P(plan.id)));
    expect(res.status).toBe(201);
    const doc = (await res.json()) as Doc;
    expect(doc.title).toBe('Spec');
    const page = (await getDb().prepare('SELECT user_id, archived FROM docs_pages WHERE id = ?').get(doc.id)) as { user_id: string; archived: number };
    expect(page).toEqual({ user_id: w.owner.id, archived: 0 });
    expect((await list(owner, w.owner.id, plan.id)).map((d) => d.id)).toEqual([doc.id]);
    const ini = (await (await run(owner, w.owner.id, () => iniDocs.GET(req('GET'), P(initiative.id)))).json()) as { rows: Doc[] };
    expect(ini.rows).toEqual([]);
    // Sin título también (Linear abre el documento vacío).
    const empty = await run(member, w.member.id, () => iniDocs.POST(req('POST', {}), P(initiative.id)));
    expect(empty.status).toBe(201);
  });

  it('sumar una página existente: del workspace sí (una vez), de otro workspace no', async () => {
    const { w, plan, owner, member } = await setup('tdoc-c');
    const existing = await createDocPage(w.owner.id, { title: 'Brief' });
    const foreign = await createDocPage(w.stranger.id, { title: 'Theirs' });
    expect((await run(member, w.member.id, () => planDocs.POST(req('POST', { pageId: existing.id }), P(plan.id)))).status).toBe(201);
    expect((await run(member, w.member.id, () => planDocs.POST(req('POST', { pageId: existing.id }), P(plan.id)))).status).toBe(201);
    expect((await run(member, w.member.id, () => planDocs.POST(req('POST', { pageId: foreign.id }), P(plan.id)))).status).toBe(404);
    expect((await run(member, w.member.id, () => planDocs.POST(req('POST', { pageId: 'nope' }), P(plan.id)))).status).toBe(404);
    expect((await list(owner, w.owner.id, plan.id)).map((d) => d.title)).toEqual(['Brief']);
  });

  it('quitar lo saca de la lista y la página sigue en Docs; borrar el project o la iniciativa limpia la lista', async () => {
    const { w, plan, initiative, owner, member } = await setup('tdoc-d');
    const doc = (await (await run(member, w.member.id, () => planDocs.POST(req('POST', { title: 'Notes' }), P(plan.id)))).json()) as Doc;
    expect((await run(member, w.member.id, () => planDoc.DELETE(req('DELETE'), P(plan.id, doc.id)))).status).toBe(200);
    expect((await run(member, w.member.id, () => planDoc.DELETE(req('DELETE'), P(plan.id, doc.id)))).status).toBe(404);
    expect(await list(owner, w.owner.id, plan.id)).toEqual([]);
    expect(await getDb().prepare('SELECT id FROM docs_pages WHERE id = ?').get(doc.id)).toBeTruthy();

    await run(owner, w.owner.id, () => planDocs.POST(req('POST', { pageId: doc.id }), P(plan.id)));
    await run(owner, w.owner.id, () => iniDocs.POST(req('POST', { pageId: doc.id }), P(initiative.id)));
    expect((await run(owner, w.owner.id, () => iniDoc.DELETE(req('DELETE'), P(initiative.id, 'other')))).status).toBe(404);
    await deletePlan(plan.id);
    await deleteInitiative(initiative.id);
    const left = (await getDb().prepare('SELECT COUNT(*) AS n FROM track_documents WHERE page_id = ?').get(doc.id)) as { n: number };
    expect(Number(left.n)).toBe(0);
  });
});

describe('documentos de projects e iniciativas: permisos de Docs', () => {
  it('una página de un teamspace privado no aparece (ni su título) a quien no es miembro', async () => {
    const { w, plan, owner, member } = await setup('tdoc-e');
    const ts = await createTeamspace(w.owner.id, w.owner.id, { name: 'Leadership', access: 'private' });
    const secret = await createDocPage(w.owner.id, { title: 'Comp plan', teamspace_id: ts.id });
    const open = await createDocPage(w.owner.id, { title: 'Roadmap notes' });
    await run(owner, w.owner.id, () => planDocs.POST(req('POST', { pageId: secret.id }), P(plan.id)));
    await run(owner, w.owner.id, () => planDocs.POST(req('POST', { pageId: open.id }), P(plan.id)));
    expect((await list(owner, w.owner.id, plan.id)).map((d) => d.title).sort()).toEqual(['Comp plan', 'Roadmap notes']);
    const seen = await list(member, w.member.id, plan.id);
    expect(seen.map((d) => d.title)).toEqual(['Roadmap notes']);
    expect(JSON.stringify(seen)).not.toContain('Comp plan');
    // Tampoco la puede sumar en otro lado.
    expect((await run(member, w.member.id, () => planDocs.POST(req('POST', { pageId: secret.id }), P(plan.id)))).status).toBe(404);
  });

  it('con rol de lectura en Docs no crea páginas (403), pero suma las que ya existen', async () => {
    const { w, plan, member } = await setup('tdoc-f');
    await updateDocsSettings(w.owner.id, { member_role: 'view' });
    const res = await run(member, w.member.id, () => planDocs.POST(req('POST', { title: 'Nope' }), P(plan.id)));
    expect(res.status).toBe(403);
    const page = await createDocPage(w.owner.id, { title: 'Existing' });
    expect((await run(member, w.member.id, () => planDocs.POST(req('POST', { pageId: page.id }), P(plan.id)))).status).toBe(201);
  });
});

describe('migración: los documentos que el importador dejó como links', () => {
  it('pasan a la lista del project, una vez, sin romperse con links raros', async () => {
    const { w, plan, owner } = await setup('tdoc-g');
    const page = await createDocPage(w.owner.id, { title: 'Imported spec' });
    const links = [{ url: 'https://example.com', title: 'Site' }, 'not-an-object', { url: `/app/docs/${page.id}`, title: 'Imported spec' }, { url: '/app/docs/missing' }];
    await getDb().prepare('UPDATE track_plans SET links = ? WHERE id = ?').run(JSON.stringify(links), plan.id);
    await migration.up(getClient());
    await migration.up(getClient());
    expect((await list(owner, w.owner.id, plan.id)).map((d) => d.id)).toEqual([page.id]);
  });
});

const teamDocs = await import('@/lib/routes/track/projects/[id]/documents/route');
const teamDoc = await import('@/lib/routes/track/projects/[id]/documents/[pageId]/route');

describe('documentos de un team (como los team documents de Linear)', () => {
  it('acceso: anónimo 401, otro workspace 404; la invitada solo ve su team; un team privado solo para sus miembros', async () => {
    const { w, guest, owner, member, guestUser } = await setup('tdoc-t1');
    const team = await createProject(w.owner.id, w.team.id, { name: 'Web' });
    expect((await run(null, null, () => teamDocs.GET(req('GET'), P(team.id)))).status).toBe(401);
    expect((await run(null, null, () => teamDoc.DELETE(req('DELETE'), P(team.id, 'x')))).status).toBe(401);
    expect((await run(asOwner(w.stranger), w.stranger.id, () => teamDocs.GET(req('GET'), P(team.id)))).status).toBe(404);
    expect((await run(asOwner(w.stranger), w.stranger.id, () => teamDocs.POST(req('POST', { title: 'x' }), P(team.id)))).status).toBe(404);
    // La invitada de Track ve solo el team al que la invitaron (el de setup), no este.
    expect((await run(guestUser, guest.id, () => teamDocs.GET(req('GET'), P(team.id)))).status).toBe(404);
    // Privado: la compañera que no es miembro no lo ve.
    await setProjectVisibility(team.id, 'private', w.owner.id);
    expect((await run(member, w.member.id, () => teamDocs.GET(req('GET'), P(team.id)))).status).toBe(404);
    expect((await run(member, w.member.id, () => teamDocs.POST(req('POST', { title: 'x' }), P(team.id)))).status).toBe(404);
    expect((await run(owner, w.owner.id, () => teamDocs.GET(req('GET'), P(team.id)))).status).toBe(200);
    const n = (await getDb().prepare("SELECT COUNT(*) AS n FROM docs_pages WHERE user_id = ? AND title = 'x'").get(w.owner.id)) as { n: number };
    expect(Number(n.n)).toBe(0);
  });

  it('crear, sumar y quitar; la lista es del team y no se mezcla con la de un project; borrar el team la limpia', async () => {
    const { w, plan, owner, member } = await setup('tdoc-t2');
    const team = await createProject(w.owner.id, w.team.id, { name: 'Mobile' });
    const created = await run(member, w.member.id, () => teamDocs.POST(req('POST', { title: 'Runbook' }), P(team.id)));
    expect(created.status).toBe(201);
    const doc = (await created.json()) as Doc;
    const existing = await createDocPage(w.owner.id, { title: 'Onboarding' });
    expect((await run(member, w.member.id, () => teamDocs.POST(req('POST', { pageId: existing.id }), P(team.id)))).status).toBe(201);
    const rowsOf = async () => ((await (await run(owner, w.owner.id, () => teamDocs.GET(req('GET'), P(team.id)))).json()) as { rows: Doc[] }).rows;
    expect((await rowsOf()).map((d) => d.title).sort()).toEqual(['Onboarding', 'Runbook']);
    expect(await list(owner, w.owner.id, plan.id)).toEqual([]);

    expect((await run(member, w.member.id, () => teamDoc.DELETE(req('DELETE'), P(team.id, existing.id)))).status).toBe(200);
    expect((await run(member, w.member.id, () => teamDoc.DELETE(req('DELETE'), P(team.id, existing.id)))).status).toBe(404);
    expect((await rowsOf()).map((d) => d.id)).toEqual([doc.id]);
    expect(await getDb().prepare('SELECT id FROM docs_pages WHERE id = ?').get(existing.id)).toBeTruthy();

    await deleteProject(team.id);
    const left = (await getDb().prepare("SELECT COUNT(*) AS n FROM track_documents WHERE entity_type = 'team' AND entity_id = ?").get(team.id)) as { n: number };
    expect(Number(left.n)).toBe(0);
    expect(await getDb().prepare('SELECT id FROM docs_pages WHERE id = ?').get(doc.id)).toBeTruthy();
  });
});
