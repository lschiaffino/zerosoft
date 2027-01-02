/**
 * Inbox y Lines: un archivado que sale bien pero el teléfono no toma (responde bien y lo descarta sin avisar) se vuelve
 * a mandar con otra forma (lib/wa-archive-sync.ts, verifyArchivePushes): primero con el otro id del 1:1, después con un
 * rango solo con la hora. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { applyThreadAction, listThreads, type AccountRow } from '@/lib/inbox/core';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { fakeArchives, resetFakeProvider } from '@/lib/groups-provider-fake';
import {
  VERIFY_AFTER_MS,
  VERIFY_MAX_STEP,
  flushArchivePush,
  getArchivePush,
  noteArchiveConfirmed,
  queueArchivePush,
  verifyArchivePushes,
} from '@/lib/wa-archive-sync';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => vi.unstubAllEnvs());

const fakeState = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(id);

function inbound(chatId: string) {
  return {
    type: 'message' as const,
    chatId,
    isGroup: false,
    fromMe: false,
    senderPhone: chatId.replace(/@.*/, ''),
    senderName: 'Prueba',
    providerMessageId: `m-${Math.random().toString(36).slice(2)}`,
    body: 'hola',
    timestamp: new Date(Date.now() - 60_000).toISOString(),
  };
}

async function setup(label: string): Promise<{ owner: string; account: AccountRow }> {
  const u = await makeUser(label);
  const { account } = await connectWhatsapp(u.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(account.id);
  const s = fakeState(`inbox-${account.id}`);
  if (s) s.connectedAt = Date.now() - 5000;
  return { owner: u.id, account: { ...account, status: 'connected' } };
}

/** Deja el envío como hecho hace `agoMs` (y el ritmo de la cuenta libre). */
async function age(chatId: string, agoMs: number) {
  await getDb().prepare("UPDATE wa_archive_push SET done_at = ? WHERE app = 'inbox' AND chat_id = ?").run(new Date(Date.now() - agoMs).toISOString(), chatId);
}

/** Otra conversación de la misma cuenta que el teléfono sí confirmó: la prueba de que las confirmaciones llegan. */
async function proof(account: AccountRow, owner: string, phone: string, known: string[]) {
  await ingestWhatsappEvents(account, [inbound(`${phone}@s.whatsapp.net`)]);
  const id = (await listThreads(owner)).map((x) => x.id).find((x) => !known.includes(x))!;
  await queueArchivePush('inbox', owner, [id], true);
  await getDb().prepare("UPDATE wa_archive_push SET done_at = ?, sent_count = 1, confirmed_at = ? WHERE app = 'inbox' AND chat_id = ?").run(new Date().toISOString(), new Date().toISOString(), id);
}

describe('archivado que el teléfono no tomó', () => {
  it('se reintenta con el otro id del 1:1 y después con el rango solo con la hora; nunca más de dos veces', async () => {
    const { owner, account } = await setup('wa-verify-a');
    const phone = '5491100009101';
    await ingestWhatsappEvents(account, [
      { type: 'contact', chatId: `${phone}@s.whatsapp.net`, name: 'Prueba Uno', lid: '204700000009101', phone },
      inbound(`${phone}@s.whatsapp.net`),
    ]);
    const [t] = await listThreads(owner);
    await applyThreadAction(owner, [t.id], { action: 'archive' });
    const fake = () => fakeArchives(`inbox-${account.id}`);
    expect(fake().map((a) => a.chatId)).toEqual(['204700000009101@lid']);

    await proof(account, owner, '5491100009199', [t.id]);
    await getDb().prepare("UPDATE wa_archive_push SET done_at = ? WHERE app = 'inbox' AND chat_id <> ?").run(new Date(Date.now() - 86_400_000).toISOString(), t.id);

    // Recién mandado: todavía no se reintenta.
    expect(await verifyArchivePushes()).toBe(0);

    // Sin confirmación pasado el tiempo: vuelve a la cola y sale con el otro id (el teléfono).
    await age(t.id, VERIFY_AFTER_MS + 1000);
    expect(await verifyArchivePushes()).toBe(1);
    expect(await flushArchivePush('inbox', t.id)).toBe('sent');
    expect(fake().map((a) => a.chatId)).toEqual(['204700000009101@lid', `${phone}@s.whatsapp.net`]);
    expect(fake()[1].forceRange).toBeUndefined();

    // Tampoco: sale con el rango solo con la hora.
    await age(t.id, VERIFY_AFTER_MS + 1000);
    expect(await verifyArchivePushes()).toBe(1);
    expect(await flushArchivePush('inbox', t.id)).toBe('sent');
    expect(fake()[2].forceRange).toBe(true);
    expect((await getArchivePush('inbox', t.id))?.verify_step).toBe(VERIFY_MAX_STEP);

    // Y ahí se corta.
    await age(t.id, VERIFY_AFTER_MS + 1000);
    expect(await verifyArchivePushes()).toBe(0);
    expect(fake()).toHaveLength(3);
  });

  it('el "ya está así" del teléfono lo confirma y no se reintenta', async () => {
    const { owner, account } = await setup('wa-verify-b');
    const jid = '5491100009201@s.whatsapp.net';
    await ingestWhatsappEvents(account, [inbound(jid)]);
    const [t] = await listThreads(owner);
    await applyThreadAction(owner, [t.id], { action: 'archive' });
    await ingestWhatsappEvents(account, [{ type: 'archive', chatId: jid, archived: true }]);
    expect((await getArchivePush('inbox', t.id))?.confirmed_at).toBeTruthy();
    await age(t.id, VERIFY_AFTER_MS + 1000);
    expect(await verifyArchivePushes()).toBe(0);
    expect(fakeArchives(`inbox-${account.id}`)).toHaveLength(1);
  });

  it('en una línea donde el teléfono nunca confirmó nada no se reintenta (no hay con qué comparar)', async () => {
    const { owner, account } = await setup('wa-verify-c');
    await ingestWhatsappEvents(account, [inbound('5491100009301@s.whatsapp.net')]);
    const [t] = await listThreads(owner);
    await applyThreadAction(owner, [t.id], { action: 'archive' });
    await age(t.id, VERIFY_AFTER_MS + 1000);
    expect(await verifyArchivePushes()).toBe(0);
  });

  it('un pedido nuevo del mismo chat borra la confirmación y los pasos', async () => {
    const { owner, account } = await setup('wa-verify-d');
    const jid = '5491100009401@s.whatsapp.net';
    await ingestWhatsappEvents(account, [inbound(jid)]);
    const [t] = await listThreads(owner);
    await applyThreadAction(owner, [t.id], { action: 'archive' });
    await noteArchiveConfirmed('inbox', t.id, true);
    await getDb().prepare("UPDATE wa_archive_push SET verify_step = 2 WHERE app = 'inbox' AND chat_id = ?").run(t.id);
    await queueArchivePush('inbox', owner, [t.id], false);
    const row = await getArchivePush('inbox', t.id);
    expect(row?.confirmed_at).toBeNull();
    expect(row?.verify_step).toBe(0);
  });
});
