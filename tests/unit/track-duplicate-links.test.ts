import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createProject, listIssueActivities } from '@/lib/track-data';
import { runAsTrackViewer, setGuest, setProjectVisibility } from '@/lib/track-access';
import { upsertExternalRef } from '@/lib/track-integrations';
import { markIssueDuplicate, unmarkIssueDuplicate } from '@/lib/track-duplicates';
import { makeUser } from './helpers';

/**
 * Marcar un duplicado pasa sus vínculos de afuera (Slack, Zendesk, Intercom,
 * Sentry, Figma) al original, como Linear; el issue de GitHub sincronizado
 * queda. Deshacer los devuelve. Del team privado a uno abierto no pasa nada.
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

async function setup() {
  const owner = await makeUser('dupl-own');
  const member = await makeUser('dupl-mem');
  const guest = await makeUser('dupl-gst');
  const stranger = await makeUser('dupl-str');
  const team = await createTeam(owner.id, 'Acme');
  await addMember(team.id, member.id);
  await addMember(team.id, guest.id);
  const open = await createProject(owner.id, team.id, { name: 'Open', slug: `op-${uid()}` });
  const secret = await createProject(owner.id, team.id, { name: 'Secret', slug: `se-${uid()}` });
  await setProjectVisibility(secret.id, 'private', owner.id);
  await setGuest(team.id, guest.email, [open.id], owner.id);
  const app = { source: 'app' as const };
  const original = await createIssue(open.id, owner.id, { title: 'Original' }, app);
  const dup = await createIssue(open.id, member.id, { title: 'Dup' }, app);
  const secretDup = await createIssue(secret.id, owner.id, { title: 'Secret dup' }, app);
  const as = {
    owner: { ...owner, team, role: 'owner' },
    member: { ...member, id: owner.id, actingUser: member, team, role: 'member' },
    guest: { ...guest, id: owner.id, actingUser: guest, team, role: 'member' },
    stranger: { ...stranger, team: null, role: 'owner' },
  };
  return { owner, team, open, secret, original, dup, secretDup, as };
}

/** Vincula al issue un ticket de Zendesk, un hilo de Slack y un issue de GitHub sincronizado. */
async function link(issueId: string, workspaceId: string) {
  const n = uid();
  await upsertExternalRef({ issueId, workspaceId, provider: 'zendesk', externalId: `z-${n}`, url: `https://acme.zendesk.com/agent/tickets/${n}`, title: 'Ticket' });
  await upsertExternalRef({ issueId, workspaceId, provider: 'slack_thread', externalId: `s-${n}`, title: 'Thread' });
  await upsertExternalRef({ issueId, workspaceId, provider: 'github_issue', externalId: `acme/web#${n}`, title: 'acme/web' });
}

async function refsOf(issueId: string): Promise<string[]> {
  return ((await getDb().prepare('SELECT provider FROM track_external_refs WHERE issue_id = ? ORDER BY provider').all(issueId)) as Array<{ provider: string }>).map(
    (r) => r.provider,
  );
}

describe('Track: marcar duplicado pasa los vínculos de afuera', () => {
  it('miembro: Zendesk y Slack pasan al original, GitHub queda; el resumen lo cuenta y deshacer los devuelve', async () => {
    const s = await setup();
    await link(s.dup.id, s.team.id);
    session.user = s.as.member;
    const res = await route.POST(post({ originalId: s.original.identifier }), params(s.dup.id));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { moved: { links: number } }).moved.links).toBe(2);
    expect(await refsOf(s.original.id)).toEqual(['slack_thread', 'zendesk']);
    expect(await refsOf(s.dup.id)).toEqual(['github_issue']);
    const summary = (await listIssueActivities(s.original.id)).find((a) => JSON.parse(a.meta).merged);
    expect(JSON.parse(summary!.meta)).toMatchObject({ links: 2 });

    // Marcar de nuevo con el mismo original no mueve dos veces y dice lo mismo.
    const again = (await (await route.POST(post({ originalId: s.original.id }), params(s.dup.id))).json()) as { moved: { links: number } };
    expect(again.moved.links).toBe(2);

    // Deshacer: vuelven al duplicado.
    expect((await route.DELETE(del(), params(s.dup.id))).status).toBe(200);
    expect(await refsOf(s.dup.id)).toEqual(['github_issue', 'slack_thread', 'zendesk']);
    expect(await refsOf(s.original.id)).toEqual([]);
    session.user = null;
  });

  it('deshacer no se lleva lo que el original ya tenía ni lo que se volvió a vincular a otro issue', async () => {
    const s = await setup();
    await link(s.dup.id, s.team.id);
    await upsertExternalRef({ issueId: s.original.id, workspaceId: s.team.id, provider: 'sentry', externalId: `se-${uid()}`, title: 'Own' });
    const res = await runAsTrackViewer(s.owner.id, () => markIssueDuplicate(s.dup.id, s.original.id, s.owner.id), 'app');
    expect(res.ok && res.moved.links).toBe(2);
    // Alguien vincula el ticket a un tercer issue: ya no es del original.
    const third = await createIssue(s.open.id, s.owner.id, { title: 'Third' }, { source: 'app' });
    await getDb().prepare("UPDATE track_external_refs SET issue_id = ? WHERE issue_id = ? AND provider = 'zendesk'").run(third.id, s.original.id);
    expect(await runAsTrackViewer(s.owner.id, () => unmarkIssueDuplicate(s.dup.id, s.owner.id), 'app')).toBe(true);
    expect(await refsOf(s.original.id)).toEqual(['sentry']);
    expect(await refsOf(s.dup.id)).toEqual(['github_issue', 'slack_thread']);
    expect(await refsOf(third.id)).toEqual(['zendesk']);
  });

  it('acceso: anónimo, otro workspace, team privado sin acceso, invitado, miembro y owner', async () => {
    const s = await setup();
    await link(s.dup.id, s.team.id);
    // Anónimo y otro workspace: no marcan y no se mueve nada.
    session.user = null;
    expect((await route.POST(post({ originalId: s.original.id }), params(s.dup.id))).status).toBe(401);
    session.user = s.as.stranger;
    expect((await route.POST(post({ originalId: s.original.id }), params(s.dup.id))).status).toBe(404);
    expect(await refsOf(s.dup.id)).toHaveLength(3);
    // Miembro sin acceso al privado: no puede usar el issue privado de ninguno de los dos lados.
    await link(s.secretDup.id, s.team.id);
    session.user = s.as.member;
    expect((await route.POST(post({ originalId: s.original.id }), params(s.secretDup.id))).status).toBe(404);
    expect((await route.POST(post({ originalId: s.secretDup.id }), params(s.dup.id))).status).toBe(400);
    expect(await refsOf(s.secretDup.id)).toHaveLength(3);
    expect(await refsOf(s.dup.id)).toHaveLength(3);
    // Invitado dentro de su team: pasan; deshace.
    session.user = s.as.guest;
    expect((await route.POST(post({ originalId: s.original.id }), params(s.dup.id))).status).toBe(200);
    expect(await refsOf(s.original.id)).toEqual(['slack_thread', 'zendesk']);
    expect((await route.DELETE(del(), params(s.dup.id))).status).toBe(200);
    expect(await refsOf(s.original.id)).toEqual([]);
    // Owner: del team privado a uno abierto no pasan (quien ve el original no ve el privado).
    session.user = s.as.owner;
    const priv = await route.POST(post({ originalId: s.original.id }), params(s.secretDup.id));
    expect(priv.status).toBe(200);
    expect(((await priv.json()) as { moved: { links: number } }).moved.links).toBe(0);
    expect(await refsOf(s.secretDup.id)).toHaveLength(3);
    expect(await refsOf(s.original.id)).toEqual([]);
    const summary = (await listIssueActivities(s.original.id)).find((a) => JSON.parse(a.meta).merged);
    expect(JSON.parse(summary!.meta)).toMatchObject({ links: 0 });
    // Del abierto al privado sí (todo el que ve el privado ve el abierto).
    expect((await route.POST(post({ originalId: s.secretDup.id }), params(s.dup.id))).status).toBe(200);
    expect(await refsOf(s.secretDup.id)).toEqual(['github_issue', 'slack_thread', 'slack_thread', 'zendesk', 'zendesk']);
    session.user = null;
  });
});
