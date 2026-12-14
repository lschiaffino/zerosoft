/**
 * Track: el canal de Slack de un project (lib/track-plan-slack.ts y
 * /api/track/plans/[id]/slack), como Linear. Crear el canal con el nombre del
 * project (con -2 si ya existe), vincular uno existente que la persona puede
 * elegir, publicar cada update y dejar de hacerlo al desvincular o borrar.
 * Datos inventados; el Slack es el falso (SLACK_FAKE): nada sale a Slack.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createProject } from '@/lib/track-data';
import { createPlan, deletePlan } from '@/lib/track-plans';
import { createPlanUpdate } from '@/lib/track-plan-updates';
import { fakeSlackCalls, fakeSlackFailures, saveSlackConnection } from '@/lib/track-slack';
import { getPlanChannel, runPlanUpdatePost, slackChannelSlug } from '@/lib/track-plan-slack';
import migration from '@/lib/schema/migration-files/20261214_0918_track_plan_slack_channels';
import { makeUser } from './helpers';

process.env.SLACK_FAKE = '1';

const pending = vi.hoisted(() => ({ jobs: [] as Array<Promise<unknown>> }));
const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (task: () => Promise<void>) => {
    pending.jobs.push(task().catch(() => {}));
  },
}));
vi.mock('@/lib/events', () => ({ emitEvent: async () => {} }));

type Handler = (req: NextRequest, props: { params: Promise<{ id: string }> }) => Promise<Response>;
const route = (await import('@/lib/routes/track/plans/[id]/slack/route')) as unknown as { GET: Handler; POST: Handler; DELETE: Handler };

async function flush() {
  while (pending.jobs.length) await Promise.all(pending.jobs.splice(0));
}

const rand = () => crypto.randomUUID().slice(0, 6);
const props = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, body?: unknown) =>
  new NextRequest('http://x/api/track/plans/p/slack', {
    method,
    ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });

async function workspace(label: string, planName: string, connect = true) {
  const owner = await makeUser(`${label}-owner`);
  const member = await makeUser(`${label}-member`);
  const team = await createTeam(owner.id, 'Acme');
  await addMember(team.id, member.id, 'member');
  const project = await createProject(owner.id, team.id, { name: 'Alpha', slug: `s${rand()}` });
  if (connect) await saveSlackConnection(team.id, { teamId: `T${rand().toUpperCase()}`, teamName: 'Acme Slack', botToken: 'xoxb-test', botUserId: 'UB', installedBy: owner.id });
  const scope = { teamId: team.id, ownerId: owner.id };
  const res = await createPlan(scope, owner.id, { name: planName, status: 'in_progress', teamIds: [project.id] });
  if (!res.ok) throw new Error('plan');
  const asMember = { ...owner, actingUser: member, team, role: 'member', apps: '*' } as unknown as SessionUser;
  return { owner, member, team, plan: res.plan, asMember };
}

const posts = (workspaceId: string, channel: string) =>
  fakeSlackCalls.filter((c) => c.workspaceId === workspaceId && c.method === 'chat.postMessage' && c.body.channel === channel).map((c) => String(c.body.text));

afterEach(() => {
  session.user = null;
  fakeSlackFailures.clear();
});

describe('Nombre del canal', () => {
  it('minúsculas, sin tildes ni espacios, hasta 80', () => {
    expect(slackChannelSlug('Lanzamiento Móvil 2.0')).toBe('lanzamiento-movil-2-0');
    expect(slackChannelSlug('  ¿Qué?  ')).toBe('que');
    expect(slackChannelSlug('🚀')).toBe('project');
    expect(slackChannelSlug('a'.repeat(100))).toHaveLength(80);
  });
});

describe('Canal de Slack de un project', () => {
  it('crea el canal con el nombre del project, avisa y publica cada update ahí', async () => {
    const w = await workspace('pslack-create', `Checkout ${rand()}`);
    session.user = w.asMember;
    const get = await (await route.GET(req('GET'), props(w.plan.id))).json();
    expect(get).toMatchObject({ connected: true, channel: null, suggested: slackChannelSlug(w.plan.name) });
    // A quien no es admin, solo los públicos.
    expect(get.channels.map((c: { id: string }) => c.id).sort()).toEqual(['C_ENG', 'C_GENERAL']);

    const res = await route.POST(req('POST', { create: true, locale: 'es' }), props(w.plan.id));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.channel).toMatchObject({ channelName: slackChannelSlug(w.plan.name), createdHere: true });
    const channelId = body.channel.channelId as string;
    expect(await getPlanChannel(w.plan.id, w.team.id)).toMatchObject({ channelId, createdHere: true });
    const create = fakeSlackCalls.filter((c) => c.workspaceId === w.team.id && c.method === 'conversations.create');
    expect(create.at(-1)?.body).toMatchObject({ name: slackChannelSlug(w.plan.name), is_private: false });
    // El aviso de bienvenida, en el idioma de quien lo vinculó.
    expect(posts(w.team.id, channelId)).toEqual([expect.stringContaining('Este canal está vinculado')]);

    await createPlanUpdate(w.plan, w.member.id, { health: 'at_risk', body: 'Falta <QA> & pagos' });
    await flush();
    const sent = posts(w.team.id, channelId);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toContain('*En riesgo*');
    expect(sent[1]).toContain(`/app/track/projects/${w.plan.id}?tab=updates`);
    // El texto escapado como pide Slack.
    expect(sent[1]).toContain('Falta &lt;QA&gt; &amp; pagos');

    // Una segunda vez con el mismo nombre en el mismo Slack: -2.
    const again = await workspace('pslack-create2', w.plan.name, false);
    const conn = (await getDb().prepare('SELECT slack_team_id FROM track_slack WHERE workspace_id = ?').get(w.team.id)) as { slack_team_id: string };
    await saveSlackConnection(again.team.id, { teamId: conn.slack_team_id, teamName: 'Acme Slack', botToken: 'xoxb-test', botUserId: 'UB', installedBy: again.owner.id });
    session.user = again.asMember;
    const second = await (await route.POST(req('POST', { create: true }), props(again.plan.id))).json();
    expect(second.channel.channelName).toBe(`${slackChannelSlug(w.plan.name)}-2`);
  });

  it('vincula un canal existente que la persona puede elegir; uno privado o ajeno no', async () => {
    const w = await workspace('pslack-link', 'Billing');
    session.user = w.asMember;
    expect((await route.POST(req('POST', { channelId: 'C_PRIVATE' }), props(w.plan.id))).status).toBe(400);
    expect((await route.POST(req('POST', { channelId: 'C_NOPE' }), props(w.plan.id))).status).toBe(400);
    const res = await route.POST(req('POST', { channelId: 'C_ENG' }), props(w.plan.id));
    expect(res.status).toBe(201);
    expect((await res.json()).channel).toEqual({ channelId: 'C_ENG', channelName: 'eng', createdHere: false });
    const audit = (await getDb()
      .prepare("SELECT entity_label FROM track_audit_log WHERE workspace_id = ? AND action = 'integration.updated' ORDER BY rowid DESC LIMIT 1")
      .get(w.team.id)) as { entity_label: string };
    expect(audit.entity_label).toBe('Slack #eng · Billing');

    // Desvincular: el siguiente update no sale.
    expect((await route.DELETE(req('DELETE'), props(w.plan.id))).status).toBe(200);
    expect(await getPlanChannel(w.plan.id, w.team.id)).toBeNull();
    const before = posts(w.team.id, 'C_ENG').length;
    await createPlanUpdate(w.plan, w.member.id, { health: 'on_track', body: 'Todo bien' });
    await flush();
    expect(posts(w.team.id, 'C_ENG')).toHaveLength(before);
    expect((await route.DELETE(req('DELETE'), props(w.plan.id))).status).toBe(404);
  });

  it('sin channels:manage avisa que hay que reconectar; sin Slack conectado no crea', async () => {
    const w = await workspace('pslack-scope', 'Scopes');
    session.user = w.asMember;
    fakeSlackFailures.set('conversations.create', 'missing_scope');
    const res = await route.POST(req('POST', { create: true }), props(w.plan.id));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'slack_missing_scope' });
    expect(await getPlanChannel(w.plan.id, w.team.id)).toBeNull();

    const off = await workspace('pslack-off', 'Off', false);
    session.user = off.asMember;
    expect(await (await route.GET(req('GET'), props(off.plan.id))).json()).toMatchObject({ connected: false, channel: null });
    expect((await route.POST(req('POST', { create: true }), props(off.plan.id))).status).toBe(409);
  });

  it('un project de otro workspace responde 404; sin sesión, 401', async () => {
    const w = await workspace('pslack-acl', 'Mine');
    const other = await workspace('pslack-acl2', 'Theirs');
    session.user = other.asMember;
    expect((await route.GET(req('GET'), props(w.plan.id))).status).toBe(404);
    expect((await route.POST(req('POST', { channelId: 'C_ENG' }), props(w.plan.id))).status).toBe(404);
    session.user = null;
    expect((await route.GET(req('GET'), props(w.plan.id))).status).toBe(401);
  });

  it('borrar el project borra el vínculo; un envío encolado de antes ya no sale', async () => {
    const w = await workspace('pslack-del', 'Gone');
    session.user = w.asMember;
    await route.POST(req('POST', { channelId: 'C_GENERAL' }), props(w.plan.id));
    await deletePlan(w.plan.id);
    expect(await getPlanChannel(w.plan.id, w.team.id)).toBeNull();
    await expect(runPlanUpdatePost(w.team.id, { planId: w.plan.id, updateId: 'x', channel: 'C_GENERAL' })).rejects.toThrow('plan_channel_off');
  });
});

describe('Migración', () => {
  it('crea la tabla y se puede correr dos veces', async () => {
    const { createClient } = await import('@libsql/client');
    const os = await import('os');
    const path = await import('path');
    const client = createClient({ url: `file:${path.join(os.tmpdir(), `mig-${crypto.randomUUID()}.db`)}` });
    await migration.up(client);
    await migration.up(client);
    const cols = (await client.execute('PRAGMA table_info(track_plan_slack_channels)')).rows.map((r) => String(r.name));
    expect(cols).toEqual(expect.arrayContaining(['plan_id', 'workspace_id', 'channel_id', 'channel_name', 'created_here', 'locale']));
    client.close();
  });
});
