/**
 * Inbox, un hilo de correo en una línea (lib/inbox/wa-summary.ts): se pide a mano, queda guardado, la fila de la lista
 * lo muestra mientras no lleguen correos después y el chat abierto lo marca viejo cuando llegan. Solo la dueña: otra
 * persona del workspace recibe 404 por la ruta. Gmail de prueba (INBOX_FAKE=1, sin modelo de IA). Datos inventados.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { addMessage, getAccount, getThread, getThreadRow, listThreads } from '@/lib/inbox/core';
import { connectFakeGmail, syncGmail } from '@/lib/inbox/gmail';
import { EMAIL_SUMMARY_MAX, makeSummary, readSummary } from '@/lib/inbox/wa-summary';
import { asMember, asOwner, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

describe('un hilo de correo en una línea', () => {
  let w: AccessWorkspace;
  let accountId = '';
  let threadId = '';

  beforeEach(() => vi.stubEnv('INBOX_FAKE', '1'));
  afterEach(() => {
    vi.unstubAllEnvs();
    session.user = null;
  });

  beforeAll(async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    w = await workspaceWithMember('ib-esum');
    accountId = (await connectFakeGmail(w.member.id)).id;
    await syncGmail(await getAccount(w.member.id, accountId));
    threadId = ((await getDb().prepare("SELECT id FROM inbox_threads WHERE owner_id = ? AND account_id = ? AND external_id = 'fake-t3'").get(w.member.id, accountId)) as { id: string }).id;
    vi.unstubAllEnvs();
  });

  const row = async () => (await listThreads(w.member.id, { view: 'email' })).find((t) => t.id === threadId)!;

  it('sin resumen: nada en la fila ni en el chat', async () => {
    expect((await row()).summary).toBeUndefined();
    expect((await getThread(w.member.id, threadId)).summary).toBeUndefined();
  });

  it('otra persona del workspace no puede pedirlo; la dueña sí, en una línea, y queda guardado', async () => {
    const { POST } = await import('@/lib/routes/inbox/threads/[id]/wa/route');
    const call = () =>
      POST(new Request(`http://localhost/api/inbox/threads/${threadId}/wa`, { method: 'POST', body: JSON.stringify({ action: 'summary' }), headers: { 'content-type': 'application/json' } }), {
        params: Promise.resolve({ id: threadId }),
      });
    for (const user of [asOwner(w.owner), asOwner(w.stranger), asMember(w.owner, w.friend)]) {
      session.user = user;
      expect((await call()).status).toBe(404);
    }
    expect((await getThreadRow(w.member.id, threadId)).summary ?? '').toBe('');
    session.user = asMember(w.owner, w.member);
    const res = await call();
    expect(res.status).toBe(200);
    const { summary } = (await res.json()) as { summary: { text: string; stale: boolean } };
    expect(summary.text).toContain('Asado el sábado');
    expect(summary.text).not.toMatch(/\n/);
    expect(summary.text.length).toBeLessThanOrEqual(EMAIL_SUMMARY_MAX);
    expect(summary.stale).toBe(false);
    expect((await readSummary(w.member.id, threadId)).text).toBe(summary.text);
    // La fila y el chat lo muestran.
    expect((await row()).summary).toBe(summary.text);
    const open = await getThread(w.member.id, threadId);
    expect(open.summary).toBe(summary.text);
    expect(open.summaryStale).toBeUndefined();
  });

  it('llega un correo nuevo: la fila vuelve al último correo y el chat lo marca viejo; actualizar lo pone al día', async () => {
    const t = await getThreadRow(w.member.id, threadId);
    await addMessage(t, { externalId: 'fake-t3-m2', fromMe: false, senderName: 'Martín', senderHandle: 'martin@example.test', subject: 'Re: Asado el sábado', body: 'Llevo el carbón.', sentAt: new Date(Date.now() + 60_000).toISOString() });
    expect((await row()).summary).toBeUndefined();
    const open = await getThread(w.member.id, threadId);
    expect(open.summary).toBeTruthy();
    expect(open.summaryStale).toBe(true);
    const again = await makeSummary(w.member.id, threadId, new Date(Date.now() + 120_000));
    expect(again.text).toContain('2 correos');
    expect((await row()).summary).toBe(again.text);
  });
});
