/**
 * Lines: la búsqueda de la bandeja lista cada mensaje que coincide, no un solo fragmento por chat
 * (lib/lines-search-hits.ts y `matches` en lib/groups.ts). Nombres, teléfonos y textos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, groupSearchHits, ingestEvents, listChats, SEARCH_HITS_PER_CHAT, type NumberRow } from '@/lib/groups';
import { systemViewer } from '@/lib/groups-access';
import type { InboundEvent } from '@/lib/groups-provider';
import { highlightParts, searchWords } from '@/lib/lines-search-hits';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => vi.unstubAllEnvs());

let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;
const at = (min: number) => new Date(Date.UTC(2026, 10, 18, 10, min)).toISOString();

function msg(chatId: string, body: string, min: number, over: Partial<Extract<InboundEvent, { type: 'message' }>> = {}): InboundEvent {
  const group = chatId.endsWith('@g.us');
  return {
    type: 'message',
    chatId,
    isGroup: group,
    ...(group ? { chatName: 'Obra Norte' } : {}),
    fromMe: false,
    senderPhone: group ? '5491177770001' : chatId.replace(/@.*/, ''),
    senderName: 'Lucía Prueba',
    providerMessageId: `sh-${uniq()}`,
    body,
    timestamp: at(min),
    ...over,
  };
}

async function setup(label: string): Promise<{ ws: string; number: NumberRow }> {
  const u = await makeUser(label);
  const n = await createNumber(u.id, u.id, { provider: 'fake' });
  await connectNumber(u.id, n.id);
  return { ws: u.id, number: (await getNumberRowById(n.id))! };
}

describe('searchWords y highlightParts', () => {
  it('las palabras de la búsqueda son letras y números, como mucho 8', () => {
    expect(searchWords('  fact-ura, 4821 ')).toEqual(['fact', 'ura', '4821']);
    expect(searchWords('a b c d e f g h i j')).toHaveLength(8);
    expect(searchWords(' ¿? ')).toEqual([]);
  });

  it('marca cada palabra al comienzo de una palabra, sin mayúsculas ni tildes', () => {
    expect(highlightParts('Te paso la Factura y la prefactura', 'fact')).toEqual([
      { text: 'Te paso la ', hit: false },
      { text: 'Fact', hit: true },
      { text: 'ura y la prefactura', hit: false },
    ]);
    expect(highlightParts('La instalación del jueves', 'instalacion jueves').filter((p) => p.hit).map((p) => p.text)).toEqual(['instalación', 'jueves']);
  });

  it('sin palabras o sin coincidencias, el texto entero sin marcar', () => {
    expect(highlightParts('hola', '')).toEqual([{ text: 'hola', hit: false }]);
    expect(highlightParts('hola', 'chau')).toEqual([{ text: 'hola', hit: false }]);
    expect(highlightParts('', 'hola')).toEqual([]);
  });

  it('dos palabras que se pisan dan un solo tramo', () => {
    expect(highlightParts('presupuesto', 'pre presu')).toEqual([
      { text: 'presu', hit: true },
      { text: 'puesto', hit: false },
    ]);
  });
});

describe('groupSearchHits', () => {
  it('por chat: el texto más nuevo y hasta el tope de mensajes, sin los borrados', () => {
    const rows = Array.from({ length: 8 }, (_, i) => ({ id: `m${i}`, chat_id: 'a', body: `texto ${i}`, created_at: at(i), direction: 'in', sender_name: 'Lucía', deleted_at: i === 7 ? at(9) : null }));
    const out = groupSearchHits(rows);
    const a = out.get('a')!;
    // El fragmento de la fila sigue siendo el del mensaje más nuevo, aunque esté borrado (como antes).
    expect(a.body).toBe('texto 7');
    expect(a.hits).toHaveLength(SEARCH_HITS_PER_CHAT);
    expect(a.hits.map((h) => h.id)).toEqual(['m6', 'm5', 'm4', 'm3', 'm2']);
  });
});

describe('listChats con búsqueda', () => {
  it('cada chat trae sus mensajes encontrados, con quién lo mandó en un grupo', async () => {
    const { ws, number } = await setup('lines-sh-a');
    const word = `cotiz${uniq()}`;
    const dm = '5491100007101@s.whatsapp.net';
    const group = '120363000000007102@g.us';
    await ingestEvents(number, [
      msg(dm, `va la ${word} de marzo`, 1),
      msg(dm, 'otra cosa', 2),
      msg(dm, `la ${word} corregida`, 3, { fromMe: true }),
      msg(group, `¿llegó la ${word}?`, 4),
    ]);
    const { rows } = await listChats(ws, ws, { q: word, limit: 50 });
    const byName = new Map(rows.map((r) => [r.kind, r]));
    expect(byName.get('dm')!.matches!.map((m) => [m.text, m.out, m.sender])).toEqual([
      [`la ${word} corregida`, true, ''],
      [`va la ${word} de marzo`, false, ''],
    ]);
    expect(byName.get('group')!.matches!.map((m) => [m.text, m.out, m.sender])).toEqual([[`¿llegó la ${word}?`, false, 'Lucía Prueba']]);
    // El fragmento de la fila (el más nuevo) sigue estando.
    expect(byName.get('dm')!.match).toBe(`la ${word} corregida`);
  });

  it('sin búsqueda no viaja nada de esto', async () => {
    const { ws, number } = await setup('lines-sh-b');
    await ingestEvents(number, [msg('5491100007103@s.whatsapp.net', 'hola', 1)]);
    const { rows } = await listChats(ws, ws, { limit: 50 });
    expect(rows[0].matches).toBeUndefined();
  });

  it('a quien no ve los teléfonos, el texto encontrado le llega sin ellos', async () => {
    const { ws, number } = await setup('lines-sh-c');
    const word = `turno${uniq()}`;
    await ingestEvents(number, [msg('5491100007104@s.whatsapp.net', `${word}: llamar al +54 9 11 5555-0142`, 1)]);
    const open = await listChats(ws, ws, { q: word, limit: 50 });
    expect(open.rows[0].matches![0].text).toContain('5555-0142');
    const masked = await listChats(ws, ws, { q: word, limit: 50, viewer: { ...systemViewer(ws), role: 'member', mask: true } });
    expect(masked.rows[0].matches![0].text).not.toContain('5555-0142');
    expect(masked.rows[0].matches![0].text).toContain(word);
  });

  it('los mensajes de otro workspace no aparecen', async () => {
    const a = await setup('lines-sh-d1');
    const b = await setup('lines-sh-d2');
    const word = `remito${uniq()}`;
    await ingestEvents(a.number, [msg('5491100007105@s.whatsapp.net', `el ${word} firmado`, 1)]);
    await ingestEvents(b.number, [msg('5491100007106@s.whatsapp.net', 'hola', 1)]);
    expect((await listChats(b.ws, b.ws, { q: word, limit: 50 })).rows).toEqual([]);
    expect((await listChats(a.ws, a.ws, { q: word, limit: 50 })).rows[0].matches).toHaveLength(1);
  });
});
