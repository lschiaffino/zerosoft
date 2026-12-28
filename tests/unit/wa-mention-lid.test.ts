/**
 * Menciones a quien en un grupo de WhatsApp solo se ve por su lid ("<dígitos>@lid", sin teléfono a la vista), en
 * Lines e Inbox: la lista del "@" lo ofrece con el nombre de la libreta (o el de su teléfono gemelo), el texto sale con
 * "@<lid>" como lo escribe WhatsApp y la lista de mencionados con "<lid>@lid" (Evolution lo cambia por el teléfono
 * solo en un grupo por teléfono que lo conoce). Nunca sale un teléfono a quien tiene los teléfonos ocultos.
 * WhatsApp falso y fetch simulado; números, lids y nombres inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { applyWaMentionPicks, cleanWaMentionPicks, labelUnnamedLids, serializeWaMentions, waMentionId, waMentionLid, waMentionables, waMentionPicks, waMentionSuggestions } from '@/lib/wa-compose-mentions';
import { mentionId, writtenMentions } from '@/lib/wa-mention-jids';
import { cleanLids, lidMemberName, lidsFromParticipants, reportedLids } from '@/lib/wa-lid-members';
import { captionMentions } from '@/lib/inbox/wa-media';
import { scheduledCreateSchema, sendSchema } from '@/lib/inbox/schemas';
import { PROVIDER_CAPS, type FetchLike } from '@/lib/groups-provider';
import { evolutionProvider, wahaParticipant, wahaProvider } from '@/lib/groups-provider-bridge';
import { cloudProvider } from '@/lib/groups-provider-cloud';
import { fakeProvider, fakeSent, resetFakeProvider } from '@/lib/groups-provider-fake';
import { cleanMentions, connectNumber, createNumber, getNumberRowById, ingestEvents, listChats, listLidMembers, listMessages, sendMessage, syncMembers } from '@/lib/groups';
import { loadChatPage } from '@/lib/groups-page';
import { maskLidMember, maskMessage, updatePlatformSettings, viewerFrom, DEFAULT_PLATFORM } from '@/lib/groups-access';
import { rememberContacts } from '@/lib/wa-contacts';
import { findThread, getAccountById, getThread, listMessages as listInboxMessages, listThreads, upsertThread } from '@/lib/inbox/core';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { applyChatInfo, parseThreadInfo, refreshChatInfo, sharedContent, waDetails } from '@/lib/inbox/wa-meta';
import { searchMessages } from '@/lib/inbox/message-search';
import { sendWaMessage, starMessage } from '@/lib/inbox/wa-actions';
import { createBatch } from '@/lib/inbox/schedule';
import { sendScheduledNow } from '@/lib/inbox/send';
import { makeUser } from './helpers';
import { asMember, workspaceWithMember } from './access-helpers';

/** Con teléfono: está en la lista de miembros. */
const PHONE_A = '5490000000201';
/** Solo lid, con nombre de perfil. */
const LID_ONLY = '700000000000201';
/** Solo lid en el grupo; la libreta sabe su teléfono (gemelo) y el nombre guardado de ese teléfono. */
const LID_TWIN = '700000000000202';
const TWIN_PHONE = '5490000000202';
/** Solo lid y sin nombre: no se puede elegir. */
const LID_NAMELESS = '700000000000203';
/** Un lid que la libreta ata a PHONE_A, que ya está por teléfono: no se repite. */
const LID_DUP = '700000000000204';

const people = [
  { phone: PHONE_A, name: 'Persona Uno' },
  { phone: '', lid: LID_ONLY, name: 'Lu Lid' },
  { phone: '', lid: LID_NAMELESS, name: '' },
];

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => vi.unstubAllEnvs());

describe('el campo (puro)', () => {
  it('ofrece a quien solo tiene lid, por su nombre y con id "<lid>@lid"; sin nombre, no', () => {
    expect(waMentionId({ phone: '', lid: LID_ONLY })).toBe(`${LID_ONLY}@lid`);
    expect(waMentionId({ phone: `${LID_ONLY}@lid` })).toBe(`${LID_ONLY}@lid`);
    expect(waMentionId({ phone: PHONE_A, lid: LID_ONLY })).toBe(PHONE_A);
    expect(waMentionId({ phone: '', lid: '12' })).toBe('');
    // Un teléfono enmascarado no pasa a mencionarse por lid.
    expect(waMentionId({ phone: '54 ••• 01', lid: LID_ONLY })).toBe('');
    expect(waMentionLid(`${LID_ONLY}@lid`)).toBe(LID_ONLY);
    expect(waMentionLid(PHONE_A)).toBe('');
    const pool = waMentionables(people);
    expect(pool).toEqual([
      { id: PHONE_A, name: 'Persona Uno', email: PHONE_A },
      { id: `${LID_ONLY}@lid`, name: 'Lu Lid', email: '' },
    ]);
    // Se encuentra por el nombre; sus dígitos no lo traen (no se muestran ni se escriben).
    expect(waMentionSuggestions('lu', pool).map((p) => p.id)).toEqual([`${LID_ONLY}@lid`]);
    expect(waMentionSuggestions(LID_ONLY.slice(0, 6), pool).map((p) => p.id)).toEqual([]);
    expect(waMentionSuggestions('', waMentionables(people, undefined, 'all')).map((p) => p.id)).toEqual(['all', `${LID_ONLY}@lid`, PHONE_A]);
  });

  it('al salir, "@Nombre" pasa a "@<lid>" y la lista lleva "<lid>@lid", junto a los teléfonos', () => {
    const pool = waMentionables(people);
    expect(serializeWaMentions('Hola @Lu Lid y @Persona Uno', pool)).toEqual({
      body: `Hola @${LID_ONLY} y @${PHONE_A}`,
      mentions: [`${LID_ONLY}@lid`, PHONE_A],
    });
  });

  it('un programado guarda el lid con su etiqueta y vuelve a mencionarlo al salir', () => {
    const pool = waMentionables(people);
    const picks = waMentionPicks('mañana @Lu Lid', pool);
    expect(picks).toEqual([{ phone: `${LID_ONLY}@lid`, label: 'Lu Lid' }]);
    expect(cleanWaMentionPicks(JSON.stringify(picks))).toEqual(picks);
    // Un lid sin etiqueta, o con otra forma, no pasa.
    expect(
      cleanWaMentionPicks([
        { phone: `${LID_ONLY}@lid`, label: '' },
        { phone: '12@lid', label: 'x' },
        { phone: `${LID_ONLY}@lid@lid`, label: 'x' },
        { phone: 'abc@lid', label: 'x' },
      ]),
    ).toEqual([]);
    expect(applyWaMentionPicks('mañana @Lu Lid', picks)).toEqual({ body: `mañana @${LID_ONLY}`, mentions: [`${LID_ONLY}@lid`] });
  });

  it('nombres y lids guardados: nunca un número como nombre', () => {
    expect(lidMemberName('  Lu   Lid ')).toBe('Lu Lid');
    expect(lidMemberName('+54 9 11 0000-0000')).toBe('');
    expect(lidMemberName('WhatsApp contact')).toBe('');
    expect(cleanLids([LID_ONLY, `${LID_TWIN}@lid`, LID_ONLY, 'x', '12'])).toEqual([LID_ONLY, LID_TWIN]);
  });

  it('los lids que dio el servidor reemplazan a los guardados solo si la respuesta trae a alguien', () => {
    expect(reportedLids({ participants: [{ phone: PHONE_A }], lidParticipants: [{ lid: LID_ONLY }] })).toEqual([LID_ONLY]);
    // Se fueron todos los que tenían solo lid: la lista queda vacía.
    expect(reportedLids({ participants: [{ phone: PHONE_A }], lidParticipants: [] })).toEqual([]);
    // Sin el dato, o una respuesta sin nadie (rota): quedan los de antes.
    expect(reportedLids({ participants: [{ phone: PHONE_A }] })).toBeNull();
    expect(reportedLids({ participants: [], lidParticipants: [] })).toBeNull();
    expect(reportedLids(null)).toBeNull();
  });

  it('sin ningún nombre conocido: "Miembro 1", "Miembro 2" en orden, sin pisar un nombre de verdad', () => {
    const label = (n: number) => `Miembro ${n}`;
    const named = [{ lid: LID_ONLY, name: 'Lu Lid' }];
    // Todos con nombre: la misma lista (la misma referencia, para los memos de la pantalla).
    expect(labelUnnamedLids(named, label)).toBe(named);
    const list = [
      { lid: LID_ONLY, name: 'Lu Lid' },
      { lid: LID_NAMELESS, name: '' },
      { lid: LID_DUP, name: ' ' },
    ];
    expect(labelUnnamedLids(list, label)).toEqual([
      { lid: LID_ONLY, name: 'Lu Lid' },
      { lid: LID_NAMELESS, name: 'Miembro 1' },
      { lid: LID_DUP, name: 'Miembro 2' },
    ]);
    // Alguien por teléfono que ya se llama "Miembro 1": la etiqueta salta al número siguiente.
    expect(labelUnnamedLids(list, label, ['miembro 1']).map((m) => m.name)).toEqual(['Lu Lid', 'Miembro 2', 'Miembro 3']);
    // Con su etiqueta se elige en la lista del "@" y sale con su lid, como los demás.
    const pool = waMentionables(labelUnnamedLids(list, label).map((m) => ({ phone: '', lid: m.lid, name: m.name })));
    expect(waMentionSuggestions('miem', pool).map((p) => p.id)).toEqual([`${LID_NAMELESS}@lid`, `${LID_DUP}@lid`]);
    expect(serializeWaMentions('hola @Miembro 1', pool)).toEqual({ body: `hola @${LID_NAMELESS}`, mentions: [`${LID_NAMELESS}@lid`] });
  });

  it('WAHA: los participantes que vienen solo por su lid, con las formas de cada motor', () => {
    // WEBJS: por teléfono, por lid y como objeto.
    expect(wahaParticipant({ id: `${PHONE_A}@c.us`, isAdmin: true })).toEqual([{ phone: PHONE_A, role: 'admin' }]);
    expect(wahaParticipant({ id: `${LID_ONLY}@lid`, isSuperAdmin: true })).toEqual([{ phone: '', role: 'superadmin', lid: LID_ONLY }]);
    expect(wahaParticipant({ id: { _serialized: `${LID_ONLY}@lid` } })).toEqual([{ phone: '', role: 'member', lid: LID_ONLY }]);
    // NOWEB: el lid en el id y el teléfono aparte; GOWS: JID, PhoneNumber, LID y el nombre.
    expect(wahaParticipant({ id: `${LID_TWIN}@lid`, phoneNumber: `${TWIN_PHONE}@s.whatsapp.net`, admin: 'admin' })).toEqual([{ phone: TWIN_PHONE, role: 'admin', lid: LID_TWIN }]);
    expect(wahaParticipant({ JID: `${LID_ONLY}@lid`, LID: `${LID_ONLY}@lid`, IsAdmin: false, DisplayName: 'Lu Lid' })).toEqual([{ phone: '', role: 'member', lid: LID_ONLY, name: 'Lu Lid' }]);
    expect(wahaParticipant({ id: `${PHONE_A}@s.whatsapp.net`, lid: LID_ONLY, role: 'participant' })).toEqual([{ phone: PHONE_A, role: 'member', lid: LID_ONLY }]);
    // Un nombre que es un número no nombra; sin teléfono ni lid, nada.
    expect(wahaParticipant({ id: `${LID_ONLY}@lid`, DisplayName: '+54 9 11 0000-0000' })).toEqual([{ phone: '', role: 'member', lid: LID_ONLY }]);
    expect(wahaParticipant({ id: 'x@c.us' })).toEqual([]);
    expect(wahaParticipant(null)).toEqual([]);
    // Para guardar: solo los que no traen teléfono; una lista vacía no borra lo guardado.
    expect(lidsFromParticipants([{ phone: PHONE_A, lid: LID_DUP }, { phone: '', lid: LID_ONLY }, { phone: '', lid: '12' }])).toEqual([LID_ONLY]);
    expect(lidsFromParticipants([{ phone: PHONE_A }])).toEqual([]);
    expect(lidsFromParticipants([])).toBeNull();
  });
});

describe('validadores del servidor', () => {
  it('un lid vale si está escrito como "@<lid>"; solo en grupos', () => {
    expect(mentionId(`${LID_ONLY}@LID`)).toEqual({ id: `${LID_ONLY}@lid`, digits: LID_ONLY });
    expect(mentionId('abc@lid')).toBeNull();
    expect(writtenMentions([`${LID_ONLY}@lid`, PHONE_A, `${LID_ONLY}@lid`], `@${LID_ONLY} y @${PHONE_A}`)).toEqual([`${LID_ONLY}@lid`, PHONE_A]);
    // Solo el nombre, dentro de un email o de otro número: no menciona.
    expect(writtenMentions([`${LID_ONLY}@lid`], 'hola @Lu Lid')).toEqual([]);
    // Un "@<dígitos>" es de una sola persona.
    expect(writtenMentions([PHONE_A, `${PHONE_A}@lid`], `@${PHONE_A}`)).toEqual([PHONE_A]);
    // El tope de 50 cuenta también "@all".
    const many = Array.from({ length: 60 }, (_, i) => `7000000000${String(10000 + i)}`);
    const text = many.map((d) => `@${d}`).join(' ') + ' @all';
    expect(cleanMentions(['all', ...many.map((d) => `${d}@lid`)], text, 'group')).toHaveLength(50);
    expect(cleanMentions(['all', ...many.map((d) => `${d}@lid`)], text, 'group')[0]).toBe('all');
    expect(writtenMentions([`${LID_ONLY}@lid`], `a@${LID_ONLY}.com x@${LID_ONLY}9`)).toEqual([]);
    expect(cleanMentions(['all', `${LID_ONLY}@lid`], `@all y @${LID_ONLY}`, 'group')).toEqual(['all', `${LID_ONLY}@lid`]);
    expect(cleanMentions([`${LID_ONLY}@lid`], `@${LID_ONLY}`, 'dm')).toEqual([]);
    expect(captionMentions([`${LID_ONLY}@lid`], `miren @${LID_ONLY}`, true, 'image')).toEqual([`${LID_ONLY}@lid`]);
    expect(captionMentions([`${LID_ONLY}@lid`], `miren @${LID_ONLY}`, true, 'audio')).toEqual([]);
  });

  it('Inbox: la API acepta "<lid>@lid" en lo mandado y en lo programado; otra forma no', () => {
    expect(sendSchema.safeParse({ body: `@${LID_ONLY}`, mentions: [`${LID_ONLY}@lid`, PHONE_A, 'all'] }).success).toBe(true);
    for (const bad of ['x@lid', '1234@lid', `${LID_ONLY}@lid@lid`, `${LID_ONLY}@s.whatsapp.net`]) expect(sendSchema.safeParse({ body: 'x', mentions: [bad] }).success).toBe(false);
    const part = { body: `@${LID_ONLY}`, mentions: [{ phone: `${LID_ONLY}@lid`, label: 'Lu Lid' }] };
    expect(scheduledCreateSchema.safeParse({ threadId: 't1', sendAt: new Date().toISOString(), parts: [part] }).success).toBe(true);
  });
});

function mockFetch(group?: unknown) {
  const calls: Array<{ url: string; body: unknown }> = [];
  const f: FetchLike = async (url, init = {}) => {
    calls.push({ url, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
    const out = url.includes('/group/findGroupInfos/') ? (group ?? {}) : { id: 'X', key: { id: 'X' }, messages: [{ id: 'wamid.X' }] };
    return new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { f, calls };
}

describe('lo que sale a cada proveedor', () => {
  it('WAHA: el lid va tal cual ("<lid>@lid") en el texto y en el pie', async () => {
    const waha = mockFetch();
    const w = wahaProvider({ baseUrl: 'https://waha.example.com', apiKey: 'k', session: 'acme' }, { fetch: waha.f });
    await w.sendText('120363000000000401@g.us', `@${LID_ONLY} y @${PHONE_A}`, { mentions: [`${LID_ONLY}@lid`, PHONE_A] });
    expect(waha.calls.at(-1)!.body).toMatchObject({ text: `@${LID_ONLY} y @${PHONE_A}`, mentions: [`${LID_ONLY}@lid`, `${PHONE_A}@c.us`] });
    await w.sendMedia('120363000000000401@g.us', { url: 'https://files.example.com/a.jpg', mimetype: 'image/jpeg', filename: 'a.jpg', caption: `mirá @${LID_ONLY}`, mentions: [`${LID_ONLY}@lid`] });
    expect(waha.calls.at(-1)!.body).toMatchObject({ caption: `mirá @${LID_ONLY}`, mentions: [`${LID_ONLY}@lid`] });
  });

  it('Evolution: por lid en un grupo por lid y en uno por teléfono que no sabe su número; el teléfono si el grupo lo da', async () => {
    const lidGroup = mockFetch({ participants: [{ id: `${LID_ONLY}@lid` }, { id: `${LID_TWIN}@lid`, phoneNumber: `${TWIN_PHONE}@s.whatsapp.net` }] });
    const p = evolutionProvider({ baseUrl: 'https://evo-lid.example.com', apiKey: 'k', session: 'acme' }, { fetch: lidGroup.f });
    await p.sendText('120363000000000402@g.us', `@${LID_ONLY} hola`, { mentions: [`${LID_ONLY}@lid`] });
    expect(lidGroup.calls.at(-1)!.body).toMatchObject({ text: `@${LID_ONLY} hola`, mentioned: [`${LID_ONLY}@lid`] });
    await p.sendMedia('120363000000000402@g.us', { url: 'https://files.example.com/a.jpg', mimetype: 'image/jpeg', filename: 'a.jpg', caption: `mirá @${LID_ONLY}`, mentions: [`${LID_ONLY}@lid`] });
    expect(lidGroup.calls.at(-1)!.body).toMatchObject({ caption: `mirá @${LID_ONLY}`, mentioned: [`${LID_ONLY}@lid`] });

    const pnGroup = mockFetch({
      participants: [
        { id: `${PHONE_A}@s.whatsapp.net` },
        { id: `${LID_ONLY}@lid` },
        { id: `${TWIN_PHONE}@s.whatsapp.net`, lid: `${LID_TWIN}@lid` },
      ],
    });
    const q = evolutionProvider({ baseUrl: 'https://evo-pn.example.com', apiKey: 'k', session: 'acme' }, { fetch: pnGroup.f });
    await q.sendText('120363000000000403@g.us', `@${LID_ONLY} y @${LID_TWIN}`, { mentions: [`${LID_ONLY}@lid`, `${LID_TWIN}@lid`] });
    expect(pnGroup.calls.at(-1)!.body).toMatchObject({ text: `@${LID_ONLY} y @${TWIN_PHONE}`, mentioned: [`${LID_ONLY}@lid`, `${TWIN_PHONE}@s.whatsapp.net`] });
  });

  it('Cloud API: no tiene grupos (la opción no se ofrece) y nunca manda menciones', async () => {
    expect(PROVIDER_CAPS.cloud.groups).toBe(false);
    const cloud = mockFetch();
    const c = cloudProvider({ phoneNumberId: '100000000000001', accessToken: 't', appSecret: 's', verifyToken: 'v' }, cloud.f);
    await c.sendText(`${PHONE_A}@s.whatsapp.net`, `@${LID_ONLY} hola`, { mentions: [`${LID_ONLY}@lid`] });
    const body = cloud.calls.at(-1)!.body as Record<string, unknown>;
    expect(body).toMatchObject({ to: PHONE_A, text: { body: `@${LID_ONLY} hola` } });
    expect(JSON.stringify(body)).not.toContain('@lid');
  });
});

/** Un número de Lines falso con un grupo: PHONE_A por teléfono; LID_ONLY, LID_TWIN, LID_NAMELESS y LID_DUP solo por lid. */
async function linesGroup(ws: string, label: string, opts: { lidGroup?: boolean } = {}) {
  const n = await createNumber(ws, ws, { provider: 'fake' });
  await connectNumber(ws, n.id);
  const st = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(n.id);
  if (st) st.connectedAt = Date.now() - 5000;
  const gid = `1203634${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  fakeProvider(n.id).parseWebhook({
    events: [
      {
        type: 'fake_contacts',
        contacts: [
          { phone: PHONE_A, name: 'Persona Uno', groups: [gid] },
          { lid: LID_ONLY, name: 'Lu Lid', groups: [gid] },
          { lid: LID_TWIN, groups: [gid] },
          { lid: LID_NAMELESS, groups: [gid] },
          { lid: LID_DUP, groups: [gid] },
        ],
        ...(opts.lidGroup ? { lidGroups: [gid] } : {}),
      },
    ],
  });
  // La libreta de la línea: el teléfono gemelo de LID_TWIN (con el nombre guardado de ese teléfono) y el de LID_DUP.
  await rememberContacts({ app: 'lines', accountId: n.id, userId: ws }, [
    { lid: LID_TWIN, phone: TWIN_PHONE, saved: 'Tina Gemela' },
    { lid: LID_DUP, phone: PHONE_A },
  ]);
  const row = (await getNumberRowById(n.id))!;
  await ingestEvents(row, [{ type: 'message', chatId: gid, isGroup: true, fromMe: false, senderPhone: PHONE_A, senderName: 'Persona Uno', providerMessageId: `${label}-in`, body: 'hola' }]);
  const chat = (await listChats(ws, ws)).rows.find((c) => c.kind === 'group')!;
  await syncMembers(ws, chat.id);
  return { numberId: n.id, gid, chat };
}

describe('Lines con el WhatsApp falso', () => {
  it('lista a quienes solo tienen lid con su nombre (también el del teléfono gemelo), sin teléfonos ni repetidos', async () => {
    const user = await makeUser('lid-mention-lines');
    const { numberId, chat, gid } = await linesGroup(user.id, 'lid-list');
    const list = await listLidMembers(user.id, chat.id);
    // Quien no tiene ningún nombre conocido también está, al final y con name '' (la pantalla lo nombra "Miembro 1").
    expect(list).toEqual([
      { lid: LID_ONLY, name: 'Lu Lid' },
      { lid: LID_TWIN, name: 'Tina Gemela' },
      { lid: LID_NAMELESS, name: '' },
    ]);
    expect(JSON.stringify(list)).not.toContain(TWIN_PHONE);
    // Otro workspace no los ve.
    const other = await makeUser('lid-mention-other');
    expect(await listLidMembers(other.id, chat.id)).toEqual([]);
    // Quien deja el grupo deja de estar al volver a leer los miembros.
    const { fakeGroupState } = await import('@/lib/groups-provider-fake');
    const g = fakeGroupState(numberId, gid) as { lids?: string[] } | null;
    g!.lids = (g!.lids ?? []).filter((l) => l !== LID_ONLY);
    await syncMembers(user.id, chat.id);
    expect((await listLidMembers(user.id, chat.id)).map((m) => m.lid)).toEqual([LID_TWIN, LID_NAMELESS]);
    // Una línea sin grupos (la Cloud API) no ofrece a nadie.
    await getDb().prepare("UPDATE groups_numbers SET provider = 'cloud' WHERE id = ?").run(numberId);
    expect(await listLidMembers(user.id, chat.id)).toEqual([]);
  });

  it('manda "@<lid>" con "<lid>@lid", lo guarda y el hilo lo muestra con el nombre', async () => {
    const user = await makeUser('lid-mention-send');
    const { numberId, chat } = await linesGroup(user.id, 'lid-send');
    const body = `@${LID_ONLY} y @${PHONE_A}, mañana`;
    const sent = await sendMessage(user.id, user.id, chat.id, { body, mentions: [`${LID_ONLY}@lid`, PHONE_A, '9@lid'] });
    expect(sent.status).toBe('sent');
    const out = fakeSent(numberId)
      .filter((s) => s.kind === 'text')
      .at(-1)!;
    expect(out).toMatchObject({ text: body, mentions: [`${LID_ONLY}@lid`, PHONE_A], mentioned: [`${LID_ONLY}@lid`, `${PHONE_A}@s.whatsapp.net`] });
    const saved = (await listMessages(user.id, chat.id)).find((m) => m.id === sent.id)!;
    expect(saved.meta).toMatchObject({ mentions: [`${LID_ONLY}@lid`, PHONE_A] });
    expect(saved.mentionNames?.[LID_ONLY]).toEqual({ name: 'Lu Lid', phone: '' });
  });

  it('un programado a un grupo guarda el lid y lo menciona al salir', async () => {
    const user = await makeUser('lid-mention-later');
    const { numberId, chat, gid } = await linesGroup(user.id, 'lid-later');
    const { createBroadcast, processBroadcasts } = await import('@/lib/groups-broadcasts');
    const typed = 'recordatorio @Lu Lid';
    const pool = waMentionables([{ phone: '', lid: LID_ONLY, name: 'Lu Lid' }]);
    const b = await createBroadcast(user.id, user.id, {
      body: typed,
      chatIds: [chat.id],
      kind: 'scheduled',
      scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
      mentions: waMentionPicks(typed, pool),
    } as Parameters<typeof createBroadcast>[2]);
    await processBroadcasts({ now: new Date(Date.now() + 3_700_000), broadcastId: b.id, gapMs: 0 });
    expect(
      fakeSent(numberId)
        .filter((x) => x.kind === 'text' && x.chatId === gid)
        .at(-1),
    ).toMatchObject({ text: `recordatorio @${LID_ONLY}`, mentions: [`${LID_ONLY}@lid`], mentioned: [`${LID_ONLY}@lid`] });
  });

  it('en un grupo por lid, el gemelo también sale por su lid', async () => {
    const user = await makeUser('lid-mention-lidgroup');
    const { numberId, chat } = await linesGroup(user.id, 'lid-group', { lidGroup: true });
    await sendMessage(user.id, user.id, chat.id, { body: `@${LID_TWIN} hola`, mentions: [`${LID_TWIN}@lid`] });
    expect(
      fakeSent(numberId)
        .filter((s) => s.kind === 'text')
        .at(-1),
    ).toMatchObject({ text: `@${LID_TWIN} hola`, mentioned: [`${LID_TWIN}@lid`] });
  });

  it('con los teléfonos ocultos: los nombres sí, ningún teléfono (ni el gemelo)', async () => {
    const w = await workspaceWithMember('lid-mask');
    const ws = w.owner.id;
    const { chat } = await linesGroup(ws, 'lid-mask');
    await sendMessage(ws, ws, chat.id, { body: `@${LID_TWIN} y @${PHONE_A}`, mentions: [`${LID_TWIN}@lid`, PHONE_A] });
    await updatePlatformSettings(ws, { labelAccess: false, maskRoles: ['member'] });
    const page = (await loadChatPage(asMember(w.owner, w.member), chat.id))!;
    expect(page.lidMembers).toEqual([
      { lid: LID_ONLY, name: 'Lu Lid' },
      { lid: LID_TWIN, name: 'Tina Gemela' },
      { lid: LID_NAMELESS, name: '' },
    ]);
    // El texto del mensaje queda como se escribió (tests/unit/groups-mask-mentions.test.ts): "@<lid>" no es un teléfono.
    // Lo demás (los participantes por lid, los miembros, la lista de mencionados y a quién es cada mención) no trae ninguno.
    const shown = JSON.stringify({
      lid: page.lidMembers,
      members: page.members,
      meta: page.messages.map((x) => x.meta),
      names: page.messages.map((x) => Object.values(x.mentionNames ?? {})),
    });
    expect(shown).not.toContain(TWIN_PHONE);
    expect(shown).not.toContain(PHONE_A);
    const m = page.messages.find((x) => x.direction === 'out')!;
    expect(m.meta).toMatchObject({ mentions: [`${LID_TWIN}@lid`] });
    // El texto lleva el lid tal cual (así se nombra con su nombre), nunca el teléfono gemelo.
    expect(m.body).toContain(`@${LID_TWIN}`);
    expect(m.body).not.toContain(TWIN_PHONE);
    // Un nombre que trae un número también sale enmascarado.
    const masked = viewerFrom(ws, w.member.id, 'member', { ...DEFAULT_PLATFORM, maskRoles: ['member'] });
    expect(maskLidMember(masked, { lid: LID_ONLY, name: 'Lu 5490000000999' }).name).not.toContain('5490000000999');
    expect(maskMessage(masked, { ...m, meta: { mentions: [`${LID_TWIN}@lid`, PHONE_A] } }).meta).toMatchObject({ mentions: [`${LID_TWIN}@lid`] });
    // El dueño ve lo mismo de los lids (nunca hay un teléfono ahí).
    const own = (await loadChatPage({ ...w.owner, role: 'owner', apps: '*' } as never, chat.id))!;
    expect(own.lidMembers).toEqual(page.lidMembers);
  });
});

describe('Inbox con el WhatsApp falso', () => {
  async function inboxGroup(label: string) {
    const owner = (await makeUser(label)).id;
    const { account } = await connectWhatsapp(owner);
    await getDb().prepare("UPDATE inbox_accounts SET status = 'connected', address = '15550000001' WHERE id = ?").run(account.id);
    const st = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(`inbox-${account.id}`);
    if (st) st.connectedAt = Date.now() - 5000;
    const gid = `1203635${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
    fakeProvider(`inbox-${account.id}`).parseWebhook({
      events: [
        {
          type: 'fake_contacts',
          contacts: [
            { phone: PHONE_A, name: 'Persona Uno', groups: [gid] },
            { lid: LID_ONLY, name: 'Lu Lid', groups: [gid] },
            { lid: LID_TWIN, groups: [gid] },
            { lid: LID_NAMELESS, groups: [gid] },
          ],
        },
      ],
    });
    // La libreta sabe el teléfono de LID_TWIN, sin nombre; su chat 1:1 sí tiene uno.
    await rememberContacts({ app: 'inbox', accountId: account.id, userId: owner }, [{ lid: LID_TWIN, phone: TWIN_PHONE }]);
    const acc = (await getAccountById(account.id))!;
    await upsertThread(acc, { externalId: `${TWIN_PHONE}@s.whatsapp.net`, kind: 'dm', handle: TWIN_PHONE, title: 'Tina (vecina)' });
    const created = await upsertThread(acc, { externalId: gid, kind: 'group', title: 'Grupo lid' });
    expect(await refreshChatInfo(acc, created)).toBe(true);
    const thread = (await findThread(acc.id, gid))!;
    return { owner, account: acc, thread, gid };
  }

  it('los detalles del grupo traen a quienes solo tienen lid, con nombre (el del chat 1:1 del gemelo) y sin teléfono', async () => {
    const { owner, account, thread } = await inboxGroup('lid-mention-inbox');
    const d = await waDetails(owner, thread, account);
    expect(d.lidMembers).toEqual([
      { lid: LID_ONLY, name: 'Lu Lid' },
      { lid: LID_TWIN, name: 'Tina (vecina)' },
      { lid: LID_NAMELESS, name: '' },
    ]);
    expect(JSON.stringify(d.lidMembers)).not.toContain(TWIN_PHONE);
    expect(d.participants.map((p) => p.phone)).toContain(PHONE_A);
    // Un cambio de miembros armado acá (sin los lids del servidor) no los borra; una respuesta vacía tampoco.
    await applyChatInfo(thread, { name: '', about: '', pictureUrl: '', participants: [{ phone: PHONE_A, role: 'member' }] });
    await applyChatInfo((await findThread(account.id, thread.external_id))!, { name: '', about: '', pictureUrl: '', participants: [], lidParticipants: [] });
    expect(parseThreadInfo((await findThread(account.id, thread.external_id))!.info).lids).toEqual([LID_ONLY, LID_TWIN, LID_NAMELESS]);
  });

  it('la vista previa de la lista nombra al lid con su gemelo como la burbuja (el chat 1:1), sin el teléfono', async () => {
    const { owner, account, thread, gid } = await inboxGroup('lid-mention-inbox-preview');
    await ingestWhatsappEvents(account, [
      { type: 'message', chatId: gid, isGroup: true, fromMe: false, senderPhone: PHONE_A, senderName: 'Persona Uno', providerMessageId: `pv-${thread.id}`, body: `@${LID_TWIN} ¿venís?`, timestamp: new Date().toISOString() },
    ]);
    const row = (await listThreads(owner, { view: 'whatsapp' })).find((t) => t.id === thread.id)!;
    expect(row.preview).toBe('@Tina (vecina) ¿venís?');
    expect(row.preview).not.toContain(TWIN_PHONE);
    expect((await getThread(owner, thread.id)).preview).toBe('@Tina (vecina) ¿venís?');
    // Lo mismo en la búsqueda y en los destacados.
    const hit = (await searchMessages(owner, 'venís')).hits.find((h) => h.threadId === thread.id)!;
    expect(hit.snippet).toContain('@Tina (vecina)');
    expect(hit.snippet).not.toContain(TWIN_PHONE);
    const msg = (await listInboxMessages(owner, thread.id)).messages.find((m) => m.body.includes('venís'))!;
    await starMessage(owner, msg.id, true);
    expect((await sharedContent(owner, thread.id, 'starred')).map((m) => m.body)).toEqual(['@Tina (vecina) ¿venís?']);
  });

  it('la vista previa no toma el nombre de un chat 1:1 sacado de Inbox ni de otra cuenta', async () => {
    const { owner, account, thread, gid } = await inboxGroup('lid-mention-inbox-preview-scope');
    // El chat 1:1 con el gemelo, sacado de Inbox: ya no nombra.
    await getDb().prepare("UPDATE inbox_threads SET removed_at = ? WHERE account_id = ? AND kind = 'dm' AND handle = ?").run(new Date().toISOString(), account.id, TWIN_PHONE);
    // Otra persona tiene un chat 1:1 con el mismo teléfono y otro nombre: no se cruza.
    const other = await inboxGroup('lid-mention-inbox-preview-other');
    await getDb().prepare('UPDATE inbox_threads SET title = ? WHERE account_id = ? AND handle = ?').run('Nombre Ajeno', other.account.id, TWIN_PHONE);
    await ingestWhatsappEvents(account, [
      { type: 'message', chatId: gid, isGroup: true, fromMe: false, senderPhone: PHONE_A, senderName: 'Persona Uno', providerMessageId: `pv2-${thread.id}`, body: `@${LID_TWIN} hola`, timestamp: new Date().toISOString() },
    ]);
    const preview = (await getThread(owner, thread.id)).preview;
    expect(preview).not.toContain('Nombre Ajeno');
    expect(preview).not.toContain('Tina');
  });

  it('manda la mención por lid, en el momento y programada, y el hilo la muestra con el nombre', async () => {
    const { owner, account, thread, gid } = await inboxGroup('lid-mention-inbox-send');
    const body = `@${LID_ONLY} hola`;
    await sendWaMessage(owner, thread.id, body, { mentions: [`${LID_ONLY}@lid`, `${LID_TWIN}@lid`] });
    const out = fakeSent(`inbox-${account.id}`)
      .filter((s) => s.kind === 'text' && s.chatId === gid)
      .at(-1)!;
    // Solo lo que está escrito en el texto.
    expect(out).toMatchObject({ text: body, mentions: [`${LID_ONLY}@lid`], mentioned: [`${LID_ONLY}@lid`] });
    const page = await listInboxMessages(owner, thread.id);
    const m = page.messages.find((x) => x.body === body)!;
    expect(m.mentionNames?.[LID_ONLY]).toEqual({ name: 'Lu Lid', phone: '' });

    const typed = 'recordatorio @Lu Lid';
    const pool = waMentionables([{ phone: '', lid: LID_ONLY, name: 'Lu Lid' }]);
    const [s] = await createBatch(owner, { threadId: thread.id, sendAt: new Date(Date.now() + 3600_000).toISOString(), parts: [{ body: typed, mentions: waMentionPicks(typed, pool) }], key: 'lid-later-1' });
    expect((await sendScheduledNow(s.id)).sent).toBe(1);
    expect(
      fakeSent(`inbox-${account.id}`)
        .filter((x) => x.kind === 'text' && x.chatId === gid)
        .at(-1),
    ).toMatchObject({ text: `recordatorio @${LID_ONLY}`, mentions: [`${LID_ONLY}@lid`], mentioned: [`${LID_ONLY}@lid`] });
  });
});
