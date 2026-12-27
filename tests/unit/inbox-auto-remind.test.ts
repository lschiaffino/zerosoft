/**
 * Inbox, recordatorios automáticos (como Auto Reminders de Superhuman; lib/inbox/auto-remind.ts): con la opción de
 * la cuenta de correo prendida, un correo mandado que pide respuesta deja "Recordame si no contesta". Con el Gmail de
 * prueba (INBOX_FAKE=1). Datos inventados.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { accountDto, applyThreadAction, getAccount, getThreadRow, setAccountAutoRemind } from '@/lib/inbox/core';
import { connectFakeGmail, syncGmail } from '@/lib/inbox/gmail';
import { asksForReply, autoRemindAt } from '@/lib/inbox/auto-remind';
import { cleanAutoRemindDays } from '@/lib/inbox/auto-remind-days';
import { asMember, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

describe('asksForReply', () => {
  it('una pregunta pide respuesta, en cualquier idioma', () => {
    expect(asksForReply('Can we meet on Thursday?')).toBe(true);
    expect(asksForReply('¿Te queda bien el jueves')).toBe(true);
    expect(asksForReply('Hola!\n\nPodemos vernos o jueves?\n\nAbraço')).toBe(true);
  });

  it('un pedido sin signo de pregunta también', () => {
    expect(asksForReply('Let me know what you think.')).toBe(true);
    expect(asksForReply('Avisame cuando lo tengas.')).toBe(true);
    expect(asksForReply('Quedo atento a tus comentarios.')).toBe(true);
    expect(asksForReply('Fico no aguardo.')).toBe(true);
    expect(asksForReply('Me confirmás el horario.')).toBe(true);
  });

  it('un agradecimiento o un aviso no', () => {
    expect(asksForReply('Thanks, got it.')).toBe(false);
    expect(asksForReply('Gracias, ya lo recibí.')).toBe(false);
    expect(asksForReply('')).toBe(false);
  });

  it('los signos de pregunta de los links y de lo citado no cuentan', () => {
    expect(asksForReply('Here is the doc: https://example.test/view?id=1&x=2')).toBe(false);
    expect(asksForReply('See www.example.test/a?b=c')).toBe(false);
    expect(asksForReply('Done.\n\n> Can you send it?\n> Thanks')).toBe(false);
    expect(asksForReply('Listo.\n\nEl lun, 1 dic 2026 a las 10:00, Ana <ana@example.test> escribió:\n¿Lo mandás?')).toBe(false);
  });
});

describe('opciones', () => {
  it('solo los días de Ajustes; lo demás es null', () => {
    expect([0, 1, 2, 3, 7].map(cleanAutoRemindDays)).toEqual([0, 1, 2, 3, 7]);
    expect(cleanAutoRemindDays('3')).toBe(3);
    expect(cleanAutoRemindDays(5)).toBeNull();
    expect(cleanAutoRemindDays(-1)).toBeNull();
    expect(cleanAutoRemindDays('')).toBeNull();
    expect(cleanAutoRemindDays(null)).toBeNull();
  });

  it('la hora es dentro de esos días, a la misma hora', () => {
    expect(autoRemindAt(new Date('2026-12-15T14:00:00.000Z'), 3)).toBe('2026-12-18T14:00:00.000Z');
  });
});

describe('Gmail de prueba', () => {
  let w: AccessWorkspace;
  let accountId = '';
  let threadId = '';

  const post = async (json: unknown) => {
    const { POST } = await import('@/lib/routes/inbox/threads/[id]/messages/route');
    session.user = asMember(w.owner, w.member);
    return POST(new Request(`http://localhost/api/inbox/threads/${threadId}/messages`, { method: 'POST', body: JSON.stringify(json), headers: { 'content-type': 'application/json' } }), {
      params: Promise.resolve({ id: threadId }),
    });
  };
  const patch = async (json: unknown) => {
    const { PATCH } = await import('@/app/api/inbox/accounts/route');
    session.user = asMember(w.owner, w.member);
    return PATCH(new Request('http://localhost/api/inbox/accounts', { method: 'PATCH', body: JSON.stringify(json), headers: { 'content-type': 'application/json' } }));
  };

  beforeAll(async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    w = await workspaceWithMember('ib-auto-remind');
    accountId = (await connectFakeGmail(w.member.id)).id;
    await syncGmail(await getAccount(w.member.id, accountId));
    threadId = ((await getDb().prepare("SELECT id FROM inbox_threads WHERE owner_id = ? AND account_id = ? AND external_id = 'fake-t1'").get(w.member.id, accountId)) as { id: string }).id;
    vi.unstubAllEnvs();
  });
  beforeEach(() => vi.stubEnv('INBOX_FAKE', '1'));
  afterEach(async () => {
    vi.unstubAllEnvs();
    session.user = null;
    await getDb().prepare('UPDATE inbox_threads SET follow_up_at = NULL, follow_up_since = NULL WHERE id = ?').run(threadId);
  });

  it('apagado por defecto: una pregunta no deja recordatorio', async () => {
    expect(accountDto(await getAccount(w.member.id, accountId)).autoRemindDays).toBe(0);
    const r = await post({ body: '¿Lo vemos mañana?' });
    expect(r.status).toBe(201);
    expect(((await r.json()) as { autoReminder?: string }).autoReminder).toBeUndefined();
    expect((await getThreadRow(w.member.id, threadId)).follow_up_at).toBeNull();
  });

  it('prendido: una pregunta deja el recordatorio a esos días y la respuesta lo dice', async () => {
    const res = await patch({ id: accountId, autoRemindDays: 2 });
    expect(res.status).toBe(200);
    expect(accountDto(await getAccount(w.member.id, accountId)).autoRemindDays).toBe(2);
    const before = Date.now();
    const r = await post({ body: '¿Lo vemos mañana?' });
    const { autoReminder } = (await r.json()) as { autoReminder?: string };
    expect(autoReminder).toBeTruthy();
    const at = Date.parse(autoReminder!);
    expect(at).toBeGreaterThanOrEqual(before + 2 * 86_400_000 - 1000);
    expect(at).toBeLessThanOrEqual(Date.now() + 2 * 86_400_000 + 1000);
    const row = await getThreadRow(w.member.id, threadId);
    expect(row.follow_up_at).toBe(autoReminder);
    expect(row.follow_up_since).toBeTruthy();
  });

  it('un correo que no pide nada no deja recordatorio', async () => {
    await setAccountAutoRemind(w.member.id, accountId, 3);
    const r = await post({ body: 'Gracias, recibido.' });
    expect(((await r.json()) as { autoReminder?: string }).autoReminder).toBeUndefined();
    expect((await getThreadRow(w.member.id, threadId)).follow_up_at).toBeNull();
  });

  it('un recordatorio puesto a mano queda como estaba', async () => {
    await setAccountAutoRemind(w.member.id, accountId, 1);
    const mine = new Date(Date.now() + 10 * 86_400_000).toISOString();
    await applyThreadAction(w.member.id, [threadId], { action: 'followUp', at: mine });
    const r = await post({ body: 'Let me know when you can.' });
    expect(((await r.json()) as { autoReminder?: string }).autoReminder).toBeUndefined();
    expect((await getThreadRow(w.member.id, threadId)).follow_up_at).toBe(mine);
  });

  it('un programado que pide respuesta también lo deja al salir', async () => {
    await setAccountAutoRemind(w.member.id, accountId, 7);
    const later = await post({ body: '¿Me mandás el presupuesto?', sendAt: new Date(Date.now() + 3_600_000).toISOString() });
    const plan = ((await later.json()) as { scheduled: { id: string } }).scheduled;
    expect((await getThreadRow(w.member.id, threadId)).follow_up_at).toBeNull();
    const { sendScheduled } = await import('@/lib/inbox/send');
    expect(await sendScheduled(plan.id, new Date(), true)).toBe('sent');
    expect((await getThreadRow(w.member.id, threadId)).follow_up_at).toBeTruthy();
  });

  it('valores fuera de las opciones: 400 y no cambia nada', async () => {
    await setAccountAutoRemind(w.member.id, accountId, 3);
    expect((await patch({ id: accountId, autoRemindDays: 4 })).status).toBe(400);
    expect((await getAccount(w.member.id, accountId)).auto_remind_days).toBe(3);
    // Apagarlo vuelve a 0, y la firma no se toca.
    const sig = (await getAccount(w.member.id, accountId)).signature ?? '';
    expect((await patch({ id: accountId, autoRemindDays: 0 })).status).toBe(200);
    const acc = await getAccount(w.member.id, accountId);
    expect(acc.auto_remind_days).toBe(0);
    expect(acc.signature ?? '').toBe(sig);
  });

  it('una cuenta de otra persona es 404', async () => {
    const other = await workspaceWithMember('ib-auto-remind-2');
    session.user = asMember(other.owner, other.member);
    const { PATCH } = await import('@/app/api/inbox/accounts/route');
    const r = await PATCH(new Request('http://localhost/api/inbox/accounts', { method: 'PATCH', body: JSON.stringify({ id: accountId, autoRemindDays: 3 }), headers: { 'content-type': 'application/json' } }));
    expect(r.status).toBe(404);
  });
});
