/**
 * Un "error" de WhatsApp que llega después de que el mensaje salió (en un grupo, cuando falla la entrega a un solo
 * participante) no lo muestra como "no se pudo enviar", ni en Lines ni en Inbox (lib/wa-ack.ts). Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { ackApplies } from '@/lib/wa-ack';
import { connectNumber, createNumber, getNumberRowById, ingestEvents } from '@/lib/groups';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import type { InboundEvent } from '@/lib/groups-provider';
import { addMessage, createAccount, getAccountById, upsertThread } from '@/lib/inbox/core';
import { ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const ME = '15550000009';
const GROUP = '120363000000000977@g.us';
const RANK = { sent: 1, delivered: 2, read: 3, failed: 4 };

describe('ackApplies', () => {
  it('un error después de que el servidor lo aceptó no cuenta', () => {
    expect(ackApplies('sent', 'failed', RANK)).toBe(false);
    expect(ackApplies('delivered', 'failed', RANK)).toBe(false);
    expect(ackApplies('read', 'failed', RANK)).toBe(false);
  });
  it('un error de algo que todavía no salió sí cuenta', () => {
    expect(ackApplies('pending', 'failed', RANK)).toBe(true);
    expect(ackApplies('', 'failed', RANK)).toBe(true);
    expect(ackApplies('failed', 'failed', RANK)).toBe(false);
  });
  it('las tildes nunca vuelven atrás', () => {
    expect(ackApplies('sent', 'delivered', RANK)).toBe(true);
    expect(ackApplies('read', 'delivered', RANK)).toBe(false);
    expect(ackApplies('delivered', 'delivered', RANK)).toBe(false);
  });
});

describe('Lines', () => {
  it('mensaje propio en un grupo: un error que llega después no lo marca como no enviado, y sigue sumando tildes', async () => {
    const user = await makeUser('wa-ack-lines');
    const n = await createNumber(user.id, user.id, { provider: 'fake' });
    await connectNumber(user.id, n.id);
    await getDb().prepare("UPDATE groups_numbers SET status = 'connected', phone = ? WHERE id = ?").run(ME, n.id);
    const row = (await getNumberRowById(n.id))!;
    const msg: InboundEvent = {
      type: 'message',
      chatId: GROUP,
      isGroup: true,
      chatName: 'Equipo',
      fromMe: true,
      senderPhone: ME,
      senderName: '',
      providerMessageId: 'ack-out-1',
      body: 'listo',
      timestamp: new Date().toISOString(),
    } as InboundEvent;
    await ingestEvents(row, [msg]);
    const status = async () => ((await getDb().prepare("SELECT status FROM groups_messages WHERE provider_message_id = 'ack-out-1'").get()) as { status: string }).status;
    expect(await status()).toBe('sent');
    await ingestEvents(row, [{ type: 'status', providerMessageId: 'ack-out-1', status: 'failed' }]);
    expect(await status()).toBe('sent');
    await ingestEvents(row, [{ type: 'status', providerMessageId: 'ack-out-1', status: 'delivered' }]);
    expect(await status()).toBe('delivered');
    await ingestEvents(row, [{ type: 'status', providerMessageId: 'ack-out-1', status: 'failed' }]);
    expect(await status()).toBe('delivered');
  });
});

describe('Inbox', () => {
  it('mensaje propio en un grupo: un error que llega después no lo marca como no enviado', async () => {
    const u = await makeUser('wa-ack-inbox');
    const a = await createAccount(u.id, { kind: 'whatsapp', provider: 'fake', label: 'WhatsApp' });
    await getDb().prepare("UPDATE inbox_accounts SET status = 'connected', address = ? WHERE id = ?").run(ME, a.id);
    const acc = (await getAccountById(a.id))!;
    const group = await upsertThread(acc, { externalId: GROUP, kind: 'group', title: 'Equipo' });
    await addMessage(group, { externalId: 'ack-iout-1', fromMe: true, body: 'listo', status: 'sent' });
    const status = async () => ((await getDb().prepare("SELECT status FROM inbox_messages WHERE external_id = 'ack-iout-1'").get()) as { status: string }).status;
    await ingestWhatsappEvents(acc, [{ type: 'status', providerMessageId: 'ack-iout-1', status: 'failed' }]);
    expect(await status()).toBe('sent');
    await ingestWhatsappEvents(acc, [{ type: 'status', providerMessageId: 'ack-iout-1', status: 'read' }]);
    expect(await status()).toBe('read');
  });
});
