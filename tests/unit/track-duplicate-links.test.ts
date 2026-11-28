import { beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createProject, getIssue, listIssueActivities, listIssueComments, listStatuses, updateIssue } from '@/lib/track-data';
import { runAsTrackViewer, setGuest, setProjectVisibility } from '@/lib/track-access';
import { saveIntegration, upsertExternalRef } from '@/lib/track-integrations';
import { handleSlackEvent, saveSlackConnection } from '@/lib/track-slack';
import { supportOnTrackEvent } from '@/lib/track-support';
import { markIssueDuplicate, unmarkIssueDuplicate } from '@/lib/track-duplicates';
import { makeUser } from './helpers';

/**
 * Marcar un duplicado pasa sus vínculos de afuera (Slack, Zendesk, Intercom,
 * Sentry, Figma) al original, como Linear; el issue de GitHub sincronizado
 * queda. Los que sincronizan solo pasan entre teams con la misma audiencia.
 * Deshacer los devuelve. Del team privado a uno abierto no pasa nada.
 */

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: () => {},
}));
vi.mock('@/lib/events', () => ({ emitEvent: async () => {}, emitEventSoon: async () => {} }));

const route = await import('@/lib/routes/track/issues/[id]/duplicate-of/route');
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body: unknown) =>
  new NextRequest('http://x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never;
const del = () => new NextRequest('http://x', { method: 'DELETE' }) as never;

const uid = () => crypto.randomUUID().slice(0, 6);

beforeAll(() => {
  process.env.SLACK_FAKE = '1';
  process.env.TRACK_SUPPORT_FAKE = '1';
});

/** Owner, miembro e invitado (solo Open); teams Open, Other (abiertos) y Secret (privado). */
async function setup() {
  const owner = await makeUser('dupl-own');
  const member = await makeUser('dupl-mem');
  const guest = await makeUser('dupl-gst');
  const stranger = await makeUser('dupl-str');
  const team = await createTeam(owner.id, 'Acme');
  await addMember(team.id, member.id);
  await addMember(team.id, guest.id);
  const open = await createProject(owner.id, team.id, { name: 'Open', slug: `op-${uid()}` });
  const other = await createProject(owner.id, team.id, { name: 'Other', slug: `ot-${uid()}` });
  const secret = await createProject(owner.id, team.id, { name: 'Secret', slug: `se-${uid()}` });
  await setProjectVisibility(secret.id, 'private', owner.id);
  await setGuest(team.id, guest.email, [open.id], owner.id);
  const app = { source: 'app' as const };
  const original = await createIssue(open.id, owner.id, { title: 'Original' }, app);
  const dup = await createIssue(open.id, member.id, { title: 'Dup' }, app);
  const otherDup = await createIssue(other.id, member.id, { title: 'Other dup' }, app);
  const secretDup = await createIssue(secret.id, owner.id, { title: 'Secret dup' }, app);
  const as = {
    owner: { ...owner, team, role: 'owner' },
    member: { ...member, id: owner.id, actingUser: member, team, role: 'member' },
    guest: { ...guest, id: owner.id, actingUser: guest, team, role: 'member' },
    stranger: { ...stranger, team: null, role: 'owner' },
  };
  return { owner, member, team, open, other, secret, original, dup, otherDup, secretDup, as };
}

/** Vincula al issue un ticket de Zendesk, un hilo de Slack, un link de Figma y un issue de GitHub sincronizado. */
async function link(issueId: string, workspaceId: string) {
  const n = uid();
  await upsertExternalRef({ issueId, workspaceId, provider: 'zendesk', externalId: `z-${n}`, url: `https://acme.zendesk.com/agent/tickets/${n}`, title: 'Ticket' });
  await upsertExternalRef({ issueId, workspaceId, provider: 'slack_thread', externalId: `C1:${n}.1`, title: 'Thread' });
  await upsertExternalRef({ issueId, workspaceId, provider: 'figma', externalId: `f-${n}`, url: `https://www.figma.com/design/${n}/x`, title: 'Design' });
  await upsertExternalRef({ issueId, workspaceId, provider: 'github_issue', externalId: `acme/web#${n}`, title: 'acme/web' });
}

async function refsOf(issueId: string): Promise<string[]> {
  return ((await getDb().prepare('SELECT provider FROM track_external_refs WHERE issue_id = ? ORDER BY provider').all(issueId)) as Array<{ provider: string }>).map(
    (r) => r.provider,
  );
}

const ALL = ['figma', 'github_issue', 'slack_thread', 'zendesk'];
const MOVED = ['figma', 'slack_thread', 'zendesk'];

describe('Track: marcar duplicado pasa los vínculos de afuera', () => {
  it('miembro: Zendesk, Slack y Figma pasan al original, GitHub queda; el resumen lo cuenta y deshacer los devuelve', async () => {
    const s = await setup();
    await link(s.dup.id, s.team.id);
    session.user = s.as.member;
    const res = await route.POST(post({ originalId: s.original.identifier }), params(s.dup.id));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { moved: { links: number } }).moved.links).toBe(3);
    expect(await refsOf(s.original.id)).toEqual(MOVED);
    expect(await refsOf(s.dup.id)).toEqual(['github_issue']);
    const summary = (await listIssueActivities(s.original.id)).find((a) => JSON.parse(a.meta).merged);
    expect(JSON.parse(summary!.meta)).toMatchObject({ links: 3 });

    // Marcar de nuevo con el mismo original no mueve dos veces y dice lo mismo.
    const again = (await (await route.POST(post({ originalId: s.original.id }), params(s.dup.id))).json()) as { moved: { links: number } };
    expect(again.moved.links).toBe(3);

    // Deshacer: vuelven al duplicado.
    expect((await route.DELETE(del(), params(s.dup.id))).status).toBe(200);
    expect(await refsOf(s.dup.id)).toEqual(ALL);
    expect(await refsOf(s.original.id)).toEqual([]);
    session.user = null;
  });

  it('deshacer no se lleva lo que el original ya tenía ni lo que se volvió a vincular a otro issue', async () => {
    const s = await setup();
    await link(s.dup.id, s.team.id);
    await upsertExternalRef({ issueId: s.original.id, workspaceId: s.team.id, provider: 'sentry', externalId: `se-${uid()}`, title: 'Own' });
    const res = await runAsTrackViewer(s.owner.id, () => markIssueDuplicate(s.dup.id, s.original.id, s.owner.id), 'app');
    expect(res.ok && res.moved.links).toBe(3);
    // Alguien vincula el ticket a un tercer issue: ya no es del original.
    const third = await createIssue(s.open.id, s.owner.id, { title: 'Third' }, { source: 'app' });
    await getDb().prepare("UPDATE track_external_refs SET issue_id = ? WHERE issue_id = ? AND provider = 'zendesk'").run(third.id, s.original.id);
    expect(await runAsTrackViewer(s.owner.id, () => unmarkIssueDuplicate(s.dup.id, s.owner.id), 'app')).toBe(true);
    expect(await refsOf(s.original.id)).toEqual(['sentry']);
    expect(await refsOf(s.dup.id)).toEqual(['figma', 'github_issue', 'slack_thread']);
    expect(await refsOf(third.id)).toEqual(['zendesk']);
  });

  it('cadena: si el original también es un duplicado, los vínculos van al final de la cadena y deshacer los trae de ahí', async () => {
    const s = await setup();
    const root = await createIssue(s.open.id, s.owner.id, { title: 'Root' }, { source: 'app' });
    const viewAs = <T,>(fn: () => Promise<T>) => runAsTrackViewer(s.owner.id, fn, 'app');
    expect((await viewAs(() => markIssueDuplicate(s.original.id, root.id, s.owner.id))).ok).toBe(true);
    await link(s.dup.id, s.team.id);
    const res = await viewAs(() => markIssueDuplicate(s.dup.id, s.original.id, s.owner.id));
    // El resumen del original no los cuenta (siguieron hasta la raíz, que es la que se cierra).
    expect(res.ok && res.moved.links).toBe(0);
    expect(await refsOf(root.id)).toEqual(MOVED);
    expect(await refsOf(s.original.id)).toEqual([]);
    expect(await viewAs(() => unmarkIssueDuplicate(s.dup.id, s.owner.id))).toBe(true);
    expect(await refsOf(s.dup.id)).toEqual(ALL);
    expect(await refsOf(root.id)).toEqual([]);
  });

  it('cadena: los vínculos avanzan solo hasta donde pasan la regla de audiencia (ni a un archivado)', async () => {
    const s = await setup();
    const viewAs = <T,>(fn: () => Promise<T>) => runAsTrackViewer(s.owner.id, fn, 'app');
    // Duplicado y original en Other; el final de la cadena en Open (el invitado ve Open y no Other).
    const original = await createIssue(s.other.id, s.owner.id, { title: 'Other original' }, { source: 'app' });
    const root = await createIssue(s.open.id, s.owner.id, { title: 'Open root' }, { source: 'app' });
    expect((await viewAs(() => markIssueDuplicate(original.id, root.id, s.owner.id))).ok).toBe(true);
    await link(s.otherDup.id, s.team.id);
    const res = await viewAs(() => markIssueDuplicate(s.otherDup.id, original.id, s.owner.id));
    // Todo se queda en el original de Other: pasar a Open dejaría el texto de Other a la vista del invitado.
    expect(res.ok && res.moved.links).toBe(3);
    expect(await refsOf(original.id)).toEqual(MOVED);
    expect(await refsOf(root.id)).toEqual([]);
    expect(await viewAs(() => unmarkIssueDuplicate(s.otherDup.id, s.owner.id))).toBe(true);
    expect(await refsOf(s.otherDup.id)).toEqual(ALL);

    // Un final de cadena archivado no recibe nada: se quedan en el original.
    const root2 = await createIssue(s.open.id, s.owner.id, { title: 'Archived root' }, { source: 'app' });
    expect((await viewAs(() => markIssueDuplicate(s.original.id, root2.id, s.owner.id))).ok).toBe(true);
    await getDb().prepare("UPDATE track_issues SET archived_at = datetime('now') WHERE id = ?").run(root2.id);
    await link(s.dup.id, s.team.id);
    const res2 = await viewAs(() => markIssueDuplicate(s.dup.id, s.original.id, s.owner.id));
    expect(res2.ok && res2.moved.links).toBe(3);
    expect(await refsOf(s.original.id)).toEqual(MOVED);
    expect(await refsOf(root2.id)).toEqual([]);
  });

  it('acceso: anónimo, otro workspace, team privado sin acceso, invitado, miembro y owner', async () => {
    const s = await setup();
    await link(s.dup.id, s.team.id);
    // Anónimo y otro workspace: no marcan y no se mueve nada.
    session.user = null;
    expect((await route.POST(post({ originalId: s.original.id }), params(s.dup.id))).status).toBe(401);
    session.user = s.as.stranger;
    expect((await route.POST(post({ originalId: s.original.id }), params(s.dup.id))).status).toBe(404);
    expect(await refsOf(s.dup.id)).toEqual(ALL);
    // Miembro sin acceso al privado: no puede usar el issue privado de ninguno de los dos lados.
    await link(s.secretDup.id, s.team.id);
    session.user = s.as.member;
    expect((await route.POST(post({ originalId: s.original.id }), params(s.secretDup.id))).status).toBe(404);
    expect((await route.POST(post({ originalId: s.secretDup.id }), params(s.dup.id))).status).toBe(400);
    expect(await refsOf(s.secretDup.id)).toEqual(ALL);
    expect(await refsOf(s.dup.id)).toEqual(ALL);
    // Invitado dentro de su team: pasan; deshace.
    session.user = s.as.guest;
    expect((await route.POST(post({ originalId: s.original.id }), params(s.dup.id))).status).toBe(200);
    expect(await refsOf(s.original.id)).toEqual(MOVED);
    expect((await route.DELETE(del(), params(s.dup.id))).status).toBe(200);
    expect(await refsOf(s.original.id)).toEqual([]);
    // Miembro, de Other a Open: el invitado ve Open y no Other, así que nada de Other pasa a Open.
    await link(s.otherDup.id, s.team.id);
    session.user = s.as.member;
    const fromOther = await route.POST(post({ originalId: s.original.id }), params(s.otherDup.id));
    expect(fromOther.status).toBe(200);
    expect(((await fromOther.json()) as { moved: { links: number } }).moved.links).toBe(0);
    expect(await refsOf(s.otherDup.id)).toEqual(ALL);
    expect((await route.DELETE(del(), params(s.otherDup.id))).status).toBe(200);
    // Owner: del team privado a uno abierto no pasan (quien ve el original no ve el privado).
    session.user = s.as.owner;
    const priv = await route.POST(post({ originalId: s.original.id }), params(s.secretDup.id));
    expect(priv.status).toBe(200);
    expect(((await priv.json()) as { moved: { links: number } }).moved.links).toBe(0);
    expect(await refsOf(s.secretDup.id)).toEqual(ALL);
    expect(await refsOf(s.original.id)).toEqual([]);
    const summary = (await listIssueActivities(s.original.id)).find((a) => JSON.parse(a.meta).merged);
    expect(JSON.parse(summary!.meta)).toMatchObject({ links: 0 });
    expect((await route.DELETE(del(), params(s.secretDup.id))).status).toBe(200);
    // Del abierto al privado: el link de Figma pasa; el hilo de Slack y el ticket no (sincronizan, y el
    // privado mandaría sus comentarios a un hilo que ve gente de afuera).
    const toPriv = await route.POST(post({ originalId: s.secretDup.id }), params(s.dup.id));
    expect(((await toPriv.json()) as { moved: { links: number } }).moved.links).toBe(1);
    expect(await refsOf(s.secretDup.id)).toEqual(['figma', 'figma', 'github_issue', 'slack_thread', 'zendesk']);
    expect(await refsOf(s.dup.id)).toEqual(['github_issue', 'slack_thread', 'zendesk']);
    session.user = null;
  });

  it('integraciones: una respuesta en el hilo de Slack llega al original y completar el original avisa al ticket; deshacer lo vuelve al duplicado', async () => {
    const s = await setup();
    const slackTeam = `T${uid()}`;
    await saveSlackConnection(s.team.id, { teamId: slackTeam, teamName: 'Acme', botToken: 'xoxb-1', botUserId: 'UB', installedBy: s.owner.id });
    process.env.SLACK_FAKE_EMAIL = s.owner.email;
    await saveIntegration(s.team.id, 'zendesk', { config: { subdomain: 'acme', email: 'a@acme.co' }, token: 'zd', createdBy: s.owner.id });
    const ts = `${Date.now()}.1`;
    await upsertExternalRef({ issueId: s.dup.id, workspaceId: s.team.id, provider: 'slack_thread', externalId: `C9:${ts}`, title: 'Thread' });
    await upsertExternalRef({ issueId: s.dup.id, workspaceId: s.team.id, provider: 'zendesk', externalId: `z-${uid()}`, title: 'Ticket' });
    const reply = (n: number, text: string) =>
      handleSlackEvent({ type: 'event_callback', team_id: slackTeam, event: { type: 'message', channel: 'C9', thread_ts: ts, ts: `${ts}${n}`, user: 'U1', text } });

    expect((await runAsTrackViewer(s.owner.id, () => markIssueDuplicate(s.dup.id, s.original.id, s.owner.id), 'app')).ok).toBe(true);
    await reply(1, 'After the merge');
    expect((await listIssueComments(s.original.id)).map((c) => c.body)).toContain('After the merge');
    expect((await listIssueComments(s.dup.id)).map((c) => c.body)).not.toContain('After the merge');
    // Completar el original deja una nota en el ticket que pasó.
    const before = (await getIssue(s.original.id))!;
    const done = (await listStatuses(s.open.id)).find((x) => x.category === 'done')!;
    const after = (await updateIssue(s.original.id, { statusId: done.id }, s.owner.id))!;
    expect(await supportOnTrackEvent(s.team.id, { type: 'issue.updated', before, after, changes: ['statusId'] }, { via: 'app' }, after)).toBe(1);

    expect(await runAsTrackViewer(s.owner.id, () => unmarkIssueDuplicate(s.dup.id, s.owner.id), 'app')).toBe(true);
    await reply(2, 'Back on the duplicate');
    expect((await listIssueComments(s.dup.id)).map((c) => c.body)).toContain('Back on the duplicate');
    expect((await listIssueComments(s.original.id)).map((c) => c.body)).not.toContain('Back on the duplicate');
  });
});
