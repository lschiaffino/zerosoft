/**
 * Inbox, la vista Enviados (como Enviados de Superhuman y Gmail; lib/inbox/core.ts › listThreadsPage): los chats y
 * correos donde la persona escribió, de cualquier canal, también archivados, del último mensaje suyo al más viejo.
 * Lo que solo recibió y lo de otra persona no entra. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addMessage, applyThreadAction, createAccount, listThreads, listThreadsPage, upsertThread } from '@/lib/inbox/core';
import { isInboxView } from '@/lib/inbox/types';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('INBOX_FAKE', '1');
});
afterEach(() => vi.unstubAllEnvs());

const uid = () => Math.random().toString(36).slice(2, 8);
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

async function world() {
  const owner = (await makeUser(`sent-${uid()}`)).id;
  const mail = await createAccount(owner, { kind: 'gmail', provider: 'fake', address: 'me@example.test' });
  const wa = await createAccount(owner, { kind: 'whatsapp', provider: 'fake', address: '5491100000000' });
  const thread = async (account: typeof mail, kind: 'email' | 'dm') =>
    upsertThread(account, { externalId: kind === 'dm' ? `${uid()}@s.whatsapp.net` : `t-${uid()}`, kind, title: `Chat ${uid()}`, handle: kind === 'dm' ? '5491111111111' : 'ana@example.test' });
  const write = async (t: Awaited<ReturnType<typeof thread>>, fromMe: boolean, min: number) =>
    addMessage(t, { externalId: `m-${uid()}`, fromMe, senderName: fromMe ? '' : 'Ana', body: 'Hola', sentAt: ago(min) });
  return { owner, mail, wa, thread, write };
}

describe('vista Enviados', () => {
  it('es una vista válida', () => {
    expect(isInboxView('sent')).toBe(true);
  });

  it('los chats donde escribiste, por tu último mensaje, también archivados; no lo solo recibido ni lo ajeno', async () => {
    const w = await world();
    const older = await w.thread(w.mail, 'email');
    await w.write(older, true, 300);
    // Te contestaron después: sigue en Enviados, por tu mensaje (no por el de la otra persona), y ya no espera respuesta.
    await w.write(older, false, 10);
    const recent = await w.thread(w.wa, 'dm');
    await w.write(recent, false, 120);
    await w.write(recent, true, 60);
    const archived = await w.thread(w.mail, 'email');
    await w.write(archived, true, 200);
    await applyThreadAction(w.owner, [archived.id], { action: 'done' });
    const inboundOnly = await w.thread(w.wa, 'dm');
    await w.write(inboundOnly, false, 5);
    const other = await world();
    const theirs = await other.thread(other.mail, 'email');
    await other.write(theirs, true, 1);

    const list = await listThreads(w.owner, { view: 'sent' });
    expect(list.map((t) => t.id)).toEqual([recent.id, archived.id, older.id]);
    expect(list.find((t) => t.id === recent.id)).toMatchObject({ lastFromMe: true });
    expect(list.find((t) => t.id === older.id)).toMatchObject({ lastFromMe: false });
    expect(Date.parse(list[0].lastOutboundAt!)).toBeGreaterThan(Date.parse(list[1].lastOutboundAt!));
    // Las otras vistas no llevan la hora de lo enviado.
    expect((await listThreads(w.owner, { view: 'inbox' })).every((t) => t.lastOutboundAt === undefined)).toBe(true);
  });

  it('pagina por tu último mensaje sin repetir ni saltear', async () => {
    const w = await world();
    const made: string[] = [];
    for (let i = 0; i < 5; i++) {
      const t = await w.thread(w.mail, 'email');
      await w.write(t, true, 10 + i);
      made.push(t.id);
    }
    const first = await listThreadsPage(w.owner, { view: 'sent', limit: 2 });
    const second = await listThreadsPage(w.owner, { view: 'sent', limit: 2, cursor: first.next ?? undefined });
    const third = await listThreadsPage(w.owner, { view: 'sent', limit: 2, cursor: second.next ?? undefined });
    expect([...first.threads, ...second.threads, ...third.threads].map((t) => t.id)).toEqual(made);
  });
});
