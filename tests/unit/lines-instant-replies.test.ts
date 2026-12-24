import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAiModelOverride } from '@/lib/ai';
import { getDb } from '@/lib/db';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats } from '@/lib/groups';
import { quickReplies, quickRepliesPrompt } from '@/lib/groups-ai';
import { parseQuickReplies } from '@/lib/ai-compose';
import { parseQuickReplies as inboxParse } from '@/lib/inbox/ai';
import { makeUser } from './helpers';

/** Lines: respuestas rápidas (Instant Reply) al último mensaje del cliente, como en Inbox. */

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('GROUPS_AI_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => {
  setAiModelOverride(null);
  vi.unstubAllEnvs();
});

async function setup(label: string) {
  const user = await makeUser(label);
  const n = await createNumber(user.id, user.id, { provider: 'fake' });
  await connectNumber(user.id, n.id);
  const s = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  return { user, row: (await getNumberRowById(n.id))! };
}

const msg = (chatId: string, id: string, body: string, fromMe = false, senderName = 'Ana') => ({
  type: 'message' as const,
  chatId,
  isGroup: false,
  fromMe,
  senderPhone: fromMe ? '' : '5491155550000',
  senderName: fromMe ? '' : senderName,
  providerMessageId: id,
  body,
});

function capturing(seen: { prompt: string; system: string }, options: unknown) {
  return new MockLanguageModelV4({
    modelId: 'mock-lines-quick',
    doGenerate: async (opts) => {
      seen.prompt = JSON.stringify(opts.prompt);
      return {
        content: [{ type: 'text', text: JSON.stringify({ options }) }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: { inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 5, text: 5, reasoning: undefined } },
        warnings: [],
      };
    },
  });
}

describe('Lines, respuestas rápidas: el prompt', () => {
  it('pide tres respuestas distintas al último mensaje, en el idioma del cliente, y la conversación va como datos', () => {
    const one = quickRepliesPrompt({ chatName: 'Ana', group: false, lines: ['Ana: ¿Me pasás el precio?'] });
    expect(one.instructions).toContain('three short replies');
    expect(one.instructions).toContain('the customer wrote in this chat');
    expect(one.instructions).toMatch(/language the other person writes in/);
    expect(one.prompt).toContain('<conversation>');
    expect(one.prompt).toContain('¿Me pasás el precio?');
    const group = quickRepliesPrompt({ chatName: 'Equipo', group: true, lines: ['Beto: ¿Vamos el lunes?'] });
    expect(group.instructions).toContain('someone else wrote in this WhatsApp group');
    expect(group.prompt).toContain('WhatsApp group');
  });

  it('el parser es el mismo en Lines y en Inbox', () => {
    expect(inboxParse).toBe(parseQuickReplies);
    expect(parseQuickReplies('1. Dale!\n- "¿Mañana?"\n\n• dale!\n3) No, gracias.\nOtra')).toEqual(['Dale!', '¿Mañana?', 'No, gracias.']);
  });
});

describe('Lines, respuestas rápidas: el pedido', () => {
  it('tres opciones (modelo de prueba) para un mensaje del cliente, y mide el uso', async () => {
    const { user, row } = await setup('lines-quick');
    await ingestEvents(row, [msg('5491100000061@c.us', 'Q-1', '¿Cuándo llega el presupuesto?')]);
    const chat = (await listChats(user.id, user.id)).rows[0];
    const options = await quickReplies(user.id, chat.id);
    expect(options).toHaveLength(3);
    const usage = (await getDb().prepare("SELECT COUNT(*) AS n FROM ai_usage WHERE user_id = ? AND feature = 'groups_quick_reply'").get(user.id)) as { n: number };
    expect(Number(usage.n)).toBe(1);
  });

  it('si el último mensaje es del equipo no hay nada que responder ni se llama al modelo', async () => {
    const { user, row } = await setup('lines-quick-own');
    await ingestEvents(row, [msg('5491100000062@c.us', 'Q-2', 'Hola'), msg('5491100000062@c.us', 'Q-3', 'Ya te respondo', true)]);
    const chat = (await listChats(user.id, user.id)).rows[0];
    expect(await quickReplies(user.id, chat.id)).toEqual([]);
    const usage = (await getDb().prepare("SELECT COUNT(*) AS n FROM ai_usage WHERE user_id = ? AND feature = 'groups_quick_reply'").get(user.id)) as { n: number };
    expect(Number(usage.n)).toBe(0);
  });

  it('el chat de otro workspace no existe para este', async () => {
    const a = await setup('lines-quick-a');
    const b = await setup('lines-quick-b');
    await ingestEvents(a.row, [msg('5491100000063@c.us', 'Q-4', 'secreto de A')]);
    const chatA = (await listChats(a.user.id, a.user.id)).rows[0];
    await expect(quickReplies(b.user.id, chatA.id)).rejects.toThrow('not_found');
  });

  it('manda al modelo solo este chat, sin teléfonos si están ocultos, y limpia lo que vuelve', async () => {
    vi.stubEnv('GROUPS_AI_FAKE', '');
    vi.stubEnv('AI_FREE_TOKENS_PER_MONTH', 'unlimited');
    const { user, row } = await setup('lines-quick-ctx');
    await ingestEvents(row, [msg('5491100000064@c.us', 'Q-5', 'Llamame al +54 9 11 5555-0000', false, ''), msg('5491100000065@c.us', 'Q-6', 'Mensaje de otro chat', false, 'Beto')]);
    const chat = (await listChats(user.id, user.id)).rows.find((c) => c.name !== 'Beto')!;
    const seen = { prompt: '', system: '' };
    setAiModelOverride(capturing(seen, ['1. Dale', '"¿A qué hora?"', 'dale', 'Hoy no puedo', 'Una cuarta']));
    expect(await quickReplies(user.id, chat.id, { maskPhones: true })).toEqual(['Dale', '¿A qué hora?', 'Hoy no puedo']);
    expect(seen.prompt).not.toContain('5555-0000');
    expect(seen.prompt).not.toContain('Mensaje de otro chat');
  });
});
