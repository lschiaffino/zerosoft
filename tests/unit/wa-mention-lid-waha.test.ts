/**
 * Lines con una línea conectada por WAHA: quien en un grupo solo se ve por su lid (sin teléfono a la vista) viene en
 * la lista de participantes de WAHA ("<lid>@lid"). Al leer los miembros queda guardado como participante por lid (no
 * como miembro por teléfono) y la lista del "@" lo ofrece: con el nombre que WAHA dio o, sin ninguno, con name '' (la
 * pantalla lo nombra "Miembro 1"). La mención sale como "<lid>@lid" (wa-mention-lid.test.ts).
 * WAHA simulado (safeFetch); números, lids y nombres inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { createNumber, listLidMembers, listMembers, syncMembers, upsertChat } from '@/lib/groups';
import { makeUser } from './helpers';

const PHONE_A = '5490000000301';
const LID_NAMED = '700000000000301';
const LID_NAMELESS = '700000000000302';
const LID_TWIN = '700000000000303';
const TWIN_PHONE = '5490000000303';

const waha = vi.hoisted(() => ({ participants: [] as unknown[], calls: [] as string[] }));

vi.mock('@/lib/safe-fetch', async (orig) => ({
  ...((await orig()) as object),
  safeFetch: async (url: string) => {
    waha.calls.push(url);
    const body = /\/groups\/[^/]+\/participants$/.test(new URL(url).pathname) ? waha.participants : {};
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  },
}));

beforeEach(() => {
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  waha.calls = [];
});
afterEach(() => vi.unstubAllEnvs());

async function wahaGroup(label: string) {
  const user = await makeUser(label);
  const n = await createNumber(user.id, user.id, { provider: 'waha', config: { baseUrl: 'https://waha.example.com', apiKey: 'k', session: 'acme' } });
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected', phone = '15550000001' WHERE id = ?").run(n.id);
  const gid = `1203636${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const chat = await upsertChat({ id: n.id, user_id: user.id }, { providerChatId: gid, kind: 'group', name: 'Grupo WAHA' });
  return { ws: user.id, chatId: chat.id };
}

describe('Lines por WAHA', () => {
  it('guarda a quienes vienen solo por su lid y los ofrece para mencionar, con nombre o sin él', async () => {
    const { ws, chatId } = await wahaGroup('lid-waha');
    waha.participants = [
      { id: `${PHONE_A}@c.us`, isAdmin: true },
      { id: '15550000001@c.us' },
      { JID: `${LID_NAMED}@lid`, LID: `${LID_NAMED}@lid`, DisplayName: 'Lu Waha' },
      { id: `${LID_NAMELESS}@lid` },
      // El lid con su teléfono (NOWEB): es un miembro por teléfono, no se repite por lid.
      { id: `${LID_TWIN}@lid`, phoneNumber: `${TWIN_PHONE}@s.whatsapp.net` },
      { id: `${LID_NAMED}9@lid`, role: 'left' },
    ];
    const members = await syncMembers(ws, chatId);
    expect(waha.calls.some((u) => u.includes('/api/acme/groups/') && u.endsWith('/participants'))).toBe(true);
    // Los miembros por teléfono: nunca un lid como si fuera un número.
    expect(members.map((m) => m.phone).sort()).toEqual(['15550000001', PHONE_A, TWIN_PHONE].sort());
    expect((await listMembers(ws, chatId)).some((m) => m.phone === '' || m.phone.startsWith('7000'))).toBe(false);
    // Para el "@": primero quien tiene nombre, después quien no (name '').
    expect(await listLidMembers(ws, chatId)).toEqual([
      { lid: LID_NAMED, name: 'Lu Waha' },
      { lid: LID_NAMELESS, name: '' },
    ]);
    // Se fue del grupo: al volver a leer, ya no está.
    waha.participants = waha.participants.filter((p) => (p as { id?: string }).id !== `${LID_NAMELESS}@lid`);
    await syncMembers(ws, chatId);
    expect((await listLidMembers(ws, chatId)).map((m) => m.lid)).toEqual([LID_NAMED]);
    // Una respuesta vacía (rota) no borra lo guardado.
    waha.participants = [];
    await syncMembers(ws, chatId);
    expect((await listLidMembers(ws, chatId)).map((m) => m.lid)).toEqual([LID_NAMED]);
  });
});
