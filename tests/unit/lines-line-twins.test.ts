/**
 * Lines: el mismo número vinculado en dos workspaces (lib/groups-line-twins.ts), con el WhatsApp falso.
 *
 * El caso que se reportó: una persona tiene su número conectado en su workspace personal y una copia caída en
 * el del equipo, con chats viejos. Acá: cada línea tiene su sesión y su webhook (los eventos nunca cruzan); la
 * copia caída sabe que el número está conectado en otro lado (con el nombre del workspace solo para quien es
 * parte de él); "Mover acá" deja una sola conexión viva, y quien no controla las dos no puede. Además, el
 * aviso de la bandeja (ruta de chats) no expone datos internos de la fila, y el diálogo del QR no abre una
 * sesión nueva sin preguntar. Números y nombres inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { createLabel, createNumber, getNumberRowById, ingestEvents, listChats, providerFor, setChatLabels, type NumberRow } from '@/lib/groups';
import { FAKE_SELF_PHONE, fakeProvider, resetFakeProvider } from '@/lib/groups-provider-fake';
import { lineElsewhere, liveTwin, mergeLineInto, moveLineHere, olderTwins, twinPhone } from '@/lib/groups-line-twins';
import { seedChatPreview } from '@/lib/groups-import';
import { rememberContacts } from '@/lib/wa-contacts';
import type { SessionUser } from '@/lib/session';
import { addMember, createTeam } from '@/lib/teams';
import { ensureWorkspace } from '@/lib/workspace';
import { asMember, asOwner } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const connectRoute = await import('@/lib/routes/groups/numbers/[id]/connect/route');
const chatsRoute = await import('@/app/api/groups/chats/route');
const chatRoute = await import('@/lib/routes/groups/chats/[id]/route');
const messagesRoute = await import('@/lib/routes/groups/chats/[id]/messages/route');

beforeEach(() => {
  session.user = null;
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type FakeState = { connectedAt: number | null; phone?: string };
const fake = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, FakeState> }).__groupsFake.get(id);
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body: unknown) => new Request('http://localhost/api/x', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
let seq = 0;
const newPhone = () => `54911${String(Date.now()).slice(-5)}${String(++seq).padStart(3, '0')}`;

/** Una línea falsa en `ws` con ese teléfono: conectada (con su sesión viva) o caída, y con un chat. */
async function line(ws: string, phone: string, status: 'connected' | 'disconnected', label: string): Promise<NumberRow> {
  const n = await createNumber(ws, ws, { provider: 'fake', name: 'WhatsApp' });
  const p = fakeProvider(n.id);
  if (status === 'connected') {
    await p.connect('http://x', {});
    fake(n.id)!.connectedAt = Date.now() - 5000;
    fake(n.id)!.phone = phone;
  }
  await getDb().prepare('UPDATE groups_numbers SET status = ?, phone = ? WHERE id = ?').run(status, phone, n.id);
  const row = (await getNumberRowById(n.id))!;
  await ingestEvents(row, [
    { type: 'message', chatId: `54911000${label.length}${seq}@c.us`, isGroup: false, fromMe: false, senderPhone: '549110001', senderName: `Cliente ${label}`, providerMessageId: `m-${label}-${n.id}`, body: `hola ${label}` },
  ]);
  return (await getNumberRowById(n.id))!;
}

/**
 * Manu tiene su workspace personal y es admin del workspace "Darwin" (de otro owner). `colleague` es member de
 * Darwin sin permiso para conectar líneas y no es parte del personal de Manu.
 */
async function world() {
  const manu = await makeUser('manu');
  const boss = await makeUser('boss');
  const colleague = await makeUser('colleague');
  const team = await createTeam(boss.id, 'Darwin AI');
  await addMember(team.id, manu.id, 'admin');
  await addMember(team.id, colleague.id, 'member');
  // El workspace propio de Manu es de uso personal (en la pantalla, "Personal").
  const own = await ensureWorkspace(manu.id);
  await getDb().prepare("UPDATE teams SET use_mode = 'personal' WHERE id = ?").run(own.id);
  return { manu, boss, colleague, team };
}

describe('twinPhone', () => {
  it('solo cuenta líneas del servidor administrado con un teléfono real (no el compartido de las falsas)', () => {
    expect(twinPhone({ provider: 'managed', phone: '5491122221510' })).toBe('5491122221510');
    expect(twinPhone({ provider: 'fake', phone: FAKE_SELF_PHONE })).toBe('');
    expect(twinPhone({ provider: 'cloud', phone: '5491122221510' })).toBe('');
    // El teléfono de un WAHA o Evolution propio lo informa un servidor de quien carga la línea: no cuenta, así
    // nadie puede preguntar si un número ajeno está conectado en otro workspace ni marcar la copia de su dueño.
    expect(twinPhone({ provider: 'evolution', phone: '5491122221510' })).toBe('');
    expect(twinPhone({ provider: 'waha', phone: '5491122221510' })).toBe('');
    expect(twinPhone({ provider: 'managed', phone: '' })).toBe('');
    expect(twinPhone({ provider: 'managed', phone: '123' })).toBe('');
  });
});

describe('el mismo número en dos workspaces', () => {
  it('cada línea tiene su sesión: los eventos de una no llegan a la otra', async () => {
    const { manu, boss } = await world();
    const phone = newPhone();
    const personal = await line(manu.id, phone, 'connected', 'personal');
    const darwin = await line(boss.id, phone, 'disconnected', 'darwin');
    expect(personal.webhook_secret).not.toBe(darwin.webhook_secret);
    await ingestEvents(personal, [{ type: 'message', chatId: '5491100009999@c.us', isGroup: false, fromMe: false, senderPhone: '5491100009999', senderName: 'Nuevo', providerMessageId: `n-${personal.id}`, body: 'llegó hoy' }]);
    expect((await listChats(manu.id, manu.id)).rows.some((c) => c.lastMessagePreview === 'llegó hoy')).toBe(true);
    expect((await listChats(boss.id, boss.id)).rows.some((c) => c.lastMessagePreview === 'llegó hoy')).toBe(false);
  });

  it('la copia caída sabe dónde está conectado el número (y solo quien es parte ve el nombre)', async () => {
    const { manu, boss, colleague } = await world();
    const phone = newPhone();
    const personal = await line(manu.id, phone, 'connected', 'personal');
    const darwin = await line(boss.id, phone, 'disconnected', 'darwin');
    expect((await liveTwin(darwin))?.id).toBe(personal.id);
    // Una línea conectada no es gemela de una caída (la caída no cuenta como conexión viva).
    expect(await liveTwin(personal)).toBeNull();

    const forManu = await lineElsewhere(darwin, manu, true);
    expect(forManu).toMatchObject({ personal: true, canMove: true });
    expect(forManu?.workspace).toBeTruthy();

    // Una compañera de Darwin que no es parte del personal de Manu: "otro workspace", sin nombre ni forma de moverla.
    const forColleague = await lineElsewhere(darwin, colleague, false);
    expect(forColleague).toEqual({ workspace: null, personal: false, canMove: false });
    // Sin control de la línea de acá, tampoco la mueve aunque sea parte del otro.
    expect((await lineElsewhere(darwin, manu, false))?.canMove).toBe(false);
  });

  it('"Mover acá" en la copia caída: toma la sesión viva y la otra se borra', async () => {
    const { manu, boss } = await world();
    const phone = newPhone();
    const personal = await line(manu.id, phone, 'connected', 'personal');
    const darwin = await line(boss.id, phone, 'disconnected', 'darwin');
    const state = await moveLineHere(boss.id, darwin.id, manu, { hereControl: true });
    expect(state).toEqual({ status: 'connected', phone });
    const after = (await getNumberRowById(darwin.id))!;
    expect(after.status).toBe('connected');
    expect(after.phone).toBe(phone);
    // La otra ya no existe, ni sus chats: no queda una copia zombi.
    expect(await getNumberRowById(personal.id)).toBeNull();
    expect((await getDb().prepare('SELECT COUNT(*) AS n FROM groups_chats WHERE number_id = ?').get(personal.id)) as { n: number }).toEqual({ n: 0 });
    // La sesión del gateway es la que estaba viva (no se cerró): la línea de Darwin sigue conectada con ese número.
    expect(await providerFor(after).state()).toEqual({ status: 'connected', phone });
    // Los chats de Darwin siguen ahí.
    expect((await listChats(boss.id, boss.id)).rows.length).toBeGreaterThan(0);
    expect(await lineElsewhere(after, manu, true)).toBeNull();
  });

  it('recién vinculada acá con el número vivo en otro lado: "Mover acá" cierra la otra', async () => {
    const { manu, boss } = await world();
    const phone = newPhone();
    const personal = await line(manu.id, phone, 'connected', 'personal');
    const fresh = await line(boss.id, phone, 'connected', 'fresh');
    expect((await lineElsewhere(fresh, manu, true))?.canMove).toBe(true);
    await moveLineHere(boss.id, fresh.id, manu, { hereControl: true });
    expect(await getNumberRowById(personal.id)).toBeNull();
    expect(fake(personal.id)?.connectedAt ?? null).toBeNull();
    expect((await getNumberRowById(fresh.id))?.status).toBe('connected');
  });

  it('sin control de las dos líneas no se mueve nada', async () => {
    const { manu, boss, colleague } = await world();
    const phone = newPhone();
    const personal = await line(manu.id, phone, 'connected', 'personal');
    const darwin = await line(boss.id, phone, 'disconnected', 'darwin');
    await expect(moveLineHere(boss.id, darwin.id, colleague, { hereControl: true })).rejects.toMatchObject({ code: 'forbidden', status: 403 });
    await expect(moveLineHere(boss.id, darwin.id, manu, { hereControl: false })).rejects.toMatchObject({ code: 'forbidden' });
    expect((await getNumberRowById(personal.id))?.status).toBe('connected');
    expect((await getNumberRowById(darwin.id))?.status).toBe('disconnected');
  });

  it('sin otra conexión viva, "Mover acá" responde 409', async () => {
    const { manu, boss } = await world();
    const darwin = await line(boss.id, newPhone(), 'disconnected', 'solo');
    await expect(moveLineHere(boss.id, darwin.id, manu, { hereControl: true })).rejects.toMatchObject({ code: 'line_not_elsewhere', status: 409 });
  });
});

describe('rutas', () => {
  it('el diálogo del QR no abre otra sesión sin preguntar; con force sí, y move_here la trae', async () => {
    const { manu, boss } = await world();
    const phone = newPhone();
    const personal = await line(manu.id, phone, 'connected', 'personal');
    const darwin = await line(boss.id, phone, 'disconnected', 'darwin');
    session.user = asMember(boss, manu, 'admin');

    const asked = await connectRoute.POST(post({ action: 'connect' }), ctx(darwin.id));
    expect(asked.status).toBe(200);
    const body = (await asked.json()) as { status: string; elsewhere?: { canMove: boolean; personal: boolean } };
    expect(body.status).toBe('disconnected');
    expect(body.elsewhere).toMatchObject({ canMove: true, personal: true });
    // No se abrió una sesión nueva para la copia.
    expect(fake(darwin.id)?.connectedAt ?? null).toBeNull();

    const moved = await connectRoute.POST(post({ action: 'move_here' }), ctx(darwin.id));
    expect(moved.status).toBe(200);
    expect(await moved.json()).toEqual({ status: 'connected', phone });
    expect(await getNumberRowById(personal.id)).toBeNull();
  });

  it('con force, vincula igual (quien no puede mover la otra elige recibir en los dos)', async () => {
    const { manu, boss } = await world();
    const phone = newPhone();
    await line(manu.id, phone, 'connected', 'personal');
    const darwin = await line(boss.id, phone, 'disconnected', 'darwin');
    session.user = asOwner(boss);
    const first = (await (await connectRoute.POST(post({ action: 'connect' }), ctx(darwin.id))).json()) as { elsewhere?: { workspace: string | null; canMove: boolean } };
    // El owner de Darwin no es parte del personal de Manu: ni nombre ni "mover".
    expect(first.elsewhere).toEqual({ workspace: null, personal: false, canMove: false });
    const forced = (await (await connectRoute.POST(post({ action: 'connect', force: true }), ctx(darwin.id))).json()) as { status: string };
    expect(forced.status).toBe('qr');
    expect(fake(darwin.id)?.connectedAt).not.toBeNull();
    // Y move_here le está prohibido.
    expect((await connectRoute.POST(post({ action: 'move_here' }), ctx(darwin.id))).status).toBe(403);
  });

  it('la bandeja avisa dónde está conectado el número, sin datos internos de la fila', async () => {
    const { manu, boss } = await world();
    const phone = newPhone();
    const personal = await line(manu.id, phone, 'connected', 'personal');
    const darwin = await line(boss.id, phone, 'disconnected', 'darwin');
    session.user = asMember(boss, manu, 'admin');
    const res = await chatsRoute.GET(new Request('http://localhost/api/groups/chats'));
    const data = (await res.json()) as { dropped: Array<Record<string, unknown>> };
    const mine = data.dropped.find((d) => d.id === darwin.id)!;
    expect(mine).toMatchObject({ phone, elsewhere: { personal: true, canMove: true } });
    expect(mine).not.toHaveProperty('owner_id');
    expect(mine).not.toHaveProperty('provider');
    expect(JSON.stringify(data.dropped)).not.toContain(personal.id);
  });
});

describe('privacidad entre workspaces con el mismo número', () => {
  it('quien está solo en el otro workspace no ve los chats, los mensajes ni la línea de este', async () => {
    const { manu, boss } = await world();
    const phone = newPhone();
    const personal = await line(manu.id, phone, 'connected', 'personal');
    await line(boss.id, phone, 'disconnected', 'darwin');
    const theirs = (await listChats(manu.id, manu.id)).rows.find((c) => c.numberId === personal.id)!;
    expect(theirs).toBeTruthy();
    // El owner de Darwin (no es parte del personal de Manu), aunque su línea tenga el mismo número.
    session.user = asOwner(boss);
    const list = (await (await chatsRoute.GET(new Request('http://localhost/api/groups/chats'))).json()) as { rows: Array<{ id: string; name: string }>; dropped: unknown[] };
    expect(list.rows.map((r) => r.id)).not.toContain(theirs.id);
    expect(JSON.stringify(list)).not.toContain('Cliente personal');
    expect(JSON.stringify(list)).not.toContain(personal.id);
    expect((await chatRoute.GET(new Request(`http://localhost/api/groups/chats/${theirs.id}`), ctx(theirs.id))).status).toBe(404);
    expect((await messagesRoute.GET(new Request(`http://localhost/api/groups/chats/${theirs.id}/messages`), ctx(theirs.id))).status).toBe(404);
    // Tampoco puede tocar la línea del otro workspace por su id.
    expect((await connectRoute.POST(post({ action: 'move_here' }), ctx(personal.id))).status).toBe(404);
    expect((await connectRoute.GET(new Request('http://localhost/api/x'), ctx(personal.id))).status).toBe(404);
  });
});

describe('vista previa de chats importados sin mensajes', () => {
  it('toma la hora y el texto del último mensaje de la lista del servidor, sin pisar lo que hay', async () => {
    const { boss } = await world();
    const n = await createNumber(boss.id, boss.id, { provider: 'fake', name: 'WhatsApp' });
    const db = getDb();
    const id = `chat-${n.id}`;
    await db
      .prepare("INSERT INTO groups_chats (id, user_id, number_id, provider_chat_id, kind, name, phone, created_at, updated_at) VALUES (?, ?, ?, '5491100002222@s.whatsapp.net', 'dm', 'Ana', '5491100002222', '2026-11-20T10:00:00.000Z', '2026-11-20T10:00:00.000Z')")
      .run(id, boss.id, n.id);
    const sec = Date.UTC(2026, 11, 14, 9, 30) / 1000;
    const last = { type: 'message' as const, chatId: '5491100002222@s.whatsapp.net', isGroup: false, fromMe: false, senderPhone: '5491100002222', senderName: 'Ana', providerMessageId: 'x1', body: 'te paso el presupuesto' };
    expect(await seedChatPreview(id, { lastAt: sec, last })).toBe(true);
    const row = (await db.prepare('SELECT last_message_at, last_message_preview FROM groups_chats WHERE id = ?').get(id)) as { last_message_at: string; last_message_preview: string };
    expect(row).toEqual({ last_message_at: new Date(sec * 1000).toISOString(), last_message_preview: 'te paso el presupuesto' });
    // Ya tiene hora: no se pisa.
    expect(await seedChatPreview(id, { lastAt: sec + 60, last: { ...last, body: 'otro' } })).toBe(false);
    // Sin hora conocida, no se inventa.
    const other = `chat2-${n.id}`;
    await db
      .prepare("INSERT INTO groups_chats (id, user_id, number_id, provider_chat_id, kind, name, phone, created_at, updated_at) VALUES (?, ?, ?, '5491100003333@s.whatsapp.net', 'dm', 'Beto', '5491100003333', datetime('now'), datetime('now'))")
      .run(other, boss.id, n.id);
    expect(await seedChatPreview(other, { lastAt: 0 })).toBe(false);
  });
});

describe('el mismo número en dos líneas del mismo workspace', () => {
  /** La línea de antes (caída, con el historial) y la nueva (recién vinculada con el QR), con un chat en común. */
  async function sameWorkspace() {
    const { manu, boss, colleague } = await world();
    const phone = newPhone();
    const old = await line(boss.id, phone, 'disconnected', 'antes');
    const fresh = await line(boss.id, phone, 'connected', 'nueva');
    const shared = `5491100${seq}777@s.whatsapp.net`;
    const msg = (id: string, body: string, at: string) => ({ type: 'message' as const, chatId: shared, isGroup: false, fromMe: false, senderPhone: '549110007777', senderName: 'Cliente común', providerMessageId: id, body, timestamp: at });
    // El chat en común: noviembre en la de antes; diciembre (y un mensaje que llegó a las dos) en la nueva.
    await ingestEvents(old, [msg(`c1-${phone}`, 'en noviembre', '2026-11-20T10:00:00.000Z'), msg(`c2-${phone}`, 'a las dos', '2026-11-28T10:00:00.000Z')]);
    await ingestEvents(fresh, [msg(`c2-${phone}`, 'a las dos', '2026-11-28T10:00:00.000Z'), msg(`c3-${phone}`, 'en diciembre', '2026-12-30T10:00:00.000Z')]);
    // Un chat que solo tiene la nueva (alguien escribió por primera vez en diciembre).
    await ingestEvents(fresh, [{ ...msg(`c4-${phone}`, 'primera vez', '2026-12-30T11:00:00.000Z'), chatId: `5491100${seq}888@s.whatsapp.net`, senderPhone: '549110008888', senderName: 'Cliente nuevo' }]);
    const chatOf = async (numberId: string) =>
      ((await getDb().prepare('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?').get(numberId, shared)) as { id: string }).id;
    return { manu, boss, colleague, phone, old, fresh, shared, oldChat: await chatOf(old.id), freshChat: await chatOf(fresh.id) };
  }
  const count = async (sql: string, ...args: string[]) => Number(((await getDb().prepare(sql).get(...args)) as { n: number }).n);

  it('la de antes sabe que el número está conectado en la nueva de este workspace, con su nombre', async () => {
    const { boss, old, fresh } = await sameWorkspace();
    await getDb().prepare("UPDATE groups_numbers SET name = 'Ventas nueva' WHERE id = ?").run(fresh.id);
    expect(await lineElsewhere(old, boss, true)).toMatchObject({ canMove: true, sameWorkspace: true, line: 'Ventas nueva' });
    // Sin control para unirlas, ni el nombre.
    const seen = await lineElsewhere(old, boss, false);
    expect(seen?.sameWorkspace).toBe(true);
    expect(seen).not.toHaveProperty('line');
    // Desde la nueva, ya conectada: la de antes.
    expect(await olderTwins(fresh, () => true)).toEqual([{ id: old.id, name: old.name }]);
    expect(await olderTwins(fresh, () => false)).toEqual([]);
    expect(await olderTwins(old, () => true)).toEqual([]);
  });

  it('"Unir" en la de antes: toma la conexión y los chats de la nueva pasan a ella, sin repetidos y con lo suyo', async () => {
    const { boss, phone, old, fresh, oldChat, freshChat } = await sameWorkspace();
    const db = getDb();
    // Lo interno de la nueva: una etiqueta y un ticket en el chat en común, y su libreta.
    const label = await createLabel(boss.id, { name: `Cliente ${phone.slice(-4)}` });
    await setChatLabels(boss.id, freshChat, [label.id]);
    await db.prepare("UPDATE groups_chats SET assigned_to = ? WHERE id = ?").run(boss.id, freshChat);
    // La de antes era restringida: sigue siéndolo.
    await db.prepare("UPDATE groups_numbers SET visibility = 'restricted', name = 'Ops antes' WHERE id = ?").run(old.id);
    // Cada chat distinto de las dos (por id de WhatsApp) queda una vez.
    const distinct = await count('SELECT COUNT(DISTINCT provider_chat_id) AS n FROM groups_chats WHERE number_id IN (?, ?)', old.id, fresh.id);

    expect(await moveLineHere(boss.id, old.id, boss, { hereControl: true })).toEqual({ status: 'connected', phone });

    const after = (await getNumberRowById(old.id))!;
    expect(after).toMatchObject({ status: 'connected', phone, name: 'Ops antes', visibility: 'restricted' });
    expect(await getNumberRowById(fresh.id)).toBeNull();
    // La sesión viva es la que tenía la nueva: no se cerró.
    expect(await providerFor(after).state()).toEqual({ status: 'connected', phone });
    // El chat en común es uno, con los tres mensajes (el que llegó a las dos, una vez).
    expect(await count('SELECT COUNT(*) AS n FROM groups_chats WHERE id = ?', freshChat)).toBe(0);
    const bodies = ((await db.prepare('SELECT body FROM groups_messages WHERE chat_id = ? ORDER BY created_at').all(oldChat)) as Array<{ body: string }>).map((r) => r.body);
    expect(bodies).toEqual(['en noviembre', 'a las dos', 'en diciembre']);
    expect(await count('SELECT COUNT(*) AS n FROM groups_messages WHERE number_id = ?', fresh.id)).toBe(0);
    // Lo interno de la nueva quedó en el chat que queda.
    expect(await count('SELECT COUNT(*) AS n FROM groups_chat_labels WHERE chat_id = ? AND label_id = ?', oldChat, label.id)).toBe(1);
    expect(((await db.prepare('SELECT assigned_to FROM groups_chats WHERE id = ?').get(oldChat)) as { assigned_to: string }).assigned_to).toBe(boss.id);
    expect(((await db.prepare('SELECT last_message_preview FROM groups_chats WHERE id = ?').get(oldChat)) as { last_message_preview: string }).last_message_preview).toBe('en diciembre');
    // Los chats que tenía una sola de las dos están todos en la que queda.
    expect(await count('SELECT COUNT(*) AS n FROM groups_chats WHERE number_id = ?', old.id)).toBe(distinct);
    const solo = (await db.prepare("SELECT c.id, m.number_id FROM groups_chats c JOIN groups_messages m ON m.chat_id = c.id WHERE m.body = 'primera vez' AND m.provider_message_id = ?").get(`c4-${phone}`)) as { id: string; number_id: string };
    expect(solo.number_id).toBe(old.id);
    // Y no queda nada de la otra.
    expect(await lineElsewhere(after, boss, true)).toBeNull();
  });

  it('desde la nueva, ya conectada: el diálogo ofrece unirla a la de antes, y la ruta lo hace', async () => {
    const { boss, colleague, phone, old, fresh } = await sameWorkspace();
    session.user = asOwner(boss);
    const got = (await (await connectRoute.GET(new Request('http://localhost/api/x'), ctx(fresh.id))).json()) as { status: string; older?: Array<{ id: string; name: string }> };
    expect(got.status).toBe('connected');
    expect(got.older).toEqual([{ id: old.id, name: old.name }]);

    // Un member sin control de las líneas no ve la oferta ni puede unirlas.
    session.user = asMember(boss, colleague, 'member');
    const theirs = (await (await connectRoute.GET(new Request('http://localhost/api/x'), ctx(fresh.id))).json()) as Record<string, unknown>;
    expect(theirs).not.toHaveProperty('older');
    expect((await connectRoute.POST(post({ action: 'move_here', twin: fresh.id }), ctx(old.id))).status).toBeGreaterThanOrEqual(403);
    expect((await getNumberRowById(fresh.id))?.status).toBe('connected');

    session.user = asOwner(boss);
    const res = await connectRoute.POST(post({ action: 'move_here', twin: fresh.id }), ctx(old.id));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'connected', phone });
    expect(await getNumberRowById(fresh.id)).toBeNull();
    expect((await getNumberRowById(old.id))?.status).toBe('connected');
  });

  it('la misma persona por teléfono en la de antes y por lid en la nueva queda en un solo chat', async () => {
    const { boss, old, fresh } = await sameWorkspace();
    const db = getDb();
    const pn = `5491100${seq}555`;
    const lid = `98765${seq}4321`;
    const dm = (chatId: string, id: string, body: string, at: string) => ({ type: 'message' as const, chatId, isGroup: false, fromMe: false, senderPhone: pn, senderName: 'Cliente lid', providerMessageId: id, body, timestamp: at });
    await ingestEvents(old, [dm(`${pn}@s.whatsapp.net`, `l1-${lid}`, 'por teléfono', '2026-11-21T10:00:00.000Z')]);
    await ingestEvents(fresh, [dm(`${lid}@lid`, `l2-${lid}`, 'por lid', '2026-12-30T12:00:00.000Z')]);
    // La nueva aprendió el par lid ↔ teléfono (su libreta pasa a la de antes con la unión).
    await rememberContacts({ app: 'lines', accountId: fresh.id, userId: boss.id }, [{ lid, phone: pn }]);

    await moveLineHere(boss.id, old.id, boss, { hereControl: true });

    const chats = (await db.prepare('SELECT provider_chat_id AS jid FROM groups_chats WHERE number_id = ? AND provider_chat_id IN (?, ?)').all(old.id, `${pn}@s.whatsapp.net`, `${lid}@lid`)) as Array<{ jid: string }>;
    expect(chats.map((c) => c.jid)).toEqual([`${pn}@s.whatsapp.net`]);
    const bodies = ((await db.prepare("SELECT m.body FROM groups_messages m JOIN groups_chats c ON c.id = m.chat_id WHERE c.number_id = ? AND c.provider_chat_id = ? ORDER BY m.created_at").all(old.id, `${pn}@s.whatsapp.net`)) as Array<{ body: string }>).map((r) => r.body);
    expect(bodies).toEqual(['por teléfono', 'por lid']);
  });

  it('con `twin` de una línea que no tiene ese número, no une nada', async () => {
    const { boss, old, fresh } = await sameWorkspace();
    const other = await line(boss.id, newPhone(), 'connected', 'otra');
    session.user = asOwner(boss);
    expect((await connectRoute.POST(post({ action: 'move_here', twin: other.id }), ctx(old.id))).status).toBe(409);
    expect((await getNumberRowById(other.id))?.status).toBe('connected');
    expect((await getNumberRowById(fresh.id))?.status).toBe('connected');
  });

  it('mergeLineInto no cruza workspaces', async () => {
    const { manu, boss } = await world();
    const phone = newPhone();
    const a = await line(manu.id, phone, 'connected', 'a');
    const b = await line(boss.id, phone, 'disconnected', 'b');
    await expect(mergeLineInto(a, b)).rejects.toMatchObject({ code: 'forbidden' });
    expect(await count('SELECT COUNT(*) AS n FROM groups_chats WHERE number_id = ?', a.id)).toBeGreaterThan(0);
  });
});
