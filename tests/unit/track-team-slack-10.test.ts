/**
 * Track: avisos de Slack por team. El dueño de un team (también el que lo creó
 * recién) ve y elige solo canales públicos donde está el bot; los privados son
 * de los admins del workspace, y solo los privados donde está su propia cuenta
 * de Slack vinculada y confirmada (los nombres de los demás no son suyos). El
 * canal se valida contra Slack y su nombre sale de ahí, no del pedido. Miradas:
 * anónimo, miembro común, dueño del team y admin. Datos inventados.
 */
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { realUserId, type SessionUser } from '@/lib/session';
import { getDb, type UserRow } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createProject } from '@/lib/track-data';
import { runAsTrackViewer } from '@/lib/track-access';
import { setTeamRole } from '@/lib/track-team-roles';
import { fakeSlackMembers, forgetSlackMemberCache, listChannelSubs, saveSlackConnection } from '@/lib/track-slack';
import { makeUser } from './helpers';

process.env.SLACK_FAKE = '1';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const route = await import('@/app/api/track/integrations/slack/channels/route');

const req = (url: string, method = 'GET', body?: unknown) =>
  new NextRequest(`http://x${url}`, { method, headers: body === undefined ? undefined : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

async function setup(label: string) {
  const owner = await makeUser(`${label}-owner`);
  const lead = await makeUser(`${label}-lead`);
  const dev = await makeUser(`${label}-dev`);
  const team = await createTeam(owner.id, 'Acme');
  for (const u of [lead, dev]) await addMember(team.id, u.id, 'member');
  const a = await createProject(owner.id, team.id, { name: 'Alpha', slug: `s${crypto.randomUUID().slice(0, 5)}` });
  await setTeamRole(a.id, lead.id, 'owner', owner.id);
  const slackTeam = `T${crypto.randomUUID().slice(0, 6)}`;
  await saveSlackConnection(team.id, { teamId: slackTeam, teamName: 'Acme', botToken: 'xoxb-test', botUserId: 'UB', installedBy: owner.id });
  const as = (u: UserRow): SessionUser =>
    (u.id === owner.id ? { ...owner, team, role: 'owner', apps: '*' } : { ...owner, actingUser: u, team, role: 'member', apps: '*' }) as unknown as SessionUser;
  /** La cuenta de Slack del admin, vinculada y confirmada desde Track, y en el canal privado (o no). */
  const adminInPrivate = async (inside: boolean) => {
    await getDb()
      .prepare(
        `INSERT INTO track_slack_links (user_id, workspace_id, slack_team_id, slack_user_id, slack_handle, confirmed_at) VALUES (?, ?, ?, ?, 'admin', ?)
         ON CONFLICT (user_id, workspace_id) DO UPDATE SET slack_team_id = excluded.slack_team_id, slack_user_id = excluded.slack_user_id, confirmed_at = excluded.confirmed_at`,
      )
      .run(owner.id, team.id, slackTeam, `UADM${slackTeam}`, new Date().toISOString());
    fakeSlackMembers.set('C_PRIVATE', inside ? [`UADM${slackTeam}`] : []);
    forgetSlackMemberCache();
  };
  return { team, a, adminInPrivate, users: { admin: as(owner), lead: as(lead), dev: as(dev) } };
}

async function call(user: SessionUser | null, run: () => Promise<Response | undefined>): Promise<{ status: number; text: string }> {
  session.user = user;
  const res = user ? await runAsTrackViewer(realUserId(user), run, 'app') : await run();
  if (!res) throw new Error('la ruta no respondió');
  return { status: res.status, text: await res.text() };
}

describe('Slack por team: canales privados solo para admins', () => {
  it('la lista: el dueño ve los públicos; el admin, también los privados; el miembro común, nada', async () => {
    const s = await setup('tsl-list');
    const list = () => route.GET(req(`/api/track/integrations/slack/channels?projectId=${s.a.id}`));
    expect((await call(null, list)).status).toBe(401);
    expect((await call(s.users.dev, list)).status).toBe(403);
    const lead = await call(s.users.lead, list);
    expect(lead.status).toBe(200);
    expect(lead.text).toContain('C_ENG');
    expect(lead.text).not.toContain('C_PRIVATE');
    expect(lead.text).not.toContain('leadership');
    // El admin sin su cuenta de Slack vinculada, o vinculada pero fuera del canal, no ve el privado.
    expect((await call(s.users.admin, list)).text).not.toContain('C_PRIVATE');
    await s.adminInPrivate(false);
    expect((await call(s.users.admin, list)).text).not.toContain('leadership');
    await s.adminInPrivate(true);
    const admin = await call(s.users.admin, list);
    expect(admin.text).toContain('C_PRIVATE');
  });

  it('suscribir: el dueño no puede a un canal privado ni a uno que no existe; el nombre sale de Slack', async () => {
    const s = await setup('tsl-sub');
    const sub = (channelId: string, channelName = 'spoofed') => () =>
      route.POST(req('/api/track/integrations/slack/channels', 'POST', { projectId: s.a.id, channelId, channelName, events: ['issue_created'] }));
    expect((await call(s.users.lead, sub('C_PRIVATE'))).status).toBe(400);
    expect((await call(s.users.lead, sub('U12345'))).status).toBe(400);
    expect((await call(s.users.lead, sub('C_ENG'))).status).toBe(200);
    const subs = await listChannelSubs(s.team.id);
    expect(subs.find((x) => x.channelId === 'C_ENG')?.channelName).toBe('eng');
    // El admin puede el privado solo si su cuenta de Slack confirmada está en el canal; después el dueño puede
    // cambiarle los avisos a ese mismo canal del team.
    expect((await call(s.users.admin, sub('C_PRIVATE'))).status).toBe(400);
    await s.adminInPrivate(false);
    expect((await call(s.users.admin, sub('C_PRIVATE'))).status).toBe(400);
    await s.adminInPrivate(true);
    expect((await call(s.users.admin, sub('C_PRIVATE'))).status).toBe(200);
    const edit = () => route.POST(req('/api/track/integrations/slack/channels', 'POST', { projectId: s.a.id, channelId: 'C_PRIVATE', events: ['issue_done'] }));
    expect((await call(s.users.lead, edit)).status).toBe(200);
    expect((await call(s.users.dev, sub('C_ENG'))).status).toBe(403);
  });
});
