import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createIssue, createProject } from '@/lib/track-data';
import { setIssueSubscription } from '@/lib/track-subscriptions';
import { addMember, createTeam } from '@/lib/teams';
import { getDb } from '@/lib/db';
import { describeItem } from '@/lib/track-notify';
import { dmCategory } from '@/lib/track-slack-dm';
import { inboxReason, inboxTab } from '@/lib/notification-inbox-filter';
import { notificationTitle, type NotificationTextLabels } from '@/lib/notification-text';
import en from '@/messages/en/track.json';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (task: () => Promise<void>) => {
    void task().catch(() => {});
  },
}));
vi.mock('@/lib/events', () => ({ emitEvent: async () => {} }));

const route = await import('@/lib/routes/track/issues/[id]/reactions/route');

async function setup() {
  const owner = await makeUser('rn-own');
  const ana = await makeUser('Ana');
  const bea = await makeUser('Bea');
  const t = await createTeam(owner.id, 'Team');
  await addMember(t.id, ana.id);
  await addMember(t.id, bea.id);
  const project = await createProject(owner.id, t.id, { name: `R ${crypto.randomUUID().slice(0, 6)}` });
  const issue = await createIssue(project.id, owner.id, { title: 'Bug', description: [] }, { source: 'app' });
  const params = { params: Promise.resolve({ id: issue.id }) };
  const react = async (u: { id: string; email: string }, emoji: string) => {
    session.user = { ...u, team: { id: t.id }, role: 'member' };
    const res = await route.POST(
      new NextRequest('http://x/api/track/issues/x/reactions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ emoji }),
      }) as never,
      params,
    );
    expect(res.status).toBe(200);
  };
  const notices = async () =>
    (await getDb()
      .prepare("SELECT id, type, title, meta, read_at, source_type FROM notifications WHERE user_id = ? AND source_id = ? AND type = 'reaction' ORDER BY created_at")
      .all(owner.id, issue.id)) as Array<{ id: string; type: string; title: string; meta: string; read_at: string | null; source_type: string }>;
  return { owner, ana, bea, issue, react, notices };
}

const meta = (n: { meta: string }) => JSON.parse(n.meta) as { actorName: string; emoji: string; others: string; reactions: unknown[] };

describe('Track: aviso al creador cuando reaccionan a su issue', () => {
  it('avisa al creador, nunca por la propia, y junta a varias personas en un aviso sin leer', async () => {
    const { owner, ana, bea, react, notices } = await setup();
    await react(owner, '👍');
    expect(await notices()).toHaveLength(0);

    await react(ana, '👍');
    let rows = await notices();
    expect(rows).toHaveLength(1);
    expect(meta(rows[0])).toMatchObject({ actorName: 'Ana', emoji: '👍', others: '0' });

    await react(bea, '🎉');
    await react(ana, '🚀');
    rows = await notices();
    expect(rows).toHaveLength(1);
    expect(meta(rows[0])).toMatchObject({ actorName: 'Ana', emoji: '👍 🎉 🚀', others: '1' });
    expect(meta(rows[0]).reactions).toHaveLength(3);
  });

  it('cambiar la reacción antes de que lo vea no duplica; sacarla toda borra el aviso', async () => {
    const { ana, react, notices } = await setup();
    await react(ana, '👍');
    await react(ana, '👍'); // la saca
    expect(await notices()).toHaveLength(0);
    await react(ana, '👍'); // la vuelve a poner: vuelve el aviso
    await react(ana, '👍');
    await react(ana, '🎉'); // cambió por otra
    const rows = await notices();
    expect(rows).toHaveLength(1);
    expect(meta(rows[0])).toMatchObject({ emoji: '🎉', others: '0' });
  });

  it('ya leído: el mismo emoji de la misma persona no vuelve a avisar; uno nuevo abre otro aviso', async () => {
    const { ana, react, notices } = await setup();
    await react(ana, '👍');
    await getDb().prepare("UPDATE notifications SET read_at = ? WHERE type = 'reaction' AND id = ?").run(new Date().toISOString(), (await notices())[0].id);
    await react(ana, '👍'); // la saca
    await react(ana, '👍'); // y la pone
    expect(await notices()).toHaveLength(1);
    await react(ana, '❤️');
    const rows = await notices();
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => !r.read_at).map((r) => meta(r).emoji)).toEqual(['❤️']);
  });

  it('respeta la desuscripción del issue', async () => {
    const { owner, ana, issue, react, notices } = await setup();
    await setIssueSubscription(issue.id, owner.id, false);
    await react(ana, '👍');
    expect(await notices()).toHaveLength(0);
  });

  it('la bandeja, el email y Slack: texto propio, pestaña Other y sin DM ni push', async () => {
    const { ana, bea, react, notices } = await setup();
    await react(ana, '👍');
    await react(bea, '🎉');
    const [row] = await notices();
    const facts = { type: row.type, source_type: row.source_type, meta: JSON.parse(row.meta) as Record<string, unknown> };
    expect(inboxReason(facts)).toBe('reaction');
    expect(inboxTab(facts)).toBe('other');
    expect(dmCategory(row)).toBeNull();
    const item = { ...row, source_id: null, body: null, href: null, created_at: '' };
    expect(describeItem(item, 'en')).toMatch(/^Bea and 1 more reacted 👍 🎉 to /);
    expect(describeItem(item, 'es')).toMatch(/^Bea y 1 más reaccionaron 👍 🎉 a /);
    const labels = { someone: 'Someone', reactedTo: en.activity.reactedTo, reactedToMany: en.activity.reactedToMany } as NotificationTextLabels;
    expect(notificationTitle(row, labels)).toMatch(/^Bea and 1 more reacted 👍 🎉 to /);
  });
});
