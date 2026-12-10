import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import { getDb } from '@/lib/db';
import { createPlan } from '@/lib/track-plans';
import { initiativeCreateSchema, planCreateSchema } from '@/lib/track-planning-schema';
import { createPlanUpdate } from '@/lib/track-plan-updates';
import { createInitiative } from '@/lib/track-initiatives';
import { createInitiativeUpdate } from '@/lib/track-initiative-updates';
import { createProject } from '@/lib/track-data';
import { setProjectVisibility } from '@/lib/track-access';
import { listPulse } from '@/lib/track-pulse';
import { createPulseFeed, deletePulseFeed, getPulseFeed, listPulseFeeds, pulseFeedOptions, PULSE_FEEDS_MAX, updatePulseFeed } from '@/lib/track-pulse-feeds';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

/**
 * Feeds propios de Track › Updates (los custom feeds del Pulse de Linear): los updates de los equipos, projects e
 * iniciativas elegidos, de la persona y del workspace; al guardar solo queda lo que la persona ve.
 */

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const feedsRoute = await import('@/app/api/track/pulse-feeds/route');
const feedRoute = await import('@/lib/routes/track/pulse-feeds/[id]/route');
const updatesRoute = await import('@/app/api/track/updates/route');

beforeEach(() => {
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  session.user = null;
});

/** Workspace con un equipo, tres projects (uno suelto, uno del equipo, uno de la iniciativa) y una iniciativa, con un update cada uno. */
async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const scope = { teamId: w.team.id, ownerId: w.owner.id };
  const plan = async (name: string) => {
    const r = await createPlan(scope, w.owner.id, planCreateSchema.parse({ name: `${name} ${label}` }));
    if (!r.ok) throw new Error(r.error);
    await createPlanUpdate(r.plan, w.owner.id, { health: 'on_track', body: `Update of ${name}` });
    return r.plan;
  };
  const loose = await plan('Loose');
  const ofTeam = await plan('OfTeam');
  const ofInitiative = await plan('OfInitiative');
  const other = await plan('Other');
  const team = await createProject(w.owner.id, w.team.id, { name: `Mobile ${label}`, slug: `mob-${crypto.randomUUID().slice(0, 6)}` });
  await getDb().prepare('INSERT INTO track_plan_teams (plan_id, project_id) VALUES (?, ?)').run(ofTeam.id, team.id);
  const initiative = await createInitiative(scope, w.owner.id, initiativeCreateSchema.parse({ name: `Growth ${label}` }));
  await getDb().prepare('INSERT INTO track_initiative_plans (initiative_id, plan_id) VALUES (?, ?)').run(initiative.id, ofInitiative.id);
  await createInitiativeUpdate(initiative, w.owner.id, { health: 'at_risk', body: 'Update of the initiative' });
  return { w, scope, loose, ofTeam, ofInitiative, other, team, initiative };
}

const bodies = async (s: Awaited<ReturnType<typeof setup>>, feed: NonNullable<Parameters<typeof listPulse>[2]>['feed']) =>
  (await listPulse(s.scope, s.w.member.id, { feed })).items.map((i) => i.body).sort();

describe('Track: feeds propios de Updates', () => {
  it('trae los updates de lo elegido: el project, los projects del equipo, los de la iniciativa y la iniciativa misma', async () => {
    const s = await setup('pf-mix');
    expect(await bodies(s, { teams: [], plans: [s.loose.id], initiatives: [] })).toEqual(['Update of Loose']);
    expect(await bodies(s, { teams: [s.team.id], plans: [], initiatives: [] })).toEqual(['Update of OfTeam']);
    expect(await bodies(s, { teams: [], plans: [], initiatives: [s.initiative.id] })).toEqual(['Update of OfInitiative', 'Update of the initiative']);
    expect(await bodies(s, { teams: [s.team.id], plans: [s.loose.id], initiatives: [s.initiative.id] })).toEqual([
      'Update of Loose',
      'Update of OfInitiative',
      'Update of OfTeam',
      'Update of the initiative',
    ]);
    // Nada elegido: nada (nunca "todo el workspace").
    expect(await bodies(s, { teams: [], plans: [], initiatives: [] })).toEqual([]);
  });

  it('al guardar solo queda lo que la persona ve en ese workspace; sin nada elegido o sin nombre, no se guarda', async () => {
    const s = await setup('pf-clean');
    const elsewhere = await setup('pf-clean-other');
    const secret = await createProject(s.w.owner.id, s.w.team.id, { name: 'Secret pf', slug: `sec-${crypto.randomUUID().slice(0, 6)}` });
    await setProjectVisibility(secret.id, 'private', s.w.owner.id);
    // El miembro no ve el equipo privado: no está entre lo que puede elegir.
    const opts = await pulseFeedOptions(s.scope, s.w.member.id);
    expect(opts.teams.map((t) => t.id)).toContain(s.team.id);
    expect(opts.teams.map((t) => t.id)).not.toContain(secret.id);
    expect(opts.plans.map((p) => p.id)).toEqual(expect.arrayContaining([s.loose.id, s.ofTeam.id]));
    expect(opts.plans.map((p) => p.id)).not.toContain(elsewhere.loose.id);

    const res = await createPulseFeed(s.scope, s.w.member.id, {
      name: '  Mobile  ',
      teams: [s.team.id, secret.id, s.team.id],
      plans: [elsewhere.loose.id, s.loose.id],
      initiatives: [elsewhere.initiative.id],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.feed).toMatchObject({ name: 'Mobile', teams: [s.team.id], plans: [s.loose.id], initiatives: [] });
    // Solo con cosas de otro workspace, o sin nombre: no.
    expect(await createPulseFeed(s.scope, s.w.member.id, { name: 'X', teams: [], plans: [elsewhere.loose.id], initiatives: [] })).toEqual({ ok: false, error: 'invalid_input' });
    expect(await createPulseFeed(s.scope, s.w.member.id, { name: '  ', teams: [s.team.id], plans: [], initiatives: [] })).toEqual({ ok: false, error: 'invalid_input' });
  });

  it('son de la persona y del workspace: otro no los ve, edita ni borra; y hay un tope', async () => {
    const s = await setup('pf-own');
    const res = await createPulseFeed(s.scope, s.w.member.id, { name: 'Mine', teams: [], plans: [s.loose.id], initiatives: [] });
    if (!res.ok) throw new Error(res.error);
    const id = res.feed.id;
    expect(await listPulseFeeds(s.scope, s.w.friend.id)).toEqual([]);
    expect(await getPulseFeed(s.scope, s.w.friend.id, id)).toBeNull();
    expect(await updatePulseFeed(s.scope, s.w.friend.id, id, { name: 'Hijack', teams: [], plans: [s.loose.id], initiatives: [] })).toEqual({ ok: false, error: 'not_found' });
    expect(await deletePulseFeed(s.scope, s.w.friend.id, id)).toBe(false);
    // En su workspace propio no aparece.
    expect(await listPulseFeeds({ teamId: null, ownerId: s.w.member.id }, s.w.member.id)).toEqual([]);
    // Renombrar y cambiar las fuentes.
    const edited = await updatePulseFeed(s.scope, s.w.member.id, id, { name: 'Mine 2', teams: [s.team.id], plans: [], initiatives: [] });
    expect(edited).toMatchObject({ ok: true, feed: { name: 'Mine 2', teams: [s.team.id], plans: [] } });
    // Tope por persona y workspace.
    for (let i = 1; i < PULSE_FEEDS_MAX; i++) {
      expect((await createPulseFeed(s.scope, s.w.member.id, { name: `F${i}`, teams: [], plans: [s.loose.id], initiatives: [] })).ok).toBe(true);
    }
    expect(await createPulseFeed(s.scope, s.w.member.id, { name: 'One more', teams: [], plans: [s.loose.id], initiatives: [] })).toEqual({ ok: false, error: 'too_many' });
    expect(await deletePulseFeed(s.scope, s.w.member.id, id)).toBe(true);
    expect(await listPulseFeeds(s.scope, s.w.member.id)).toHaveLength(PULSE_FEEDS_MAX - 1);
  });

  it('las rutas: anónimo, alta, opciones, el feed en Updates, el de otro (404), editar y borrar', async () => {
    const s = await setup('pf-api');
    const json = (body: unknown) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
    const updates = async (q: string) => updatesRoute.GET(new NextRequest(`http://x/api/track/updates?${q}`));

    expect((await feedsRoute.GET(new NextRequest('http://x/api/track/pulse-feeds'))).status).toBe(401);
    expect((await feedsRoute.POST(new Request('http://x/api/track/pulse-feeds', json({ name: 'A', plans: [s.loose.id] })))).status).toBe(401);

    session.user = { ...asMember(s.w.owner, s.w.member), team: s.w.team } as SessionUser;
    expect((await feedsRoute.POST(new Request('http://x/api/track/pulse-feeds', json({ name: '' })))).status).toBe(400);
    expect((await feedsRoute.POST(new Request('http://x/api/track/pulse-feeds', json({ name: 'Nothing' })))).status).toBe(400);
    const created = await feedsRoute.POST(new Request('http://x/api/track/pulse-feeds', json({ name: 'Initiative feed', initiatives: [s.initiative.id] })));
    expect(created.status).toBe(201);
    const { feed } = (await created.json()) as { feed: { id: string } };
    const listed = (await (await feedsRoute.GET(new NextRequest('http://x/api/track/pulse-feeds?options=1'))).json()) as {
      feeds: Array<{ id: string }>;
      options: { initiatives: Array<{ id: string }> };
    };
    expect(listed.feeds.map((f) => f.id)).toEqual([feed.id]);
    expect(listed.options.initiatives.map((i) => i.id)).toContain(s.initiative.id);

    const page = (await (await updates(`feed=${feed.id}`)).json()) as { items: Array<{ body: string }> };
    expect(page.items.map((i) => i.body).sort()).toEqual(['Update of OfInitiative', 'Update of the initiative']);

    const patched = await feedRoute.PATCH(
      new Request('http://x', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Loose only', plans: [s.loose.id] }) }),
      ctx(feed.id),
    );
    expect(patched.status).toBe(200);
    expect(((await (await updates(`feed=${feed.id}`)).json()) as { items: Array<{ body: string }> }).items.map((i) => i.body)).toEqual(['Update of Loose']);

    // Otra persona del workspace: ni lo lee en Updates ni lo toca.
    session.user = { ...asMember(s.w.owner, s.w.friend), team: s.w.team } as SessionUser;
    expect((await updates(`feed=${feed.id}`)).status).toBe(404);
    expect((await feedRoute.DELETE(new Request('http://x', { method: 'DELETE' }), ctx(feed.id))).status).toBe(404);
    expect(((await (await feedsRoute.GET(new NextRequest('http://x/api/track/pulse-feeds'))).json()) as { feeds: unknown[] }).feeds).toEqual([]);
    // El owner, tampoco: es de la persona.
    session.user = { ...asOwner(s.w.owner), team: s.w.team } as SessionUser;
    expect((await updates(`feed=${feed.id}`)).status).toBe(404);

    session.user = { ...asMember(s.w.owner, s.w.member), team: s.w.team } as SessionUser;
    expect((await feedRoute.DELETE(new Request('http://x', { method: 'DELETE' }), ctx(feed.id))).status).toBe(204);
    expect((await updates(`feed=${feed.id}`)).status).toBe(404);
  });
});
