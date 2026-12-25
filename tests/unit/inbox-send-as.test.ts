/**
 * Inbox, elegir desde qué dirección sale una respuesta de correo (alias "Enviar como" de Gmail; lib/inbox/send-as.ts):
 * qué se guarda, la dirección por defecto (a la que llegó el último correo), que ninguna dirección mía reciba la
 * respuesta, que un alias ajeno no salga, y que una respuesta programada recuerde el alias. Con el Gmail de prueba
 * (INBOX_FAKE=1). Direcciones inventadas.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { accountDto, createScheduled, getAccount, getThreadRow, listMessages, listScheduled } from '@/lib/inbox/core';
import { connectFakeGmail, fakeGmailSent, sendGmailReply, syncGmail } from '@/lib/inbox/gmail';
import { fromHeader, parseSendAs, replyFromDefault, resolveFrom, sendAsAddresses, sendAsStale, serializeSendAs } from '@/lib/inbox/send-as';
import { scheduledCreateSchema, sendSchema } from '@/lib/inbox/schemas';
import { workspaceWithMember, type AccessWorkspace } from './access-helpers';

const ME = 'me@example.test';
const SALES = 'sales@example.test';
const HELLO = 'hello@example.test';

describe('alias "Enviar como"', () => {
  const raw = serializeSendAs(ME, [{ email: 'Sales@Example.test', name: 'Ventas "Acme"' }, { email: HELLO, name: '' }, { email: 'no es una dirección', name: '' }, { email: SALES, name: 'otra vez' }], '2026-12-24T10:00:00.000Z');
  const list = sendAsAddresses({ address: ME, send_as: raw });

  it('se guardan en minúsculas, sin repetir ni basura, la dirección de la cuenta primero', () => {
    expect(list.map((a) => a.email)).toEqual([ME, SALES, HELLO]);
    expect(list[1].name).toBe('Ventas  Acme');
    expect(parseSendAs('roto').list).toEqual([]);
    expect(sendAsAddresses({ address: ME, send_as: '' })).toEqual([{ email: ME, name: '' }]);
  });

  it('se vuelven a leer una vez por día', () => {
    expect(sendAsStale('')).toBe(true);
    expect(sendAsStale(raw, Date.parse('2026-12-24T20:00:00.000Z'))).toBe(false);
    expect(sendAsStale(raw, Date.parse('2026-12-25T11:00:00.000Z'))).toBe(true);
  });

  it('por defecto, la mía a la que llegó el último correo; si el último es mío, desde la que salió', () => {
    expect(replyFromDefault({ fromMe: false, senderHandle: 'ana@example.test', emailTo: `Ventas <${SALES}>`, emailCc: '' }, list)).toBe(SALES);
    expect(replyFromDefault({ fromMe: false, senderHandle: 'ana@example.test', emailTo: 'bruno@example.test', emailCc: HELLO }, list)).toBe(HELLO);
    expect(replyFromDefault({ fromMe: false, senderHandle: 'ana@example.test', emailTo: 'bruno@example.test', emailCc: '' }, list)).toBe(ME);
    expect(replyFromDefault({ fromMe: true, senderHandle: ME, emailTo: 'ana@example.test', emailCc: '', from: HELLO }, list)).toBe(HELLO);
    expect(replyFromDefault(null, list)).toBe(ME);
  });

  it('solo sale desde una dirección de la cuenta; la de la cuenta sale como siempre', () => {
    expect(resolveFrom(SALES.toUpperCase(), list)).toEqual(list[1]);
    expect(resolveFrom(ME, list)).toBe('');
    expect(resolveFrom('', list)).toBe('');
    expect(resolveFrom('otro@example.test', list)).toBeNull();
    expect(fromHeader(list[1])).toBe(`"Ventas  Acme" <${SALES}>`);
    expect(fromHeader(list[2])).toBe(HELLO);
  });

  it('los esquemas aceptan from', () => {
    expect(sendSchema.parse({ body: 'hola', from: SALES }).from).toBe(SALES);
    expect(sendSchema.safeParse({ body: 'hola', from: 'nada' }).success).toBe(false);
    expect(scheduledCreateSchema.parse({ threadId: 'ibt_1', body: 'x', sendAt: '2030-01-01T10:00:00.000Z', from: SALES })).toMatchObject({ from: SALES });
  });
});

describe('Gmail de prueba con alias', () => {
  let w: AccessWorkspace;
  let accountId = '';
  let threadId = '';

  beforeEach(() => vi.stubEnv('INBOX_FAKE', '1'));
  afterEach(() => vi.unstubAllEnvs());

  beforeAll(async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    w = await workspaceWithMember('ib-send-as');
    const created = await connectFakeGmail(w.member.id);
    accountId = created.id;
    await syncGmail(await getAccount(w.member.id, accountId));
    await getDb().prepare('UPDATE inbox_accounts SET send_as = ? WHERE id = ?').run(serializeSendAs(created.address, [{ email: SALES, name: 'Ventas' }, { email: HELLO, name: '' }], new Date().toISOString()), accountId);
    threadId = ((await getDb().prepare("SELECT id FROM inbox_threads WHERE owner_id = ? AND account_id = ? AND external_id = 'fake-t1'").get(w.member.id, accountId)) as { id: string }).id;
    // El último correo llegó a mi alias de ventas y a Bruno.
    await getDb()
      .prepare('UPDATE inbox_messages SET email_to = ?, email_cc = ? WHERE id = (SELECT id FROM inbox_messages WHERE thread_id = ? ORDER BY sent_at DESC LIMIT 1)')
      .run(`Ventas <${SALES}>, Bruno <bruno@example.test>`, '', threadId);
    vi.unstubAllEnvs();
  });

  it('la cuenta ofrece sus direcciones (y una sin alias, no)', async () => {
    expect(accountDto(await getAccount(w.member.id, accountId)).sendAs?.map((a) => a.email)).toEqual([ME, SALES, HELLO]);
    await getDb().prepare("UPDATE inbox_accounts SET send_as = '' WHERE id = ?").run(accountId);
    expect(accountDto(await getAccount(w.member.id, accountId)).sendAs).toBeUndefined();
    await getDb().prepare('UPDATE inbox_accounts SET send_as = ? WHERE id = ?').run(serializeSendAs(ME, [{ email: SALES, name: 'Ventas' }, { email: HELLO, name: '' }], new Date().toISOString()), accountId);
  });

  it('sale desde el alias elegido, que no recibe la respuesta; el mensaje guardado lo recuerda', async () => {
    await sendGmailReply(await getAccount(w.member.id, accountId), await getThreadRow(w.member.id, threadId), 'Desde ventas', [], { from: SALES });
    const sent = fakeGmailSent().at(-1)!;
    expect(sent.from).toBe(SALES);
    expect(sent.to.split(', ')).not.toContain(SALES);
    expect(sent.to).toContain('bruno@example.test');
    const page = await listMessages(w.member.id, threadId);
    expect(page.messages.filter((m) => m.fromMe).at(-1)?.meta?.from).toBe(SALES);
  });

  it('desde la dirección de la cuenta no guarda nada de más; un alias ajeno no sale', async () => {
    await sendGmailReply(await getAccount(w.member.id, accountId), await getThreadRow(w.member.id, threadId), 'Desde la cuenta', [], { from: ME });
    expect(fakeGmailSent().at(-1)!.from).toBeUndefined();
    const before = fakeGmailSent().length;
    await expect(sendGmailReply(await getAccount(w.member.id, accountId), await getThreadRow(w.member.id, threadId), 'No sale', [], { from: 'otro@example.test' })).rejects.toThrow('invalid_from');
    expect(fakeGmailSent().length).toBe(before);
  });

  it('una respuesta programada recuerda el alias; uno ajeno no se programa', async () => {
    // Hora fija (no la actual): programado para dos días después.
    const NOW = new Date('2026-12-24T12:00:00.000Z');
    const AT = '2026-12-26T10:00:00.000Z';
    const s = await createScheduled(w.member.id, threadId, 'Más tarde desde hola', AT, NOW, { from: HELLO });
    expect(s.from).toBe(HELLO);
    expect((await listScheduled(w.member.id, threadId)).find((x) => x.id === s.id)?.from).toBe(HELLO);
    await expect(createScheduled(w.member.id, threadId, 'No', AT, NOW, { from: 'otro@example.test' })).rejects.toThrow('invalid_from');
    const plain = await createScheduled(w.member.id, threadId, 'Desde la cuenta', AT, NOW, { from: ME });
    expect(plain.from).toBeUndefined();
  });
});
