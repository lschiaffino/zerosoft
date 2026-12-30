/**
 * Buscar por tipo (Fotos, Videos, Links, Audio, Documentos), como los filtros del buscador de WhatsApp, en Lines
 * (lib/groups-search-kind.ts y su ruta) e Inbox (la búsqueda de mensajes con has:, lib/wa-search-kinds.ts). Solo lo
 * que quien mira ve, sin borrados ni stickers, lo más nuevo primero. Nombres, teléfonos y textos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, ingestEvents } from '@/lib/groups';
import { groupsViewer, updatePlatformSettings } from '@/lib/groups-access';
import { setLineAccess } from '@/lib/groups-lines';
import { messagesByKind } from '@/lib/groups-search-kind';
import { addMessage, createAccount, upsertThread } from '@/lib/inbox/core';
import { searchMessages } from '@/lib/inbox/message-search';
import { inboxKindQuery, isSearchKind, linksIn, plainSnippet, SEARCH_KIND_PAGE } from '@/lib/wa-search-kinds';
import type { InboundEvent } from '@/lib/groups-provider';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({ ...(await original<typeof import('@/lib/session')>()), getCurrentUser: async () => session.user }));

const route = await import('@/app/api/groups/search-kind/route');

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  session.user = null;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;
const phone = () => `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;

function ev(chatId: string, body: string, at: Date): InboundEvent {
  return { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.split('@')[0], senderName: 'Contacto Demo', providerMessageId: `m-${uniq()}`, body, timestamp: at.toISOString() } as InboundEvent;
}

async function line(ws: string, name: string) {
  const n = await createNumber(ws, ws, { provider: 'fake', name });
  await connectNumber(ws, n.id);
  const s = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  return (await getNumberRowById(n.id))!;
}

/** Le pone un archivo a un mensaje que llegó como texto (el proveedor de prueba no manda archivos). */
async function attach(ws: string, body: string, mime: string, name = '', meta?: string) {
  await getDb()
    .prepare(`UPDATE groups_messages SET media_type = ?, media_url = ?, media_name = ?${meta ? ', meta = ?' : ''} WHERE user_id = ? AND body = ?`)
    .run(mime, `https://files.example.test/${uniq()}`, name, ...(meta ? [meta] : []), ws, body);
}

describe('lo puro', () => {
  it('los tipos, la búsqueda de Inbox y los links de un texto', () => {
    expect(isSearchKind('photos')).toBe(true);
    expect(isSearchKind('stickers')).toBe(false);
    expect(isSearchKind(null)).toBe(false);
    expect(inboxKindQuery('photos', '')).toBe('has:image');
    expect(inboxKindQuery('docs', ' factura ')).toBe('has:document factura');
    // El tipo elegido gana sobre un has: escrito a mano.
    expect(inboxKindQuery('links', 'has:image from:ana')).toBe('has:link from:ana');
    expect(linksIn('Mirá https://example.test/a, y (https://example.test/b). Otra vez https://example.test/a')).toEqual(['https://example.test/a', 'https://example.test/b']);
    expect(linksIn('https://en.wikipedia.org/wiki/Foo_(bar)')).toEqual(['https://en.wikipedia.org/wiki/Foo_(bar)']);
    expect(linksIn('sin links')).toEqual([]);
    expect(plainSnippet('la \u0002factura\u0003 de marzo')).toBe('la factura de marzo');
  });
});

describe('Lines: buscar por tipo', () => {
  it('cada tipo trae lo suyo, lo más nuevo primero, sin borrados ni stickers y solo de las líneas que se ven', async () => {
    const w = await workspaceWithMember('kinds-lines');
    const ws = w.owner.id;
    const pub = await line(ws, 'Pública demo');
    const priv = await line(ws, 'Privada demo');
    const a = phone();
    const b = phone();
    const t0 = Date.now() - 60 * 60_000;
    const at = (m: number) => new Date(t0 + m * 60_000);
    await ingestEvents(pub, [
      ev(`${a}@c.us`, 'Foto vieja', at(0)),
      ev(`${a}@c.us`, 'Foto nueva', at(1)),
      ev(`${a}@c.us`, 'Un sticker', at(2)),
      ev(`${a}@c.us`, 'Video demo', at(3)),
      ev(`${a}@c.us`, 'Nota de voz', at(4)),
      ev(`${a}@c.us`, 'Presupuesto adjunto', at(5)),
      ev(`${a}@c.us`, 'Mirá https://example.test/precios', at(6)),
      ev(`${a}@c.us`, 'Foto borrada', at(7)),
    ]);
    await ingestEvents(pub, [ev(`${b}@c.us`, 'Factura de marzo', at(8))]);
    await ingestEvents(priv, [ev(`${a}@c.us`, 'Foto en la privada', at(9))]);
    await attach(ws, 'Foto vieja', 'image/jpeg');
    await attach(ws, 'Foto nueva', 'image/jpeg');
    await attach(ws, 'Un sticker', 'image/webp');
    await attach(ws, 'Video demo', 'video/mp4');
    await attach(ws, 'Nota de voz', 'audio/ogg');
    await attach(ws, 'Presupuesto adjunto', 'application/pdf', 'presupuesto.pdf');
    await attach(ws, 'Factura de marzo', 'application/pdf', 'factura-marzo.pdf');
    await attach(ws, 'Foto borrada', 'image/jpeg');
    await attach(ws, 'Foto en la privada', 'image/png');
    await getDb().prepare('UPDATE groups_messages SET deleted_at = ? WHERE user_id = ? AND body = ?').run(new Date().toISOString(), ws, 'Foto borrada');
    await setLineAccess(ws, priv.id, { visibility: 'restricted' });

    const owner = await groupsViewer(ws, ws, 'owner');
    const photos = await messagesByKind(owner, 'photos');
    expect(photos.items.map((i) => i.body)).toEqual(['Foto en la privada', 'Foto nueva', 'Foto vieja']);
    expect(photos.more).toBe(false);
    expect(photos.items[1]).toMatchObject({ fromMe: false, group: false, video: false });
    expect(photos.items[1].url).toMatch(/^https:\/\/files\.example\.test\//);
    expect((await messagesByKind(owner, 'videos')).items.map((i) => i.body)).toEqual(['Video demo']);
    expect((await messagesByKind(owner, 'audio')).items.map((i) => i.body)).toEqual(['Nota de voz']);
    const docs = await messagesByKind(owner, 'docs');
    expect(docs.items.map((i) => i.name)).toEqual(['factura-marzo.pdf', 'presupuesto.pdf']);
    // Los documentos no traen miniatura; los links traen sus links.
    expect(docs.items[0].url).toBe('');
    const links = await messagesByKind(owner, 'links');
    expect(links.items.map((i) => i.links)).toEqual([['https://example.test/precios']]);

    // Lo escrito filtra por el texto, el nombre del archivo o el chat.
    expect((await messagesByKind(owner, 'docs', 'marzo')).items.map((i) => i.name)).toEqual(['factura-marzo.pdf']);
    expect((await messagesByKind(owner, 'photos', 'nueva')).items.map((i) => i.body)).toEqual(['Foto nueva']);
    // Paginar: lo anterior a la fecha del último.
    expect((await messagesByKind(owner, 'photos', '', photos.items[1].sentAt)).items.map((i) => i.body)).toEqual(['Foto vieja']);

    // Un member sin acceso a la línea privada no ve su foto (la ruta, con su sesión).
    session.user = asMember(w.owner, w.member);
    const res = await route.GET(new Request('http://x/api/groups/search-kind?kind=photos'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { items: Array<{ body: string }> };
    expect(body.items.map((i) => i.body)).toEqual(['Foto nueva', 'Foto vieja']);
    // Un tipo que no existe no se busca.
    expect((await route.GET(new Request('http://x/api/groups/search-kind?kind=stickers'))).status).toBe(400);

    // Sin sesión, nada; otro workspace no ve los de este.
    session.user = null;
    expect((await route.GET(new Request('http://x/api/groups/search-kind?kind=photos'))).status).toBe(401);
    session.user = asOwner(w.stranger);
    const stranger = await route.GET(new Request('http://x/api/groups/search-kind?kind=photos'));
    expect(((await stranger.json()) as { items?: unknown[] }).items ?? []).toEqual([]);
  });

  it('con los teléfonos ocultos, ni el chat ni el texto los muestran', async () => {
    const w = await workspaceWithMember('kinds-mask');
    const ws = w.owner.id;
    const pub = await line(ws, 'Máscara demo');
    const p = phone();
    await ingestEvents(pub, [{ ...ev(`${p}@c.us`, `Llamame al +${p} https://example.test/x`, new Date()), senderName: '' } as InboundEvent]);
    await updatePlatformSettings(ws, { labelAccess: false, maskRoles: ['member'] });
    const viewer = await groupsViewer(ws, w.member.id, 'member');
    expect(viewer.mask).toBe(true);
    expect(JSON.stringify(await messagesByKind(viewer, 'links'))).not.toContain(p);
    expect(JSON.stringify(await messagesByKind(await groupsViewer(ws, ws, 'owner'), 'links'))).toContain(p);
  });

  it('pagina de a SEARCH_KIND_PAGE', async () => {
    const w = await workspaceWithMember('kinds-page');
    const ws = w.owner.id;
    const pub = await line(ws, 'Página demo');
    const a = phone();
    const t0 = Date.now() - 10 * 60 * 60_000;
    const n = SEARCH_KIND_PAGE + 2;
    await ingestEvents(
      pub,
      Array.from({ length: n }, (_, i) => ev(`${a}@c.us`, `Link ${i} https://example.test/${i}`, new Date(t0 + i * 1000))),
    );
    const viewer = await groupsViewer(ws, ws, 'owner');
    const first = await messagesByKind(viewer, 'links');
    expect(first.items).toHaveLength(SEARCH_KIND_PAGE);
    expect(first.more).toBe(true);
    const second = await messagesByKind(viewer, 'links', '', first.items[first.items.length - 1].sentAt);
    expect(second.items).toHaveLength(2);
    expect(second.more).toBe(false);
  });
});

describe('Inbox: buscar por tipo', () => {
  it('la búsqueda de mensajes con el filtro del tipo trae solo eso', async () => {
    const w = await workspaceWithMember('kinds-inbox');
    const acc = await createAccount(w.member.id, { kind: 'whatsapp', provider: 'fake', label: 'WhatsApp' });
    const t1 = await upsertThread(acc, { externalId: `${phone()}@s.whatsapp.net`, kind: 'dm', title: 'Caro Demo' });
    const now = Date.now();
    await addMessage(t1, { externalId: `a-${uniq()}`, fromMe: false, senderName: 'Caro Demo', body: 'Una foto', sentAt: new Date(now - 3000).toISOString() });
    await addMessage(t1, { externalId: `b-${uniq()}`, fromMe: false, senderName: 'Caro Demo', body: 'El contrato', sentAt: new Date(now - 2000).toISOString() });
    await addMessage(t1, { externalId: `c-${uniq()}`, fromMe: true, senderName: '', body: 'Mirá https://example.test/doc', sentAt: new Date(now - 1000).toISOString() });
    const db = getDb();
    await db.prepare("UPDATE inbox_messages SET media_type = 'image' WHERE owner_id = ? AND body = 'Una foto'").run(w.member.id);
    await db.prepare("UPDATE inbox_messages SET media_type = 'document', media_name = 'contrato.pdf' WHERE owner_id = ? AND body = 'El contrato'").run(w.member.id);

    const kinds = async (q: string) => (await searchMessages(w.member.id, q, { limit: SEARCH_KIND_PAGE })).hits.map((h) => plainSnippet(h.snippet));
    expect(await kinds(inboxKindQuery('photos', ''))).toEqual(['Una foto']);
    expect(await kinds(inboxKindQuery('docs', ''))).toEqual(['El contrato']);
    expect(await kinds(inboxKindQuery('links', ''))).toEqual(['Mirá https://example.test/doc']);
    expect(await kinds(inboxKindQuery('videos', ''))).toEqual([]);
    expect(await kinds(inboxKindQuery('docs', 'contrato'))).toHaveLength(1);
    expect(await kinds(inboxKindQuery('docs', 'factura'))).toEqual([]);
    // El Inbox de una persona no lo ve otra.
    expect((await searchMessages(w.owner.id, inboxKindQuery('photos', ''))).hits).toEqual([]);
  });
});
