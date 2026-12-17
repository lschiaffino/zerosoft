/**
 * Inbox, la vista Borradores (como Borradores de Superhuman y Gmail; lib/inbox/core.ts › listThreadsPage): los chats
 * con algo escrito sin mandar, de cualquier canal, también archivados. Un borrador vacío o de espacios no cuenta, y lo
 * de otra persona no se ve. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addMessage, applyThreadAction, createAccount, listThreads, saveDraft, upsertThread } from '@/lib/inbox/core';
import { isInboxView } from '@/lib/inbox/types';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('INBOX_FAKE', '1');
});
afterEach(() => vi.unstubAllEnvs());

const uid = () => Math.random().toString(36).slice(2, 8);

async function world() {
  const owner = (await makeUser(`drafts-${uid()}`)).id;
  const mail = await createAccount(owner, { kind: 'gmail', provider: 'fake', address: 'me@example.test' });
  const wa = await createAccount(owner, { kind: 'whatsapp', provider: 'fake', address: '5491100000000' });
  const thread = async (account: typeof mail, kind: 'email' | 'dm') => {
    const t = await upsertThread(account, { externalId: kind === 'dm' ? `${uid()}@s.whatsapp.net` : `t-${uid()}`, kind, title: `Chat ${uid()}`, handle: kind === 'dm' ? '5491111111111' : 'ana@example.test' });
    await addMessage(t, { externalId: `m-${uid()}`, fromMe: false, senderName: 'Ana', body: 'Hola', sentAt: new Date(Date.now() - 60_000).toISOString() });
    return t;
  };
  return { owner, mail, wa, thread };
}

describe('vista Borradores', () => {
  it('es una vista válida', () => {
    expect(isInboxView('drafts')).toBe(true);
  });

  it('muestra los chats con borrador, de correo y de WhatsApp, también archivados; no los vacíos ni los de otra persona', async () => {
    const w = await world();
    const email = await w.thread(w.mail, 'email');
    const chat = await w.thread(w.wa, 'dm');
    const archived = await w.thread(w.mail, 'email');
    const blank = await w.thread(w.mail, 'email');
    const none = await w.thread(w.wa, 'dm');
    await saveDraft(w.owner, email.id, 'Te mando el presupuesto mañana');
    await saveDraft(w.owner, chat.id, 'Dale, nos vemos');
    await saveDraft(w.owner, archived.id, 'Lo dejo para después');
    await applyThreadAction(w.owner, [archived.id], { action: 'done' });
    await saveDraft(w.owner, blank.id, '   ');
    const other = await world();
    const theirs = await other.thread(other.mail, 'email');
    await saveDraft(other.owner, theirs.id, 'Borrador ajeno');

    const ids = (await listThreads(w.owner, { view: 'drafts' })).map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining([email.id, chat.id, archived.id]));
    expect(ids).not.toContain(blank.id);
    expect(ids).not.toContain(none.id);
    expect(ids).not.toContain(theirs.id);

    // Mandado o borrado: sale de la vista.
    await saveDraft(w.owner, email.id, '');
    expect((await listThreads(w.owner, { view: 'drafts' })).map((t) => t.id)).not.toContain(email.id);
  });
});
