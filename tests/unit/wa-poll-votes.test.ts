/**
 * Lines e Inbox: votar en encuestas de WhatsApp desde la app, con los votos en
 * vivo. Lo que mandan WAHA (poll.vote) y Evolution (MESSAGES_UPSERT con
 * pollUpdateMessage y MESSAGES_UPDATE con pollUpdates), cómo se guardan (un
 * voto por persona, el último gana, varias opciones si la encuesta deja, el
 * eco del voto propio sin contar dos veces), los conteos, mandar el voto
 * (proveedor falso y WAHA con fetch simulado) y qué líneas pueden votar.
 * Payloads escritos a mano; teléfonos inventados (54900…), nada sale a WhatsApp.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { SEND_RATE, connectNumber, createNumber, getNumberRowById, ingestEvents, listChats, listMessages, sendMessage, type NumberRow } from '@/lib/groups';
import { PROVIDER_CAPS, type FetchLike, type InboundEvent } from '@/lib/groups-provider';
import { evolutionProvider, parseEvolutionWebhook, parseWahaWebhook, wahaProvider } from '@/lib/groups-provider-bridge';
import { fakeSent, resetFakeProvider } from '@/lib/groups-provider-fake';
import { POLL_ME, POLL_PENDING_MS, normalizePoll, pollVoterKey, pollWithVotes, toggleVote, withMyVote } from '@/lib/groups-polls';
import { castOwnVote, confirmOwnVote, storeIncomingVote, undoOwnVote } from '@/lib/wa-poll-votes';
import migration from '@/lib/schema/migration-files/20261129_0311_wa_poll_votes';
import { getClient } from '@/lib/db';
import { ingestLinesVote, voteOnPoll } from '@/lib/groups-poll-votes';
import { listMessages as listInboxMessages, listThreads, type AccountRow } from '@/lib/inbox/core';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { inboxCanVote, ingestInboxVote, voteOnInboxPoll } from '@/lib/inbox/wa-polls';
import { sendWaCard } from '@/lib/inbox/wa-actions';
import { rememberContacts } from '@/lib/wa-contacts';
import { makeUser } from './helpers';
import { recording, scansOf } from './read-probe';

// Como en un request: lo que va en after() (el evento groups.poll.voted) corre cuando la respuesta ya salió.
const deferred = vi.hoisted(() => [] as Array<() => Promise<unknown>>);
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (job: (() => unknown) | Promise<unknown>) => {
    deferred.push(() => Promise.resolve(typeof job === 'function' ? job() : job).catch(() => null));
  },
}));

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(async () => {
  while (deferred.length) for (const job of deferred.splice(0)) await job();
  vi.unstubAllEnvs();
});

const LINE_PHONE = '5490000000100';
const ANA = '5490000000101';
const BEA = '5490000000102';
const GROUP = '120363000000000901@g.us';

const pollOf = (multi = false) => normalizePoll({ question: '¿Qué día?', options: ['Lunes', 'Martes', 'Miércoles'], multi });

// ---------------------------------------------------------------------------
// Webhooks
// ---------------------------------------------------------------------------

describe('votos que llegan por webhook', () => {
  it('WAHA poll.vote: quien votó en un grupo, por teléfono o por lid, y el voto propio', () => {
    const base = { id: 'true_120363000000000901@g.us_3EB0POLL', to: GROUP, from: `${LINE_PHONE}@c.us`, fromMe: true };
    const other = parseWahaWebhook({
      event: 'poll.vote',
      session: 'default',
      payload: {
        vote: { id: 'false_x', from: GROUP, to: `${LINE_PHONE}@c.us`, fromMe: false, participant: `${ANA}@c.us`, selectedOptions: ['Martes'], timestamp: 1764380000, _data: { notifyName: 'Ana Prueba' } },
        poll: base,
      },
    });
    expect(other).toEqual([{ type: 'poll_vote', chatId: GROUP, pollProviderMessageId: base.id, voterPhone: ANA, voterName: 'Ana Prueba', options: ['Martes'] }]);
    const lid = parseWahaWebhook({ event: 'poll.vote', payload: { vote: { from: GROUP, fromMe: false, participant: '900000000000001@lid', selectedOptions: ['Lunes'] }, poll: base } });
    expect(lid[0]).toMatchObject({ voterPhone: '', voterLid: '900000000000001', options: ['Lunes'] });
    // El propio (desde el teléfono, o el eco de sendPollVote) también llega: como el de la cuenta.
    const mine = parseWahaWebhook({ event: 'poll.vote', payload: { vote: { from: `${LINE_PHONE}@c.us`, to: GROUP, fromMe: true, selectedOptions: ['Miércoles'] }, poll: base } });
    expect(mine).toEqual([{ type: 'poll_vote', chatId: GROUP, pollProviderMessageId: base.id, voterPhone: '', voterName: '', fromMe: true, options: ['Miércoles'] }]);
    // Una encuesta que llegó de otro en un 1:1: el chat es quien la mandó.
    const dm = parseWahaWebhook({ event: 'poll.vote', payload: { vote: { from: `${BEA}@c.us`, fromMe: false, selectedOptions: [] }, poll: { id: 'false_b', from: `${BEA}@c.us`, to: `${LINE_PHONE}@c.us`, fromMe: false } } });
    expect(dm[0]).toMatchObject({ chatId: `${BEA}@c.us`, voterPhone: BEA, options: [] });
    expect(parseWahaWebhook({ event: 'poll.vote', payload: { vote: {}, poll: {} } })).toEqual([]);
  });

  it('Evolution MESSAGES_UPSERT con pollUpdateMessage: el voto descifrado, el propio y uno sin descifrar', () => {
    const upsert = (key: Record<string, unknown>, vote: Record<string, unknown> | undefined, pushName = 'Ana Prueba') => ({
      event: 'messages.upsert',
      instance: 'zs-test',
      data: {
        key: { remoteJid: GROUP, id: '3EB0VOTE', ...key },
        pushName,
        messageType: 'pollUpdateMessage',
        message: { pollUpdateMessage: { pollCreationMessageKey: { remoteJid: GROUP, fromMe: true, id: '3EB0POLL' }, ...(vote ? { vote } : {}) } },
        pollUpdates: [{ name: 'Martes', voters: [`${ANA}@s.whatsapp.net`] }],
        messageTimestamp: 1764380000,
      },
    });
    // Grupo por lid: el teléfono viene en participantAlt (Baileys 7); el lid queda para la libreta.
    const ev = parseEvolutionWebhook(upsert({ fromMe: false, participant: '900000000000001@lid', participantAlt: `${ANA}@s.whatsapp.net` }, { selectedOptions: ['Martes'] }));
    expect(ev).toEqual([{ type: 'poll_vote', chatId: GROUP, pollProviderMessageId: '3EB0POLL', voterPhone: ANA, voterName: 'Ana Prueba', voterLid: '900000000000001', options: ['Martes'] }]);
    const mine = parseEvolutionWebhook(upsert({ fromMe: true }, { selectedOptions: ['Lunes', 'Martes'] }, ''));
    expect(mine).toEqual([{ type: 'poll_vote', chatId: GROUP, pollProviderMessageId: '3EB0POLL', voterPhone: '', voterName: '', fromMe: true, options: ['Lunes', 'Martes'] }]);
    // Sin la lista de opciones (no lo pudo descifrar, quedó el encPayload): no es un voto.
    expect(parseEvolutionWebhook(upsert({ fromMe: false, participant: `${ANA}@s.whatsapp.net` }, { encPayload: 'xx', encIv: 'yy' }))).toEqual([]);
  });

  it('Evolution MESSAGES_UPDATE con pollUpdates: un voto por persona, el lid aparte y sin jid no cuenta', () => {
    const evs = parseEvolutionWebhook({
      event: 'messages.update',
      data: {
        keyId: '3EB0POLL',
        remoteJid: GROUP,
        fromMe: true,
        status: 'SERVER_ACK',
        pollUpdates: [
          { name: 'Lunes', voters: [`${ANA}@s.whatsapp.net`] },
          { name: 'Martes', voters: [`${ANA}@s.whatsapp.net`, '900000000000002@lid'] },
          { name: 'Miércoles', voters: [''] },
        ],
      },
    }).filter((e) => e.type === 'poll_vote');
    expect(evs).toEqual([
      { type: 'poll_vote', chatId: GROUP, pollProviderMessageId: '3EB0POLL', voterPhone: ANA, voterName: '', options: ['Lunes', 'Martes'] },
      { type: 'poll_vote', chatId: GROUP, pollProviderMessageId: '3EB0POLL', voterPhone: '', voterName: '', voterLid: '900000000000002', options: ['Martes'] },
    ]);
  });
});

// ---------------------------------------------------------------------------
// Puro: conteos, el voto provisorio, tocar una opción, de quién es el voto
// ---------------------------------------------------------------------------

describe('conteos y voto propio (puro)', () => {
  const rows = (list: Array<[string, string[], number?, string?]>) =>
    list.map(([voter, options, pending, name], i) => ({ voter, voter_name: name ?? '', options: JSON.stringify(options), pending: pending ?? 0, updated_at: `2026-11-29T03:0${i}:00.000Z` }));

  it('cuenta un voto por persona, ignora opciones ajenas y lo vacío, y dice quién votó', () => {
    const now = Date.parse('2026-11-29T03:03:00.000Z');
    const dto = pollWithVotes(pollOf(), rows([[ANA, ['Martes'], 0, 'Ana Prueba'], [BEA, ['Lunes', 'Martes']], [POLL_ME, ['Martes'], 1], ['5490000000103', []], ['5490000000104', ['Otro']]]), new Map([[BEA, 'Bea Libreta']]), now);
    expect(dto.voters).toBe(3);
    // Sin varias respuestas, cuenta la primera de cada persona.
    expect(dto.results).toEqual([
      { option: 'Lunes', votes: 1 },
      { option: 'Martes', votes: 2 },
      { option: 'Miércoles', votes: 0 },
    ]);
    expect(dto.mine).toEqual(['Martes']);
    // El más nuevo primero; el propio sin teléfono y pendiente; el nombre de la libreta para quien no tenía.
    expect(dto.votes?.map((v) => [v.me ? 'me' : v.phone, v.name, v.pending ?? false])).toEqual([
      ['me', '', true],
      [BEA, 'Bea Libreta', false],
      [ANA, 'Ana Prueba', false],
    ]);
    // Sin eco pasado el tiempo de espera (un motor que no avisa el voto propio): ya no se muestra "esperando".
    expect(pollWithVotes(pollOf(), rows([[POLL_ME, ['Martes'], 1]]), new Map(), now + POLL_PENDING_MS).votes?.[0].pending).toBeUndefined();
    const multi = pollWithVotes(pollOf(true), rows([[BEA, ['Lunes', 'Martes']]]));
    expect(multi.results.map((r) => r.votes)).toEqual([1, 1, 0]);
    expect(multi.voters).toBe(1);
  });

  it('el voto provisorio reemplaza al propio sin contar dos veces', () => {
    const dto = pollWithVotes(pollOf(), rows([[ANA, ['Martes']], [POLL_ME, ['Lunes']]]));
    const next = withMyVote(dto, ['Martes']);
    expect(next.results.map((r) => r.votes)).toEqual([0, 2, 0]);
    expect(next.voters).toBe(2);
    expect(next.mine).toEqual(['Martes']);
    expect(next.votes?.find((v) => v.me)).toMatchObject({ pending: true, options: ['Martes'] });
    // Sacar el voto.
    expect(withMyVote(dto, []).voters).toBe(1);
    // Una encuesta sin la lista de votos (de antes): solo corrige lo propio sobre los conteos.
    const bare = { ...pollOf(), results: [{ option: 'Lunes', votes: 3 }, { option: 'Martes', votes: 1 }, { option: 'Miércoles', votes: 0 }], voters: 4, mine: ['Lunes'] };
    expect(withMyVote(bare, ['Martes'])).toMatchObject({ voters: 4, mine: ['Martes'], results: [{ votes: 2 }, { votes: 2 }, { votes: 0 }] });
  });

  it('tocar una opción: con una sola respuesta cambia o saca; con varias, suma o saca', () => {
    expect(toggleVote(pollOf(), [], 'Lunes')).toEqual(['Lunes']);
    expect(toggleVote(pollOf(), ['Lunes'], 'Martes')).toEqual(['Martes']);
    expect(toggleVote(pollOf(), ['Martes'], 'Martes')).toEqual([]);
    expect(toggleVote(pollOf(true), ['Martes'], 'Lunes')).toEqual(['Lunes', 'Martes']);
    expect(toggleVote(pollOf(true), ['Lunes', 'Martes'], 'Lunes')).toEqual(['Martes']);
    expect(toggleVote(pollOf(), ['Lunes'], 'Otro')).toEqual(['Lunes']);
  });

  it('de quién es un voto: la cuenta, el teléfono, el lid o nadie', () => {
    expect(pollVoterKey({ fromMe: true, voterPhone: ANA }, LINE_PHONE)).toBe(POLL_ME);
    expect(pollVoterKey({ voterPhone: LINE_PHONE }, LINE_PHONE)).toBe(POLL_ME);
    expect(pollVoterKey({ voterPhone: ANA }, LINE_PHONE)).toBe(ANA);
    expect(pollVoterKey({ voterPhone: '', voterLid: '900000000000001' }, LINE_PHONE, ANA)).toBe(ANA);
    expect(pollVoterKey({ voterPhone: '', voterLid: '900000000000001' }, LINE_PHONE)).toBe('900000000000001@lid');
    expect(pollVoterKey({ voterPhone: '' }, LINE_PHONE)).toBe('');
  });
});

// ---------------------------------------------------------------------------
// Lines: guardar, contar y votar
// ---------------------------------------------------------------------------

const fakeState = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(id);

async function linesPoll(label: string, multi = false): Promise<{ ws: string; row: NumberRow; chatId: string; messageId: string; pid: string }> {
  const user = await makeUser(label);
  const n = await createNumber(user.id, user.id, { provider: 'fake' });
  await connectNumber(user.id, n.id);
  const s = fakeState(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected', phone = ? WHERE id = ?").run(LINE_PHONE, n.id);
  const row = (await getNumberRowById(n.id))!;
  await ingestEvents(row, [{ type: 'message', chatId: GROUP, isGroup: true, chatName: `Grupo ${label}`, fromMe: false, senderPhone: ANA, senderName: 'Ana Prueba', providerMessageId: `m-${label}`, body: 'hola' }]);
  const chat = (await listChats(user.id, user.id)).rows.find((c) => c.name === `Grupo ${label}`)!;
  const sent = await sendMessage(user.id, user.id, chat.id, { body: '', poll: pollOf(multi) });
  const pid = ((await getDb().prepare('SELECT provider_message_id FROM groups_messages WHERE id = ?').get(sent.id)) as { provider_message_id: string }).provider_message_id;
  return { ws: user.id, row, chatId: chat.id, messageId: sent.id, pid };
}

const vote = (pid: string, over: Partial<Extract<InboundEvent, { type: 'poll_vote' }>>): InboundEvent => ({ type: 'poll_vote', chatId: GROUP, pollProviderMessageId: pid, voterPhone: ANA, voterName: 'Ana Prueba', options: ['Lunes'], ...over });

async function linesDto(ws: string, chatId: string, id: string) {
  return (await listMessages(ws, chatId)).find((m) => m.id === id)!.poll!;
}

describe('Lines: votos guardados', () => {
  it('el último voto de cada persona reemplaza al anterior y el repetido no cuenta', async () => {
    const p = await linesPoll('lpv-replace');
    const r1 = await ingestEvents(p.row, [vote(p.pid, {}), vote(p.pid, { voterPhone: BEA, voterName: 'Bea', options: ['Martes'] })]);
    expect(r1.ignored).toBe(0);
    const r2 = await ingestEvents(p.row, [vote(p.pid, { options: ['Martes'] }), vote(p.pid, { options: ['Martes'] })]);
    expect(r2.duplicates).toBe(1);
    const dto = await linesDto(p.ws, p.chatId, p.messageId);
    expect(dto).toMatchObject({ voters: 2, mine: [], results: [{ option: 'Lunes', votes: 0 }, { option: 'Martes', votes: 2 }, { option: 'Miércoles', votes: 0 }] });
    expect(dto.votes?.map((v) => v.name).sort()).toEqual(['Ana Prueba', 'Bea']);
    // Sacar el voto: deja de contar.
    await ingestEvents(p.row, [vote(p.pid, { voterPhone: BEA, options: [] })]);
    expect((await linesDto(p.ws, p.chatId, p.messageId)).voters).toBe(1);
    // De una encuesta que no es de esta línea: se ignora.
    expect((await ingestEvents(p.row, [vote('otra-encuesta', {})])).ignored).toBe(1);
  });

  it('varias respuestas si la encuesta deja; si no, solo la primera', async () => {
    const multi = await linesPoll('lpv-multi', true);
    await ingestEvents(multi.row, [vote(multi.pid, { options: ['Lunes', 'Miércoles'] })]);
    expect((await linesDto(multi.ws, multi.chatId, multi.messageId)).results.map((r) => r.votes)).toEqual([1, 0, 1]);
    const single = await linesPoll('lpv-single');
    await ingestEvents(single.row, [vote(single.pid, { options: ['Lunes', 'Miércoles'] })]);
    expect((await linesDto(single.ws, single.chatId, single.messageId)).results.map((r) => r.votes)).toEqual([1, 0, 0]);
  });

  it('el mismo voto por lid y por teléfono es una sola persona', async () => {
    const p = await linesPoll('lpv-lid');
    // Primero llega por lid (el agregado de Evolution), sin par en la libreta.
    await ingestEvents(p.row, [vote(p.pid, { voterPhone: '', voterName: '', voterLid: '900000000000001', options: ['Martes'] })]);
    expect((await linesDto(p.ws, p.chatId, p.messageId)).voters).toBe(1);
    // Después el upsert, con teléfono y lid: la fila del lid se va.
    await ingestEvents(p.row, [vote(p.pid, { voterLid: '900000000000001', options: ['Martes'] })]);
    const dto = await linesDto(p.ws, p.chatId, p.messageId);
    expect(dto.voters).toBe(1);
    expect(dto.votes?.[0]).toMatchObject({ phone: ANA, options: ['Martes'] });
    // Con el par en la libreta, un voto solo por lid cae en la fila del teléfono.
    await rememberContacts({ app: 'lines', accountId: p.row.id, userId: p.ws }, [{ phone: BEA, lid: '900000000000002', push: 'Bea' }]);
    await ingestEvents(p.row, [vote(p.pid, { voterPhone: BEA, voterName: 'Bea', options: ['Lunes'] }), vote(p.pid, { voterPhone: '', voterName: '', voterLid: '900000000000002', options: ['Miércoles'] })]);
    const after = await linesDto(p.ws, p.chatId, p.messageId);
    expect(after.voters).toBe(2);
    expect(after.votes?.find((v) => v.phone === BEA)?.options).toEqual(['Miércoles']);
  });

  it('votar desde la app: se ve enseguida, sale por el proveedor y el eco lo confirma sin contar dos veces', async () => {
    const p = await linesPoll('lpv-vote');
    await ingestEvents(p.row, [vote(p.pid, { options: ['Martes'] })]);
    const dto = await voteOnPoll(p.ws, p.ws, p.messageId, ['Lunes']);
    expect(dto.poll).toMatchObject({ voters: 2, mine: ['Lunes'] });
    expect(dto.poll?.votes?.find((v) => v.me)).toMatchObject({ pending: true });
    expect(fakeSent(p.row.id).at(-1)).toMatchObject({ kind: 'vote', chatId: GROUP, vote: { pollId: p.pid, options: ['Lunes'] } });
    // El eco (fromMe) y el mismo voto con el teléfono de la línea: la misma fila, ya confirmada.
    const echo = await ingestEvents(p.row, [vote(p.pid, { fromMe: true, voterPhone: '', voterName: '', options: ['Lunes'] }), vote(p.pid, { voterPhone: LINE_PHONE, voterName: '', options: ['Lunes'] })]);
    expect(echo.duplicates).toBe(2);
    let now = await linesDto(p.ws, p.chatId, p.messageId);
    expect(now).toMatchObject({ voters: 2, mine: ['Lunes'], results: [{ votes: 1 }, { votes: 1 }, { votes: 0 }] });
    expect(now.votes?.find((v) => v.me)?.pending).toBeUndefined();
    // En el teléfono cambió el voto: el eco lo cambia.
    await ingestEvents(p.row, [vote(p.pid, { fromMe: true, voterPhone: '', options: ['Martes'] })]);
    now = await linesDto(p.ws, p.chatId, p.messageId);
    expect(now).toMatchObject({ voters: 2, mine: ['Martes'] });
    // Sacar el voto propio desde la app.
    expect((await voteOnPoll(p.ws, p.ws, p.messageId, [])).poll).toMatchObject({ voters: 1, mine: [] });
    // Una opción que no es de la encuesta.
    await expect(voteOnPoll(p.ws, p.ws, p.messageId, ['Otro'])).rejects.toMatchObject({ code: 'invalid_poll' });
  });

  it('si el proveedor no lo manda, el voto vuelve a lo que era (también si no había voto)', async () => {
    const p = await linesPoll('lpv-fail');
    const realPid = p.pid;
    await getDb().prepare('UPDATE groups_messages SET provider_message_id = ? WHERE id = ?').run(`novote-${realPid}`, p.messageId);
    await expect(voteOnPoll(p.ws, p.ws, p.messageId, ['Lunes'])).rejects.toMatchObject({ code: 'poll_vote_unsupported' });
    expect(await getDb().prepare("SELECT 1 FROM groups_poll_votes WHERE message_id = ? AND voter = 'me'").get(p.messageId)).toBeUndefined();
    await getDb().prepare('UPDATE groups_messages SET provider_message_id = ? WHERE id = ?').run(realPid, p.messageId);
    await voteOnPoll(p.ws, p.ws, p.messageId, ['Martes']);
    // Una encuesta cuyo id hace fallar al falso como un motor de WAHA sin sendPollVote (501).
    await getDb().prepare('UPDATE groups_messages SET provider_message_id = ? WHERE id = ?').run(`novote-${p.pid}`, p.messageId);
    await expect(voteOnPoll(p.ws, p.ws, p.messageId, ['Lunes'])).rejects.toMatchObject({ code: 'poll_vote_unsupported' });
    expect(await linesDto(p.ws, p.chatId, p.messageId)).toMatchObject({ voters: 1, mine: ['Martes'] });
  });

  it('el mismo voto otra vez no sale de nuevo por el proveedor', async () => {
    const p = await linesPoll('lpv-same');
    await voteOnPoll(p.ws, p.ws, p.messageId, ['Lunes']);
    await voteOnPoll(p.ws, p.ws, p.messageId, ['Lunes']);
    expect(fakeSent(p.row.id).filter((x) => x.kind === 'vote')).toHaveLength(1);
  });

  it('el eco de un voto anterior no pisa al pendiente; pasado el tiempo de espera, el teléfono manda', async () => {
    const p = await linesPoll('lpv-stale');
    await voteOnPoll(p.ws, p.ws, p.messageId, ['Lunes']);
    await voteOnPoll(p.ws, p.ws, p.messageId, ['Martes']);
    // Llega tarde el eco del primero: no cambia nada.
    const stale = await ingestEvents(p.row, [vote(p.pid, { fromMe: true, voterPhone: '', voterName: '', options: ['Lunes'] })]);
    expect(stale.duplicates).toBe(1);
    expect(await linesDto(p.ws, p.chatId, p.messageId)).toMatchObject({ mine: ['Martes'] });
    // El del segundo confirma.
    await ingestEvents(p.row, [vote(p.pid, { fromMe: true, voterPhone: '', voterName: '', options: ['Martes'] })]);
    expect((await linesDto(p.ws, p.chatId, p.messageId)).votes?.find((v) => v.me)?.pending).toBeUndefined();
    // Un voto pendiente viejo (sin eco): lo que se vota en el teléfono lo reemplaza.
    await voteOnPoll(p.ws, p.ws, p.messageId, ['Miércoles']);
    await getDb().prepare("UPDATE groups_poll_votes SET updated_at = ? WHERE message_id = ? AND voter = 'me'").run(new Date(Date.now() - POLL_PENDING_MS - 1000).toISOString(), p.messageId);
    await ingestEvents(p.row, [vote(p.pid, { fromMe: true, voterPhone: '', voterName: '', options: ['Lunes'] })]);
    expect(await linesDto(p.ws, p.chatId, p.messageId)).toMatchObject({ mine: ['Lunes'] });
  });

  it('deshacer un voto que falló no toca el que otra persona mandó mientras tanto; dos entregas a la vez cuentan una', async () => {
    const p = await linesPoll('lpv-race');
    const a = await castOwnVote('groups_poll_votes', p.messageId, ['Lunes'], p.ws, '2026-11-29T03:00:00.000Z');
    await castOwnVote('groups_poll_votes', p.messageId, ['Martes'], p.ws, '2026-11-29T03:00:01.000Z');
    await undoOwnVote('groups_poll_votes', p.messageId, a);
    expect(await getDb().prepare("SELECT options FROM groups_poll_votes WHERE message_id = ? AND voter = 'me'").get(p.messageId)).toEqual({ options: '["Martes"]' });
    const both = await Promise.all([storeIncomingVote('groups_poll_votes', p.messageId, BEA, 'Bea', ['Lunes']), storeIncomingVote('groups_poll_votes', p.messageId, BEA, 'Bea', ['Lunes'])]);
    expect(both.sort()).toEqual(['new', 'same']);
  });

  it('primero con teléfono y lid, después solo por lid: la misma persona', async () => {
    const p = await linesPoll('lpv-lid2');
    await ingestEvents(p.row, [vote(p.pid, { voterLid: '900000000000003', options: ['Lunes'] })]);
    await ingestEvents(p.row, [vote(p.pid, { voterPhone: '', voterName: '', voterLid: '900000000000003', options: ['Martes'] })]);
    const dto = await linesDto(p.ws, p.chatId, p.messageId);
    expect(dto.voters).toBe(1);
    expect(dto.votes?.[0]).toMatchObject({ phone: ANA, options: ['Martes'] });
  });

  it('la migración pasa a voto propio el que la línea tenía guardado con su teléfono (corre dos veces sin romper)', async () => {
    const p = await linesPoll('lpv-mig');
    await getDb().prepare("INSERT INTO groups_poll_votes (message_id, voter, voter_name, options, updated_at) VALUES (?, ?, '', '[\"Lunes\"]', ?)").run(p.messageId, LINE_PHONE, new Date().toISOString());
    await migration.up(getClient());
    await migration.up(getClient());
    const rows = await getDb().prepare('SELECT voter FROM groups_poll_votes WHERE message_id = ?').all(p.messageId);
    expect(rows).toEqual([{ voter: 'me' }]);
  });

  it('un voto cuenta en el tope de envíos de la línea y, lleno, no sale', async () => {
    vi.stubEnv('RATE_LIMIT_DISABLED', 'false');
    const p = await linesPoll('lpv-gate');
    // La ventana de ahora y la próxima, a un envío del tope (si el minuto cambia en el medio, da igual).
    const key = `groups-send:${p.row.id}`;
    const windows = [0, 60_000].map((d) => Math.floor((Date.now() + d) / 60_000) * 60_000);
    const fill = async (count: number) => {
      for (const w of windows) {
        await getDb()
          .prepare('INSERT INTO rate_limits (key, window_start, count, expires_at) VALUES (?, ?, ?, ?) ON CONFLICT (key, window_start) DO UPDATE SET count = excluded.count')
          .run(key, w, count, w + 120_000);
      }
    };
    const used = async () => ((await getDb().prepare('SELECT MAX(count) AS n FROM rate_limits WHERE key = ?').get(key)) as { n: number }).n;
    await fill(SEND_RATE.limit - 1);
    await voteOnPoll(p.ws, p.ws, p.messageId, ['Lunes']);
    expect(await used()).toBe(SEND_RATE.limit);
    await fill(SEND_RATE.limit);
    await expect(voteOnPoll(p.ws, p.ws, p.messageId, ['Martes'])).rejects.toMatchObject({ code: 'send_rate_limited', status: 429 });
    // No quedó guardado ni salió: el voto sigue siendo el anterior.
    expect(await linesDto(p.ws, p.chatId, p.messageId)).toMatchObject({ mine: ['Lunes'] });
    expect(fakeSent(p.row.id).filter((x) => x.kind === 'vote')).toHaveLength(1);
    // Y el mismo tope frena un mensaje.
    await expect(sendMessage(p.ws, p.ws, p.chatId, { body: 'hola' })).rejects.toMatchObject({ code: 'send_rate_limited' });
  });

  it('quién votó por la línea queda guardado y en el registro del chat', async () => {
    const p = await linesPoll('lpv-actor');
    const other = await makeUser('lpv-actor-2');
    await voteOnPoll(p.ws, other.id, p.messageId, ['Martes']);
    expect(await getDb().prepare("SELECT voted_by FROM groups_poll_votes WHERE message_id = ? AND voter = 'me'").get(p.messageId)).toEqual({ voted_by: other.id });
    await voteOnPoll(p.ws, p.ws, p.messageId, []);
    const log = (await getDb().prepare("SELECT actor_id, detail FROM groups_audit WHERE chat_id = ? AND action = 'poll_voted' ORDER BY created_at, rowid").all(p.chatId)) as Array<{ actor_id: string; detail: string }>;
    expect(log.map((l) => [l.actor_id, JSON.parse(l.detail)])).toEqual([
      [other.id, { messageId: p.messageId, count: 1 }],
      [p.ws, { messageId: p.messageId, count: 0 }],
    ]);
    // El registro no guarda las opciones.
    expect(log.map((l) => l.detail).join(' ')).not.toContain('Martes');
    // Un voto que cambia desde el teléfono ya no es de nadie del equipo.
    await voteOnPoll(p.ws, other.id, p.messageId, ['Lunes']);
    await getDb().prepare("UPDATE groups_poll_votes SET updated_at = ? WHERE message_id = ? AND voter = 'me'").run(new Date(Date.now() - POLL_PENDING_MS - 1000).toISOString(), p.messageId);
    await ingestEvents(p.row, [vote(p.pid, { fromMe: true, voterPhone: '', voterName: '', options: ['Miércoles'] })]);
    expect(await getDb().prepare("SELECT voted_by FROM groups_poll_votes WHERE message_id = ? AND voter = 'me'").get(p.messageId)).toEqual({ voted_by: null });
  });

  it('solo las líneas que pueden votar: la Cloud API y los datos de ejemplo no', async () => {
    expect(Object.fromEntries(Object.entries(PROVIDER_CAPS).map(([k, c]) => [k, c.pollVote]))).toEqual({ cloud: false, waha: true, evolution: true, managed: true, sample: false, fake: true });
    const p = await linesPoll('lpv-caps');
    for (const provider of ['cloud', 'sample']) {
      await getDb().prepare('UPDATE groups_numbers SET provider = ? WHERE id = ?').run(provider, p.row.id);
      await expect(voteOnPoll(p.ws, p.ws, p.messageId, ['Lunes'])).rejects.toMatchObject({ code: 'poll_vote_unsupported' });
    }
    expect(fakeSent(p.row.id).some((s) => s.kind === 'vote')).toBe(false);
    expect((await linesDto(p.ws, p.chatId, p.messageId)).voters).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// WAHA: el endpoint de votar
// ---------------------------------------------------------------------------

describe('WAHA sendPollVote', () => {
  it('manda el id de la encuesta y las opciones; un motor sin el endpoint (501) es "no se puede"', async () => {
    const calls: Array<{ url: string; method: string; body: unknown }> = [];
    let status = 201;
    const f: FetchLike = async (url, init = {}) => {
      calls.push({ url, method: String(init.method ?? 'GET'), body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
      return new Response(JSON.stringify(status < 300 ? { id: 'true_vote' } : { message: 'not implemented' }), { status, headers: { 'content-type': 'application/json' } });
    };
    const p = wahaProvider({ baseUrl: 'https://waha.example.com', apiKey: 'k', session: 'acme' }, { fetch: f });
    expect(p.caps.pollVote).toBe(true);
    await p.sendPollVote!(GROUP, 'true_120363000000000901@g.us_3EB0POLL', ['Martes']);
    expect(calls[0]).toEqual({ url: 'https://waha.example.com/api/sendPollVote', method: 'POST', body: { session: 'acme', chatId: GROUP, pollMessageId: 'true_120363000000000901@g.us_3EB0POLL', votes: ['Martes'] } });
    status = 501;
    await expect(p.sendPollVote!(GROUP, 'x', ['Martes'])).rejects.toMatchObject({ code: 'unsupported' });
    status = 500;
    await expect(p.sendPollVote!(GROUP, 'x', ['Martes'])).rejects.toMatchObject({ code: 'provider_error' });
  });
});

describe('Evolution sendPollVote (parche 0017)', () => {
  it('manda el chat, el id de la encuesta y las opciones; sin el parche (404) es "no se puede"; sale confirmado', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    let status = 201;
    const f: FetchLike = async (url, init = {}) => {
      calls.push({ url, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
      return new Response(JSON.stringify(status < 300 ? { key: { id: 'V1' } } : { status, error: 'x' }), { status, headers: { 'content-type': 'application/json' } });
    };
    const p = evolutionProvider({ baseUrl: 'https://evo.example.com', apiKey: 'k', session: 'acme' }, { fetch: f });
    expect(p.caps.pollVote).toBe(true);
    await expect(p.sendPollVote!(GROUP, '3EB0POLL', ['Martes'])).resolves.toEqual({ confirmed: true });
    expect(calls[0]).toEqual({ url: 'https://evo.example.com/message/sendPollVote/acme', body: { number: GROUP, pollMessageId: '3EB0POLL', options: ['Martes'] } });
    status = 404;
    await expect(p.sendPollVote!(GROUP, 'x', [])).rejects.toMatchObject({ code: 'unsupported' });
    status = 400;
    await expect(p.sendPollVote!(GROUP, 'x', [])).rejects.not.toMatchObject({ code: 'unsupported' });
  });

  it('confirmar el voto propio lo saca de pendiente, solo si sigue siendo ese voto', async () => {
    const p = await linesPoll('lpv-confirm');
    const first = await castOwnVote('groups_poll_votes', p.messageId, ['Lunes'], p.ws);
    const second = await castOwnVote('groups_poll_votes', p.messageId, ['Martes'], p.ws, new Date(Date.now() + 1000).toISOString());
    await confirmOwnVote('groups_poll_votes', p.messageId, first);
    expect(await getDb().prepare("SELECT pending FROM groups_poll_votes WHERE message_id = ? AND voter = 'me'").get(p.messageId)).toEqual({ pending: 1 });
    await confirmOwnVote('groups_poll_votes', p.messageId, second);
    expect(await getDb().prepare("SELECT pending FROM groups_poll_votes WHERE message_id = ? AND voter = 'me'").get(p.messageId)).toEqual({ pending: 0 });
  });
});

// ---------------------------------------------------------------------------
// Inbox
// ---------------------------------------------------------------------------

async function inboxPoll(label: string): Promise<{ owner: string; account: AccountRow; threadId: string; messageId: string; pid: string }> {
  const u = await makeUser(label);
  let { account } = await connectWhatsapp(u.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected', address = ? WHERE id = ?").run(LINE_PHONE, account.id);
  account = { ...account, status: 'connected', address: LINE_PHONE };
  const s = fakeState(`inbox-${account.id}`);
  if (s) s.connectedAt = Date.now() - 5000;
  const pid = `in-poll-${label}`;
  await ingestWhatsappEvents(account, [
    { type: 'message', chatId: GROUP, isGroup: true, chatName: `Grupo ${label}`, fromMe: false, senderPhone: ANA, senderName: 'Ana Prueba', providerMessageId: pid, body: '', poll: pollOf(), timestamp: new Date().toISOString() },
  ]);
  const th = (await listThreads(u.id, { view: 'whatsapp' })).find((t) => t.title === `Grupo ${label}`)!;
  const msg = (await listInboxMessages(u.id, th.id)).messages.find((m) => m.meta?.poll)!;
  return { owner: u.id, account, threadId: th.id, messageId: msg.id, pid };
}

async function inboxDto(owner: string, threadId: string, id: string) {
  return (await listInboxMessages(owner, threadId)).messages.find((m) => m.id === id)!.poll!;
}

describe('Inbox: votos guardados y votar', () => {
  it('guarda los votos que llegan (antes se ignoraban) con conteos y quién votó', async () => {
    const p = await inboxPoll('ipv-store');
    const ev = (over: Partial<Extract<InboundEvent, { type: 'poll_vote' }>>): InboundEvent => ({ type: 'poll_vote', chatId: GROUP, pollProviderMessageId: p.pid, voterPhone: ANA, voterName: 'Ana Prueba', options: ['Lunes'], ...over });
    await ingestWhatsappEvents(p.account, [ev({}), ev({ voterPhone: BEA, voterName: '', options: ['Martes'] }), ev({ options: ['Martes'] })]);
    const dto = await inboxDto(p.owner, p.threadId, p.messageId);
    expect(dto).toMatchObject({ canVote: true, voters: 2, mine: [], results: [{ votes: 0 }, { votes: 2 }, { votes: 0 }] });
    expect(dto.votes?.map((v) => v.phone).sort()).toEqual([ANA, BEA]);
  });

  it('votar: sale por el proveedor falso, el eco lo confirma y no cuenta dos veces; si falla, vuelve atrás', async () => {
    const p = await inboxPoll('ipv-vote');
    const dto = await voteOnInboxPoll(p.owner, p.messageId, ['Miércoles']);
    expect(dto).toMatchObject({ voters: 1, mine: ['Miércoles'] });
    expect(dto.votes?.[0]).toMatchObject({ me: true, pending: true });
    // Quién lo mandó: la dueña de la cuenta.
    expect(await getDb().prepare("SELECT voted_by FROM inbox_poll_votes WHERE message_id = ? AND voter = 'me'").get(p.messageId)).toEqual({ voted_by: p.owner });
    expect(fakeSent(`inbox-${p.account.id}`).at(-1)).toMatchObject({ kind: 'vote', chatId: GROUP, vote: { pollId: p.pid, options: ['Miércoles'] } });
    await ingestWhatsappEvents(p.account, [{ type: 'poll_vote', chatId: GROUP, pollProviderMessageId: p.pid, voterPhone: '', voterName: '', fromMe: true, options: ['Miércoles'] }]);
    let now = await inboxDto(p.owner, p.threadId, p.messageId);
    expect(now).toMatchObject({ voters: 1, mine: ['Miércoles'] });
    expect(now.votes?.[0].pending).toBeUndefined();
    await getDb().prepare('UPDATE inbox_messages SET external_id = ? WHERE id = ?').run(`novote-${p.pid}`, p.messageId);
    await expect(voteOnInboxPoll(p.owner, p.messageId, ['Lunes'])).rejects.toMatchObject({ code: 'poll_vote_unsupported' });
    now = await inboxDto(p.owner, p.threadId, p.messageId);
    expect(now).toMatchObject({ voters: 1, mine: ['Miércoles'] });
  });

  it('una encuesta propia mandada desde acá también se vota', async () => {
    const p = await inboxPoll('ipv-own');
    await sendWaCard(p.owner, p.threadId, { poll: { question: '¿Hora?', options: ['10', '11'] } });
    const own = (await listInboxMessages(p.owner, p.threadId)).messages.find((m) => m.fromMe && m.meta?.poll)!;
    expect(own.poll).toMatchObject({ canVote: true, voters: 0 });
    expect((await voteOnInboxPoll(p.owner, own.id, ['11'])).mine).toEqual(['11']);
  });

  it('el Evolution administrado vota desde acá (parche 0017); una cuenta sin proveedor, no', async () => {
    const p = await inboxPoll('ipv-managed');
    await getDb().prepare("UPDATE inbox_accounts SET provider = 'managed' WHERE id = ?").run(p.account.id);
    expect((await inboxDto(p.owner, p.threadId, p.messageId)).canVote).toBe(true);
    expect(inboxCanVote('managed')).toBe(true);
    expect(inboxCanVote('')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// El webhook sigue rápido
// ---------------------------------------------------------------------------

describe('un voto que llega cuesta pocas consultas y ninguna recorre una tabla', () => {
  it('Lines: el repetido 3 consultas y uno nuevo 5 antes de responder (el evento va después), todas por índice', async () => {
    const p = await linesPoll('lpv-fast');
    await ingestEvents(p.row, [vote(p.pid, {})]);
    const same = await recording(() => ingestLinesVote(p.row, vote(p.pid, {}) as Extract<InboundEvent, { type: 'poll_vote' }>));
    expect(same.length).toBeLessThanOrEqual(3);
    const fresh = await recording(() => ingestLinesVote(p.row, vote(p.pid, { voterPhone: BEA, voterName: 'Bea', options: ['Martes'] }) as Extract<InboundEvent, { type: 'poll_vote' }>));
    expect(fresh.length).toBeLessThanOrEqual(5);
    expect(deferred.length).toBeGreaterThan(0);
    expect(await scansOf([...same, ...fresh])).toEqual([]);
  });

  it('Inbox: el repetido 3 consultas y uno nuevo 4, todas por índice', async () => {
    const p = await inboxPoll('ipv-fast');
    const ev = (over: Partial<Extract<InboundEvent, { type: 'poll_vote' }>>) => ({ type: 'poll_vote', chatId: GROUP, pollProviderMessageId: p.pid, voterPhone: ANA, voterName: 'Ana', options: ['Lunes'], ...over }) as Extract<InboundEvent, { type: 'poll_vote' }>;
    await ingestInboxVote(p.account, ev({}));
    const same = await recording(() => ingestInboxVote(p.account, ev({})));
    expect(same.length).toBeLessThanOrEqual(3);
    const fresh = await recording(() => ingestInboxVote(p.account, ev({ voterPhone: BEA, options: ['Martes'] })));
    expect(fresh.length).toBeLessThanOrEqual(4);
    expect(await scansOf([...same, ...fresh])).toEqual([]);
  });
});
