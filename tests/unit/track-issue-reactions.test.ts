import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createIssue, createProject } from '@/lib/track-data';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));

const route = await import('@/lib/routes/track/issues/[id]/reactions/route');

const post = (emoji: unknown) =>
  new NextRequest('http://x/api/track/issues/x/reactions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ emoji }),
  }) as never;
const get = () => new NextRequest('http://x/api/track/issues/x/reactions') as never;
type Body = { active?: boolean; reactions: Array<{ emoji: string; user_id: string }> };

describe('Track: reacciones en el issue', () => {
  it('alterna la reacción de cada persona, solo emojis permitidos, y otro workspace no ve ni reacciona', async () => {
    const a = await makeUser('ir');
    const p = await createProject(a.id, null, { name: 'Reacciones' });
    const i = await createIssue(p.id, a.id, { title: 'x', description: [] }, { source: 'app' });
    const params = { params: Promise.resolve({ id: i.id }) };

    session.user = null;
    expect((await route.POST(post('👍'), params)).status).toBe(401);

    session.user = { ...a, team: null, role: 'owner' };
    expect(((await (await route.GET(get(), params)).json()) as Body).reactions).toEqual([]);
    const on = (await (await route.POST(post('👍'), params)).json()) as Body;
    expect(on.active).toBe(true);
    expect(on.reactions.map((r) => [r.emoji, r.user_id])).toEqual([['👍', a.id]]);
    await route.POST(post('🚀'), params);
    const off = (await (await route.POST(post('👍'), params)).json()) as Body;
    expect(off.active).toBe(false);
    expect(off.reactions.map((r) => r.emoji)).toEqual(['🚀']);
    expect((await route.POST(post('💩'), params)).status).toBe(400);
    expect((await route.POST(post(''), params)).status).toBe(400);

    const b = await makeUser('ir2');
    session.user = { ...b, team: null, role: 'owner' };
    expect((await route.GET(get(), params)).status).toBe(404);
    expect((await route.POST(post('👍'), params)).status).toBe(404);
  });
});
