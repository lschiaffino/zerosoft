import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { createInitiative } from '@/lib/track-initiatives';
import { createInitiativeUpdate, deleteInitiativeUpdate, listInitiativeUpdates } from '@/lib/track-initiative-updates';
import { notificationTitle } from '@/lib/notification-text';
import { makeUser } from './helpers';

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

const mod = await import('@/lib/routes/track/initiative-updates/[id]/comments/route');
type Handler = (req: never, props: { params: Promise<{ id: string }> }) => Promise<Response | undefined>;
// Los handlers siempre responden: el ! evita el undefined del tipo de los helpers de error.
const must = (fn: Handler) => async (req: never, props: { params: Promise<{ id: string }> }) => (await fn(req, props))!;
const route = { GET: must(mod.GET as Handler), POST: must(mod.POST as Handler), PUT: must(mod.PUT as Handler), DELETE: must(mod.DELETE as Handler) };

const req = (method: string, body?: unknown, query = '') =>
  new NextRequest(`http://x/api/track/initiative-updates/u/comments${query}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as never;
const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function setup() {
  const owner = await makeUser('iuc-owner');
  const scope = { teamId: null, ownerId: owner.id };
  const ini = await createInitiative(scope, owner.id, { name: `Launch ${crypto.randomUUID().slice(0, 6)}`, leadId: owner.id });
  const update = await createInitiativeUpdate(ini, owner.id, { health: 'at_risk', body: 'Vendor late' });
  return { owner, ini, update };
}

describe('comentarios y reacciones en updates de initiatives', () => {
  it('comentar, reaccionar en el update y en el comentario, y borrar el propio', async () => {
    const { owner, update } = await setup();
    session.user = { ...owner, role: 'owner', team: null };
    try {
      expect((await route.POST(req('POST', { body: '   ' }), params(update.id))).status).toBe(400);
      const posted = await route.POST(req('POST', { body: ' Thanks, on it ' }), params(update.id));
      expect(posted.status).toBe(201);
      const comment = (await posted.json()) as { id: string; body: string };
      expect(comment.body).toBe('Thanks, on it');

      // Reacción en el update y en el comentario; un emoji fuera de la lista no vale.
      expect((await route.PUT(req('PUT', { emoji: '<script>' }), params(update.id))).status).toBe(400);
      expect(await (await route.PUT(req('PUT', { emoji: '👍' }), params(update.id))).json()).toMatchObject({ on: true });
      const onComment = (await (await route.PUT(req('PUT', { emoji: '🎉', commentId: comment.id }), params(update.id))).json()) as {
        reactions: Array<{ target_id: string; emoji: string }>;
      };
      expect(onComment.reactions.map((r) => [r.target_id, r.emoji])).toEqual([
        [update.id, '👍'],
        [comment.id, '🎉'],
      ]);
      // Un id que no es de este update no vale.
      expect((await route.PUT(req('PUT', { emoji: '👍', commentId: 'nope' }), params(update.id))).status).toBe(404);

      const got = (await (await route.GET(req('GET'), params(update.id))).json()) as { rows: Array<{ id: string }>; reactions: unknown[]; me: string };
      expect(got.rows.map((r) => r.id)).toEqual([comment.id]);
      expect(got.reactions).toHaveLength(2);
      expect(got.me).toBe(owner.id);

      // En la lista: cuenta de comentarios y reacciones del update.
      const [listed] = await listInitiativeUpdates(update.initiative_id);
      expect(listed.comment_count).toBe(1);
      expect(listed.reactions?.map((r) => r.emoji).sort()).toEqual(['👍', '🎉'].sort());

      // Sacar la reacción: segundo toggle.
      expect(await (await route.PUT(req('PUT', { emoji: '👍' }), params(update.id))).json()).toMatchObject({ on: false });

      // Borrar el comentario se lleva sus reacciones.
      expect((await route.DELETE(req('DELETE', undefined, `?commentId=${comment.id}`), params(update.id))).status).toBe(200);
      const left = (await getDb().prepare('SELECT COUNT(*) AS c FROM track_initiative_update_reactions WHERE update_id = ?').get(update.id)) as { c: number };
      expect(Number(left.c)).toBe(0);
    } finally {
      session.user = null;
    }
  });

  it('solo el autor borra su comentario, y otro workspace no ve nada', async () => {
    const { owner, update } = await setup();
    const teammate = await makeUser('iuc-mate');
    session.user = { ...owner, role: 'owner', team: null };
    const comment = (await (await route.POST(req('POST', { body: 'Mine' }), params(update.id))).json()) as { id: string };
    try {
      // Otra persona actuando en el mismo workspace no borra lo ajeno.
      session.user = { ...owner, role: 'member', team: null, actingUser: teammate };
      expect((await route.DELETE(req('DELETE', undefined, `?commentId=${comment.id}`), params(update.id))).status).toBe(404);
      // Otro workspace: 404 en todo.
      const stranger = await makeUser('iuc-stranger');
      session.user = { ...stranger, role: 'owner', team: null };
      expect((await route.GET(req('GET'), params(update.id))).status).toBe(404);
      expect((await route.POST(req('POST', { body: 'hi' }), params(update.id))).status).toBe(404);
      expect((await route.PUT(req('PUT', { emoji: '👍' }), params(update.id))).status).toBe(404);
      session.user = null;
      expect((await route.GET(req('GET'), params(update.id))).status).toBe(401);
    } finally {
      session.user = null;
    }
  });

  it('avisa al autor del update y a quienes comentaron, nunca a quien comenta; el título sale en su idioma', async () => {
    const { owner, ini, update } = await setup();
    const other = await makeUser('iuc-other');
    // other comenta (como miembro del workspace del owner): avisa al autor del update.
    session.user = { ...owner, role: 'member', team: null, actingUser: other };
    try {
      expect((await route.POST(req('POST', { body: 'Question' }), params(update.id))).status).toBe(201);
      session.user = { ...owner, role: 'owner', team: null };
      expect((await route.POST(req('POST', { body: 'Answer' }), params(update.id))).status).toBe(201);
    } finally {
      session.user = null;
    }
    const notes = (await getDb()
      .prepare("SELECT user_id, type, href, meta, title, source_type FROM notifications WHERE source_type = 'track_initiative' AND source_id = ? AND type = 'comment'")
      .all(ini.id)) as Array<{ user_id: string; type: string; href: string; meta: string; title: string; source_type: string }>;
    expect(notes.map((n) => n.user_id).sort()).toEqual([owner.id, other.id].sort());
    expect(notes.every((n) => n.href === `/app/track/initiatives/${ini.id}#updates`)).toBe(true);
    const labels = { someone: 'Alguien', planComment: '{actor} comentó un update de {plan}' } as never;
    expect(notificationTitle(notes[0], labels)).toMatch(/comentó un update de Launch/);
  });

  it('borrar el update se lleva comentarios y reacciones', async () => {
    const { owner, update } = await setup();
    session.user = { ...owner, role: 'owner', team: null };
    try {
      await route.POST(req('POST', { body: 'x' }), params(update.id));
      await route.PUT(req('PUT', { emoji: '👍' }), params(update.id));
    } finally {
      session.user = null;
    }
    await deleteInitiativeUpdate(update.id);
    const db = getDb();
    expect(Number(((await db.prepare('SELECT COUNT(*) AS c FROM track_initiative_update_comments WHERE update_id = ?').get(update.id)) as { c: number }).c)).toBe(0);
    expect(Number(((await db.prepare('SELECT COUNT(*) AS c FROM track_initiative_update_reactions WHERE update_id = ?').get(update.id)) as { c: number }).c)).toBe(0);
  });
});
