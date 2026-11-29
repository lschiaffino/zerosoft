/**
 * "@all" en grupos de WhatsApp (Lines e Inbox): menciona a todo el grupo. En
 * el texto queda "@all" (o "@todos"), y al servidor va la marca aparte
 * (Evolution: mentionsEveryOne; WAHA: mentions ['all']). La Cloud API no tiene
 * grupos: ahí no se ofrece ni se manda. Números y nombres inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyWaMentionPicks, cleanWaMentionPicks, serializeWaMentions, waMentionables, waMentionHits, waMentionPicks, waMentionSuggestions } from '@/lib/wa-compose-mentions';
import { MENTION_ALL, dropMentionAllToken, hasMentionAllToken, keepMentionAll, mentionAllWord, mentionSendOpts, onlyMentionAll, splitMentionAll } from '@/lib/wa-mention-all';
import { captionMentions } from '@/lib/inbox/wa-media';
import { PROVIDER_CAPS, type FetchLike } from '@/lib/groups-provider';
import { evolutionProvider, wahaProvider } from '@/lib/groups-provider-bridge';
import { fakeProvider, fakeSent, resetFakeProvider } from '@/lib/groups-provider-fake';
import { cleanMentions, connectNumber, createNumber, getNumberRowById, ingestEvents, listChats, listMessages, retryMessage, sendMessage } from '@/lib/groups';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

const A = '5490000000101';
const B = '5490000000102';
const members = [
  { phone: A, name: 'Persona Uno' },
  { phone: B, name: 'Persona Dos' },
];

describe('@all: el campo', () => {
  it('la palabra según el idioma: all en inglés, todos en español y portugués', () => {
    expect(mentionAllWord('en')).toBe('all');
    expect(mentionAllWord('es-AR')).toBe('todos');
    expect(mentionAllWord('pt-BR')).toBe('todos');
    expect(mentionAllWord(null)).toBe('all');
  });

  it('con "@" solo, Todos va primero; escribiendo, solo si su palabra empieza así y después de quien empieza igual', () => {
    const without = waMentionables(members);
    expect(without.some((p) => p.id === MENTION_ALL)).toBe(false);
    const people = waMentionables(members, undefined, 'todos');
    expect(waMentionSuggestions('', people, 50).map((p) => p.id)).toEqual([MENTION_ALL, B, A]);
    expect(waMentionSuggestions('to', people, 50).map((p) => p.id)).toEqual([MENTION_ALL]);
    expect(waMentionSuggestions('al', people, 50).map((p) => p.id)).toEqual([MENTION_ALL]);
    expect(waMentionSuggestions('uno', people, 50).map((p) => p.id)).toEqual([A]);
    // Una letra que aparece en el medio de "todos" o "all" no lo trae (ni lo deja elegido para Enter).
    const named = waMentionables([...members, { phone: '5490000000104', name: 'Diego Sosa' }, { phone: '5490000000105', name: 'Tomás' }], undefined, 'todos');
    expect(waMentionSuggestions('d', named, 50).map((p) => p.id)).not.toContain(MENTION_ALL);
    expect(waMentionSuggestions('s', named, 50)[0].id).not.toBe(MENTION_ALL);
    expect(waMentionSuggestions('to', named, 50).map((p) => p.id)).toEqual(['5490000000105', MENTION_ALL]);
    const en = waMentionables([{ phone: '5490000000106', name: 'Ana' }], undefined, 'all');
    expect(waMentionSuggestions('a', en, 50).map((p) => p.id)).toEqual(['5490000000106', MENTION_ALL]);
  });

  it('con la palabra entera, Todos primero aunque alguien empiece igual', () => {
    const en = waMentionables([{ phone: '5490000000108', name: 'Allison' }], undefined, 'all');
    expect(waMentionSuggestions('all', en, 50).map((p) => p.id)).toEqual([MENTION_ALL, '5490000000108']);
    expect(waMentionSuggestions('al', en, 50).map((p) => p.id)).toEqual(['5490000000108', MENTION_ALL]);
  });

  it('si alguien se llama "All", Todos escribe "@todos"; si las dos palabras son de personas, no se ofrece', () => {
    const one = waMentionables([{ phone: '5490000000109', name: 'All' }], new Map([['All', '5490000000109']]), 'all');
    const all = one.find((p) => p.id === MENTION_ALL)!;
    expect(all.name).toBe('todos');
    expect(serializeWaMentions('@All hola', one).mentions).toEqual(['5490000000109']);
    expect(serializeWaMentions('@todos hola', one).mentions).toEqual([MENTION_ALL]);
    const both = waMentionables(
      [
        { phone: '5490000000109', name: 'All' },
        { phone: '5490000000110', name: 'Todos' },
      ],
      undefined,
      'todos',
    );
    expect(both.some((p) => p.id === MENTION_ALL)).toBe(false);
  });

  it('en un grupo grande Todos sigue en la lista', () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ phone: `54900000${String(1000 + i)}`, name: i % 2 ? '' : `Persona ${i}` }));
    const list = waMentionSuggestions('', waMentionables(many, undefined, 'todos'), 50);
    expect(list).toHaveLength(50);
    expect(list[0].id).toBe(MENTION_ALL);
  });

  it('alguien que se llama "Todos" se menciona a sí mismo; Todos pasa a escribirse "@all"', () => {
    const clash = [{ phone: '5490000000107', name: 'Todos' }, ...members];
    const people = waMentionables(clash, new Map([['Todos', '5490000000107']]), 'todos');
    expect(people.find((p) => p.id === MENTION_ALL)?.name).toBe('all');
    expect(serializeWaMentions('@Todos hola', people)).toEqual({ body: '@5490000000107 hola', mentions: ['5490000000107'] });
    expect(serializeWaMentions('@all hola', people)).toEqual({ body: '@all hola', mentions: [MENTION_ALL] });
  });

  it('"@all" y "@todos" quedan como se escribieron, con "all" primero en la lista', () => {
    const people = waMentionables(members, undefined, 'todos');
    expect(serializeWaMentions('Hola @Persona Uno y @todos, mañana', people)).toEqual({ body: `Hola @${A} y @todos, mañana`, mentions: [MENTION_ALL, A] });
    expect(serializeWaMentions('@ALL atención', people)).toEqual({ body: '@ALL atención', mentions: [MENTION_ALL] });
    // Dentro de otra palabra o de un email no menciona.
    expect(serializeWaMentions('info@all.com y @allanamos y @todosmal', people)).toEqual({ body: 'info@all.com y @allanamos y @todosmal', mentions: [] });
    // Con la pantalla en inglés, "@todos" escrito a mano también (como en el envío a varios chats); el campo escribe "@all".
    const en = waMentionables(members, undefined, 'all');
    expect(en.find((p) => p.id === MENTION_ALL)?.name).toBe('all');
    expect(serializeWaMentions('@todos y @all', en)).toEqual({ body: '@todos y @all', mentions: [MENTION_ALL] });
    expect(waMentionHits('ping @all', en).map((h) => h.id)).toEqual([MENTION_ALL]);
    expect(waMentionHits('ping @Todos', en).map((h) => h.id)).toEqual([MENTION_ALL]);
  });

  it('el chat y el envío a varios chats reconocen lo mismo, en cada idioma', () => {
    const texts = [
      '@all', '@todos', 'Hola @Todos!', '@ALL atención', '¡@todos!', '(@all)', '\n@todos, mañana', 'ok👋@all', 'fin @todos.',
      'a@all.com', 'x.@all', '_@all', '@@all', 'x@@all', '@allá', '@allison', '@todosmal', '@all_', '@all@x', '@all1',
      '@all-hands', '@todos\u2011equipo', '@todos - mañana', '@all\u2010 sí',
      // Mayúsculas que cambian de largo o se pliegan distinto: tienen que dar lo mismo en los dos.
      'İ @all', 'İstanbul @todos', '@todoſ', '@aLL',
      // Letras de dos mitades (fuera del plano básico): siguen siendo letras de un lado y del otro.
      '@all\u{1D400}', '\u{1D400}@all', '@todos-\u{1D400}', '\u{1F44B}@all',
    ];
    for (const locale of ['en', 'es', 'pt']) {
      const people = waMentionables(members, undefined, mentionAllWord(locale));
      for (const t of texts) {
        const chat = serializeWaMentions(t, people).mentions.includes(MENTION_ALL);
        expect({ locale, t, chat }).toEqual({ locale, t, chat: hasMentionAllToken(t) });
      }
    }
    expect(hasMentionAllToken('@todoſ')).toBe(false);
    expect(hasMentionAllToken('İ @all')).toBe(true);
    // Sacar la palabra de un 1:1 saca solo lo que menciona.
    expect(dropMentionAllToken('@all hola @todoſ')).toBe('hola @todoſ');
  });

  it('un programado guarda "todos" y vuelve a mencionar a todos al salir', () => {
    const people = waMentionables(members, undefined, 'todos');
    const picks = waMentionPicks('@todos y @Persona Dos', people);
    expect(picks).toEqual([
      { phone: MENTION_ALL, label: 'todos' },
      { phone: B, label: 'Persona Dos' },
    ]);
    expect(cleanWaMentionPicks(JSON.stringify(picks))).toEqual(picks);
    // "all" sin etiqueta o cualquier otro texto no pasa.
    expect(
      cleanWaMentionPicks([
        { phone: 'all', label: '' },
        { phone: 'todos', label: 'x' },
      ]),
    ).toEqual([]);
    expect(applyWaMentionPicks('@todos y @Persona Dos', picks)).toEqual({ body: `@todos y @${B}`, mentions: [MENTION_ALL, B] });
    expect(applyWaMentionPicks('@all mañana', [{ phone: MENTION_ALL, label: 'all' }])).toEqual({ body: '@all mañana', mentions: [MENTION_ALL] });
    // Si el texto ya no dice "@all", no menciona a todos.
    expect(applyWaMentionPicks('mañana', [{ phone: MENTION_ALL, label: 'all' }])).toEqual({ body: 'mañana', mentions: [] });
  });
});

describe('@all: el servidor', () => {
  it('solo con la palabra en el texto, y solo en grupos', () => {
    expect(hasMentionAllToken('hola @all')).toBe(true);
    expect(hasMentionAllToken('@Todos!')).toBe(true);
    expect(hasMentionAllToken('a@all.com')).toBe(false);
    expect(hasMentionAllToken('@allá')).toBe(false);
    expect(keepMentionAll(['all'], 'hola @all', true)).toBe(true);
    expect(keepMentionAll(['all'], 'hola @all', false)).toBe(false);
    expect(keepMentionAll(['all'], 'hola', true)).toBe(false);
    expect(keepMentionAll('all', 'hola @all', true)).toBe(false);
    expect(cleanMentions(['all', A], `@all y @${A}`, 'group')).toEqual([MENTION_ALL, A]);
    expect(cleanMentions([A, 'all'], `@${A} y @todos`, 'group')).toEqual([MENTION_ALL, A]);
    expect(cleanMentions(['all'], 'escribí a info@all.com', 'group')).toEqual([]);
    expect(cleanMentions(['all'], 'hola @allá y @allison', 'group')).toEqual([]);
    expect(cleanMentions(['all'], '@all', 'dm')).toEqual([]);
    // Inbox: el pie de una foto, igual.
    expect(captionMentions(['all'], '@todos miren', true, 'image')).toEqual([MENTION_ALL]);
    expect(captionMentions(['all'], 'miren @todosmal', true, 'image')).toEqual([]);
    expect(captionMentions(['all'], '@todos miren', false, 'image')).toEqual([]);
    expect(captionMentions(['all'], '@todos', true, 'audio')).toEqual([]);
  });

  it('la marca va solo si el proveedor la manda (la Cloud API no)', () => {
    expect(splitMentionAll([MENTION_ALL, A])).toEqual({ all: true, ids: [A] });
    expect(mentionSendOpts([MENTION_ALL, A], PROVIDER_CAPS.evolution)).toEqual({ mentions: [A], mentionAll: true });
    expect(mentionSendOpts([MENTION_ALL], PROVIDER_CAPS.cloud)).toEqual({});
    expect(mentionSendOpts([A], PROVIDER_CAPS.waha)).toEqual({ mentions: [A] });
    expect(PROVIDER_CAPS.cloud.mentionAll).toBe(false);
    for (const k of ['waha', 'evolution', 'managed', 'fake'] as const) expect(PROVIDER_CAPS[k].mentionAll).toBe(true);
  });
});

function mockFetch() {
  const calls: Array<{ url: string; body: unknown }> = [];
  const f: FetchLike = async (url, init = {}) => {
    calls.push({ url, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
    return new Response(JSON.stringify({ id: 'X', key: { id: 'X' } }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { f, calls };
}

describe('@all: lo que sale a WhatsApp', () => {
  it('Evolution: mentionsEveryOne (texto y pie); WAHA: mentions ["all"]; en un 1:1 nunca', async () => {
    const evo = mockFetch();
    const p = evolutionProvider({ baseUrl: 'https://evo.example.com', apiKey: 'k', session: 'acme' }, { fetch: evo.f });
    await p.sendText('123@g.us', 'hola @all', { mentionAll: true });
    expect(evo.calls.at(-1)!.body).toMatchObject({ number: '123@g.us', text: 'hola @all', mentionsEveryOne: true });
    await p.sendText(`${A}@s.whatsapp.net`, 'hola @all', { mentionAll: true });
    expect(evo.calls.at(-1)!.body).not.toHaveProperty('mentionsEveryOne');
    await p.sendMedia('123@g.us', { url: 'https://files.example.com/a.jpg', mimetype: 'image/jpeg', filename: 'a.jpg', caption: '@all mirá', mentionAll: true });
    expect(evo.calls.at(-1)!.body).toMatchObject({ caption: '@all mirá', mentionsEveryOne: true });

    const waha = mockFetch();
    const w = wahaProvider({ baseUrl: 'https://waha.example.com', apiKey: 'k', session: 'acme' }, { fetch: waha.f });
    await w.sendText('123@g.us', `@all y @${A}`, { mentionAll: true, mentions: [A] });
    expect(waha.calls.at(-1)!.body).toMatchObject({ chatId: '123@g.us', mentions: ['all'] });
    await w.sendText('123@g.us', `@${A}`, { mentions: [A] });
    expect(waha.calls.at(-1)!.body).toMatchObject({ mentions: [`${A}@c.us`] });
  });

  beforeEach(() => {
    vi.stubEnv('GROUPS_FAKE', '1');
    vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
    resetFakeProvider();
  });

  it('Lines, envío a varios chats: "@all" vale en cada grupo; en un 1:1 la palabra se saca; otras menciones no pasan', async () => {
    const { createBroadcast, processBroadcasts } = await import('@/lib/groups-broadcasts');
    const user = await makeUser('wa-mention-all-bc');
    const n = await createNumber(user.id, user.id, { provider: 'fake' });
    await connectNumber(user.id, n.id);
    const st = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(n.id);
    if (st) st.connectedAt = Date.now() - 5000;
    const g1 = '120363000000000311@g.us';
    const g2 = '120363000000000312@g.us';
    fakeProvider(n.id).parseWebhook({ events: [{ type: 'fake_contacts', contacts: members.map((m) => ({ ...m, groups: [g1, g2] })) }] });
    const row = (await getNumberRowById(n.id))!;
    await ingestEvents(row, [
      { type: 'message', chatId: g1, isGroup: true, fromMe: false, senderPhone: A, senderName: 'Persona Uno', providerMessageId: 'BC-ALL-1', body: 'hola' },
      { type: 'message', chatId: g2, isGroup: true, fromMe: false, senderPhone: B, senderName: 'Persona Dos', providerMessageId: 'BC-ALL-2', body: 'hola' },
      { type: 'message', chatId: `${A}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: A, senderName: 'Persona Uno', providerMessageId: 'BC-ALL-3', body: 'hola' },
    ]);
    const chats = (await listChats(user.id, user.id)).rows;
    expect(chats).toHaveLength(3);
    const before = fakeSent(n.id).length;
    const b = await createBroadcast(user.id, user.id, {
      numberId: n.id,
      body: 'Reunión @all mañana a las 9',
      chatIds: chats.map((c) => c.id),
      // Una persona de un grupo no pasa a un envío a varios; "@all" sí.
      mentions: [{ phone: A, label: 'Persona Uno' }, { phone: MENTION_ALL, label: 'all' }],
    } as Parameters<typeof createBroadcast>[2]);
    expect(cleanWaMentionPicks((await getDb().prepare('SELECT mentions FROM groups_broadcasts WHERE id = ?').get(b.id) as { mentions: string }).mentions)).toEqual([{ phone: MENTION_ALL, label: 'all' }]);
    await processBroadcasts({ broadcastId: b.id, gapMs: 0 });
    const out = fakeSent(n.id).slice(before).filter((s) => s.kind === 'text');
    expect(out).toHaveLength(3);
    const groups = out.filter((s) => s.chatId.endsWith('@g.us'));
    expect(groups).toHaveLength(2);
    for (const g of groups) expect(g).toMatchObject({ text: 'Reunión @all mañana a las 9', mentionAll: true });
    const dm = out.find((s) => !s.chatId.endsWith('@g.us'))!;
    expect(dm.text).toBe('Reunión mañana a las 9');
    expect(dm).not.toHaveProperty('mentionAll');

    // Lo mismo en uno que se repite a varios chats: guarda solo "@all" y cada vuelta lo lleva.
    const { createRecurring, runDueRecurring } = await import('@/lib/groups-recurring');
    const r = await createRecurring(user.id, user.id, {
      numberId: n.id,
      body: 'Recordatorio @all',
      chatIds: chats.map((c) => c.id),
      rule: { freq: 'daily', interval: 1, time: '09:00' },
      timezone: 'UTC',
      mentions: [{ phone: B, label: 'Persona Dos' }, { phone: MENTION_ALL, label: 'all' }],
    } as Parameters<typeof createRecurring>[2]);
    const stored = (await getDb().prepare('SELECT mentions FROM groups_recurring WHERE id = ?').get(r.id)) as { mentions: string };
    expect(cleanWaMentionPicks(stored.mentions)).toEqual([{ phone: MENTION_ALL, label: 'all' }]);
    await getDb().prepare('UPDATE groups_recurring SET next_run_at = ? WHERE id = ?').run(new Date(Date.now() - 60_000).toISOString(), r.id);
    await runDueRecurring(new Date());
    const run = (await getDb().prepare('SELECT mentions FROM groups_broadcasts WHERE recurring_id = ?').get(r.id)) as { mentions: string } | undefined;
    expect(cleanWaMentionPicks(run?.mentions)).toEqual([{ phone: MENTION_ALL, label: 'all' }]);
  });

  it('palabra entera: "@all-hands", "@allison" o "@todos-los-días" no mencionan a todos (campo y envíos)', () => {
    for (const t of ['reunión @all-hands', 'reunión @all\u2011hands', 'hola @allison', '@todos-los-días', 'x@all', '@all_x', 'x@@all']) {
      expect(hasMentionAllToken(t)).toBe(false);
      expect(dropMentionAllToken(t)).toBe(t);
      expect(applyWaMentionPicks(t, [{ phone: MENTION_ALL, label: 'all' }]).mentions).not.toContain(MENTION_ALL);
    }
    for (const t of ['@all-', '@all.', 'hola @all, mañana', '(@todos)', '@all - hoy']) expect(hasMentionAllToken(t)).toBe(true);
    // En el campo, "@all-hands" no queda marcado como la mención de todos.
    const pool = waMentionables(members, undefined, 'all');
    expect(serializeWaMentions('reunión @all-hands', pool).mentions).toEqual([]);
    expect(serializeWaMentions('reunión @all hoy', pool).mentions).toEqual([MENTION_ALL]);
    expect(serializeWaMentions('reunión @@all hoy', pool).mentions).toEqual([]);
  });

  it('el texto sin "@all" para un 1:1: solo la palabra, el resto igual', () => {
    expect(dropMentionAllToken('Hola @all, mañana')).toBe('Hola, mañana');
    expect(dropMentionAllToken('@todos reunión')).toBe('reunión');
    expect(dropMentionAllToken('escribí a ana@all.com')).toBe('escribí a ana@all.com');
    expect(dropMentionAllToken('línea 1 @all\nlínea 2')).toBe('línea 1\nlínea 2');
    expect(dropMentionAllToken('@todos, mañana')).toBe('mañana');
    expect(dropMentionAllToken('Hola\n@all: x')).toBe('Hola\nx');
    expect(dropMentionAllToken('@todos\nReunión')).toBe('\nReunión');
    expect(dropMentionAllToken('Hola @allison')).toBe('Hola @allison');
    expect(onlyMentionAll([{ phone: A }, { phone: MENTION_ALL }, { phone: MENTION_ALL }])).toEqual([{ phone: MENTION_ALL }]);
  });

  it('Lines: manda la marca, avisa a cada participante, la guarda y la repite al reintentar', async () => {
    const user = await makeUser('wa-mention-all');
    const n = await createNumber(user.id, user.id, { provider: 'fake' });
    await connectNumber(user.id, n.id);
    const st = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(n.id);
    if (st) st.connectedAt = Date.now() - 5000;
    const gid = '120363000000000301@g.us';
    fakeProvider(n.id).parseWebhook({ events: [{ type: 'fake_contacts', contacts: members.map((m) => ({ ...m, groups: [gid] })) }] });
    const row = (await getNumberRowById(n.id))!;
    await ingestEvents(row, [{ type: 'message', chatId: gid, isGroup: true, fromMe: false, senderPhone: A, senderName: 'Persona Uno', providerMessageId: 'ALL-1', body: 'hola' }]);
    const chat = (await listChats(user.id, user.id)).rows.find((c) => c.kind === 'group')!;

    const sent = await sendMessage(user.id, user.id, chat.id, { body: 'Mañana a las 9 @todos', mentions: ['all'] });
    expect(sent.status).toBe('sent');
    const out = fakeSent(n.id)
      .filter((s) => s.kind === 'text')
      .at(-1)!;
    expect(out).toMatchObject({ text: 'Mañana a las 9 @todos', mentionAll: true });
    expect(out.mentioned).toEqual(expect.arrayContaining([`${A}@s.whatsapp.net`, `${B}@s.whatsapp.net`]));
    const saved = (await listMessages(user.id, chat.id)).find((m) => m.id === sent.id)!;
    expect(saved.body).toBe('Mañana a las 9 @todos');
    expect(saved.meta).toMatchObject({ mentions: [MENTION_ALL] });

    await getDb().prepare("UPDATE groups_messages SET status = 'failed' WHERE id = ?").run(sent.id);
    await retryMessage(user.id, user.id, sent.id);
    expect(
      fakeSent(n.id)
        .filter((s) => s.kind === 'text')
        .at(-1),
    ).toMatchObject({ mentionAll: true });

    // Sin la palabra en el texto, "all" no pasa: nadie recibe la marca.
    await sendMessage(user.id, user.id, chat.id, { body: '@allison sin marca', mentions: ['all'] });
    expect(
      fakeSent(n.id)
        .filter((s) => s.kind === 'text')
        .at(-1),
    ).not.toHaveProperty('mentionAll');
  });
});
