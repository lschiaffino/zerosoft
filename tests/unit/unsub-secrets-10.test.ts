/**
 * Links de baja de los reportes de analítica, de los avisos del board y de las
 * campañas del chat (como los de lib/lifecycle/prefs.ts): en producción sin
 * secreto no hay tokens (nada fijo que se pueda adivinar) ni envíos, y el
 * límite por IP de sus rutas cuenta solo los tokens que no sirven. Datos
 * inventados.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb, upsertUser } from '@/lib/db';
import { createProject } from '@/lib/analytics/projects';
import { createInsight } from '@/lib/analytics/records';
import { insightQuerySchema } from '@/lib/analytics/types';

const sent = vi.hoisted(() => ({ to: [] as string[] }));
vi.mock('@/lib/email', async (orig) => ({
  ...((await orig()) as object),
  sendEmail: async (o: { to: string }) => {
    sent.to.push(o.to);
    return { ok: true };
  },
}));

const analytics = await import('@/lib/analytics/subscriptions');
const board = await import('@/lib/board-notify');
const chat = await import('@/lib/chat-campaigns');

afterEach(() => {
  vi.unstubAllEnvs();
});

function noSecretInProduction() {
  vi.stubEnv('NODE_ENV', 'production');
  for (const k of ['NEXTAUTH_SECRET', 'AUTH_SECRET', 'ENCRYPTION_KEY', 'CHAT_VISITOR_SECRET']) vi.stubEnv(k, '');
}

const ip = () => `10.88.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

describe('links de baja sin secreto en producción', () => {
  it('no hay tokens ni se aceptan los de antes', async () => {
    const a = analytics.unsubscribeToken('sub1', 'a@x.test')!;
    const conf = analytics.confirmToken('sub1', 'a@x.test')!;
    const b = board.unsubscribeToken('item1', 'u1')!;
    const c = chat.unsubscribeToken('v1')!;
    expect(a && conf && b && c).toBeTruthy();
    noSecretInProduction();
    expect(analytics.unsubscribeToken('sub1', 'a@x.test')).toBeNull();
    expect(analytics.confirmToken('sub1', 'a@x.test')).toBeNull();
    expect(analytics.parseUnsubscribeToken(a)).toBeNull();
    expect(await analytics.confirmRecipient(conf)).toBe(false);
    expect(board.unsubscribeToken('item1', 'u1')).toBeNull();
    expect(board.unsubscribeUrl('item1', 'u1')).toBeNull();
    expect(board.verifyUnsubscribeToken('item1', 'u1', b)).toBe(false);
    expect(chat.unsubscribeToken('v1')).toBeNull();
    expect(chat.verifyUnsubscribeToken(c)).toBeNull();
  });

  it('un reporte que toca no sale ni se reclama; tampoco a mano', async () => {
    const user = await upsertUser({ email: `us10-${crypto.randomUUID().slice(0, 8)}@test.dev` });
    const project = await createProject(user.id, user.id, 'S');
    const insight = await createInsight(project.id, user.id, { name: 'I', query: insightQuerySchema.parse({ kind: 'trends', series: [{ event: 'x' }], dateRange: { from: '-1d' } }) });
    const created = await analytics.createSubscription(project, user.id, {
      name: 'R',
      insightId: insight.id,
      recipients: [user.email],
      schedule: { frequency: 'daily', interval: 1, hour: 9 },
    });
    if (!created || created === 'email_limit') throw new Error('no se creó');
    for (const r of created.recipients) await analytics.confirmRecipient(analytics.confirmToken(created.id, r)!);
    const due = Date.now() - 60_000;
    await getDb().prepare('UPDATE analytics_subscriptions SET next_at = ?, claimed_at = NULL WHERE id = ?').run(due, created.id);
    const dto = (await analytics.getSubscription(project.id, created.id))!;
    noSecretInProduction();
    sent.to = [];
    expect(await analytics.runSubscriptionsCron({ budgetMs: 1000 })).toEqual({ sent: 0, failed: 0 });
    expect(await analytics.deliverSubscription(project, dto)).toBe('not_configured');
    expect(sent.to).toEqual([]);
    const row = (await getDb().prepare('SELECT next_at, claimed_at FROM analytics_subscriptions WHERE id = ?').get(created.id)) as { next_at: number; claimed_at: number | null };
    expect(Number(row.next_at)).toBe(due);
    expect(row.claimed_at).toBeNull();
    expect(await chat.processChatCampaigns({ limit: 5 })).toEqual({ sent: 0, failed: 0, retried: 0 });
  });
});

describe('el límite por IP de las rutas de baja cuenta solo los tokens que no sirven', () => {
  it('reportes de analítica', async () => {
    const { POST } = await import('@/app/api/analytics/sub-unsubscribe/route');
    const from = ip();
    const post = (t: string) => POST(new NextRequest(`http://x/api/analytics/sub-unsubscribe?t=${encodeURIComponent(t)}`, { method: 'POST', headers: { 'x-forwarded-for': from } }));
    const good = analytics.unsubscribeToken(`sub-${crypto.randomUUID()}`, 'a@x.test')!;
    for (let i = 0; i < 35; i++) expect((await post(good)).status).toBe(200);
    const bad: number[] = [];
    for (let i = 0; i < 32; i++) bad.push((await post(`nada-${i}`)).status);
    expect(bad.slice(0, 30).every((s) => s === 400)).toBe(true);
    expect(bad.at(-1)).toBe(429);
    // Uno que sirve sigue pasando.
    expect((await post(good)).status).toBe(200);
  });

  it('avisos del board', async () => {
    const { GET } = await import('@/app/api/board/unsubscribe/route');
    const from = ip();
    const get = (i: string, u: string, t: string) => GET(new Request(`http://x/api/board/unsubscribe?i=${i}&u=${u}&t=${t}`, { headers: { 'x-forwarded-for': from } }));
    const bad: number[] = [];
    for (let i = 0; i < 32; i++) bad.push((await get('item1', 'u1', `nada${i}`)).status);
    expect(bad.slice(0, 30).every((s) => s === 400)).toBe(true);
    expect(bad.at(-1)).toBe(429);
    // Un token que sirve (de un ítem que ya no está) no lo frena el límite.
    expect((await get('gone-item', 'u1', board.unsubscribeToken('gone-item', 'u1')!)).status).toBe(404);
  });

  it('campañas del chat', async () => {
    const { GET } = await import('@/app/api/chat/unsubscribe/route');
    const from = ip();
    const get = (t: string) => GET(new Request(`http://x/api/chat/unsubscribe?t=${encodeURIComponent(t)}`, { headers: { 'x-forwarded-for': from } }));
    const bad: number[] = [];
    for (let i = 0; i < 32; i++) bad.push((await get(`v.nada${i}`)).status);
    expect(bad.slice(0, 30).every((s) => s === 400)).toBe(true);
    expect(bad.at(-1)).toBe(429);
    expect((await get(chat.unsubscribeToken('visitor-x')!)).status).toBe(200);
  });
});
