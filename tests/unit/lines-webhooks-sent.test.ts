/**
 * Webhooks de Lines para lo que manda la línea y las reacciones: groups.message.sent dice desde dónde salió
 * (sentVia, apiKeyId) y groups.reaction.received / groups.reaction.sent avisan una vez por cambio (el eco del
 * teléfono de una reacción de la app no repite). Números y nombres inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats, listMessages, reactToMessage, sendMessage } from '@/lib/groups';
import * as events from '@/lib/events';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { WEBHOOK_EVENTS } from '@/lib/webhooks-events';
import { runWithSendOrigin } from '@/lib/send-origin';
import type { InboundEvent } from '@/lib/groups-provider';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const ME = '15550000009';
const ANA = '5491177730099';
const JID = '120363000000000977@g.us';

function ev(over: Record<string, unknown>): InboundEvent {
  return {
    type: 'message',
    chatId: JID,
    isGroup: true,
    chatName: 'Pedidos',
    fromMe: false,
    senderPhone: ANA,
    senderName: 'Ana',
    providerMessageId: `m-${Math.random().toString(36).slice(2)}`,
    body: 'hola',
    timestamp: new Date().toISOString(),
    ...over,
  } as InboundEvent;
}

async function setup(tag: string) {
  const user = await makeUser(`lnsent-${tag}`);
  const n = await createNumber(user.id, user.id, { provider: 'fake' });
  await connectNumber(user.id, n.id);
  const fake = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(n.id);
  if (fake) fake.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected', phone = ? WHERE id = ?").run(ME, n.id);
  const row = (await getNumberRowById(n.id))!;
  await ingestEvents(row, [ev({ providerMessageId: `t-${tag}`, body: 'precios' })]);
  const chat = (await listChats(user.id, user.id, { kind: 'group' })).rows.find((c) => c.name === 'Pedidos')!;
  const m = (await listMessages(user.id, chat.id)).find((x) => x.body === 'precios')!;
  return { ws: user.id, row, chat, m, target: `t-${tag}` };
}

const calls = (spy: ReturnType<typeof vi.spyOn>, type: string) =>
  spy.mock.calls.filter((c: unknown[]) => c[1] === type).map((c: unknown[]) => c[2] as Record<string, unknown>);

describe('Lines: webhooks de lo enviado y de reacciones', () => {
  it('los eventos nuevos existen para elegir', () => {
    expect(WEBHOOK_EVENTS).toEqual(expect.arrayContaining(['groups.message.sent', 'groups.reaction.received', 'groups.reaction.sent']));
  });

  it('groups.message.sent dice desde dónde salió y con qué key', async () => {
    const s = await setup('sent');
    const spy = vi.spyOn(events, 'emitEventSoon');
    await sendMessage(s.ws, s.ws, s.chat.id, { body: 'desde la app' });
    await runWithSendOrigin({ via: 'api', key: 'key_1' }, () => sendMessage(s.ws, s.ws, s.chat.id, { body: 'desde la api' }));
    const sent = calls(spy, 'groups.message.sent');
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({ direction: 'out', sentVia: 'app', apiKeyId: null });
    expect(sent[1]).toMatchObject({ direction: 'out', sentVia: 'api', apiKeyId: 'key_1' });
  });

  it('reacciones: recibida, propia una vez aunque llegue el eco, cambiada desde el teléfono y sacada', async () => {
    const s = await setup('react');
    const spy = vi.spyOn(events, 'emitEventSoon');
    const reaction = (emoji: string, fromMe: boolean) =>
      ingestEvents(s.row, [{ type: 'reaction', chatId: JID, targetProviderMessageId: s.target, emoji, senderPhone: fromMe ? '' : ANA, senderName: fromMe ? '' : 'Ana', fromMe } as InboundEvent]);

    await reaction('👍', false);
    await reaction('👍', false); // reintento
    expect(calls(spy, 'groups.reaction.received')).toHaveLength(1);
    expect(calls(spy, 'groups.reaction.received')[0]).toMatchObject({ direction: 'in', reaction: { emoji: '👍', removed: false, by: ANA }, message: { id: s.m.id } });

    await runWithSendOrigin({ via: 'mcp', key: 'grant:g1' }, () => reactToMessage(s.ws, s.ws, s.m.id, '❤️'));
    await reaction('❤️', true); // eco del teléfono
    expect(calls(spy, 'groups.reaction.sent')).toHaveLength(1);
    expect(calls(spy, 'groups.reaction.sent')[0]).toMatchObject({ direction: 'out', sentVia: 'mcp', apiKeyId: 'grant:g1', reaction: { emoji: '❤️', fromMe: true } });

    await reaction('😂', true);
    await reactToMessage(s.ws, s.ws, s.m.id, '');
    const sent = calls(spy, 'groups.reaction.sent');
    expect(sent).toHaveLength(3);
    expect(sent[1]).toMatchObject({ sentVia: 'phone', reaction: { emoji: '😂' } });
    expect(sent[2]).toMatchObject({ sentVia: 'app', reaction: { emoji: '', removed: true } });
    expect(calls(spy, 'groups.reaction.received')).toHaveLength(1);
  });
});
