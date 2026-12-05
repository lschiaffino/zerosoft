/**
 * Adjuntos de WhatsApp de cualquier tipo en Lines e Inbox (como WhatsApp): un ".gs", un ".exe", un ".html" o un
 * ".svg" se aceptan en las carpetas de chat, se guardan y se sirven SIEMPRE como application/octet-stream, en
 * descarga (attachment), con nosniff y CSP sandbox; nunca en línea. Las demás carpetas siguen con la lista de tipos.
 * Salen a WhatsApp como documento con su nombre y un tipo genérico, y lo que llega de un tipo desconocido se baja.
 * Acceso: anónimo, otro workspace, miembro sin acceso al chat, miembro con acceso y owner. Datos inventados.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/session';
import { getDb } from '@/lib/db';
import { asMember, asOwner, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
// Sin el módulo original (la ruta de la media lo importa en ciclo con file-attachments): solo lo que usan estos caminos.
vi.mock('@/lib/session', () => ({
  DEMO_MODE: false,
  DEMO_EMAIL: 'demo@zerosoft.ai',
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role: string }) => u.role === 'owner' || u.role === 'admin',
  userCanUseApp: () => true,
  hasAllApps: () => true,
  workspaceTeamId: async () => null,
}));

const { anyTypeMime, chatAttachmentMime, isAllowedUpload, saveUpload } = await import('@/lib/uploads');
const { fileRowForUrl } = await import('@/lib/files/store');
const { servingFor } = await import('@/lib/file-attachments');
const { wireMimetype } = await import('@/lib/groups-media');
const { directContentType, isMediaType } = await import('@/lib/files/direct-types');
const { tokenConstraints, incomingPrefix } = await import('@/lib/files/direct-upload');
const groups = await import('@/lib/groups');
const { setLabelAccess, updatePlatformSettings } = await import('@/lib/groups-access');
const { fakeSent, resetFakeProvider } = await import('@/lib/groups-provider-fake');
const { POST: linesUpload } = await import('@/app/api/groups/upload/route');
const { POST: inboxUpload } = await import('@/app/api/inbox/upload/route');
const { GET: filesGet } = await import('@/app/api/files/[id]/[[...name]]/route');
const { GET: linesMedia } = await import('@/lib/routes/groups/media/[id]/route');

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
});
afterEach(() => {
  session.user = null;
  vi.unstubAllEnvs();
});

const SCRIPT = Buffer.from('function main() {\n  return 1;\n}\n');
const WS = { workspaceId: 'ws-any-type-test', userId: 'person-any-type-test' };

/** Lo que importa de una respuesta de archivo: nunca en línea ni con un tipo ejecutable. */
function expectDownloadOnly(res: Response, name: string) {
  expect(res.headers.get('content-type')).toBe('application/octet-stream');
  expect(res.headers.get('content-disposition')).toMatch(new RegExp(`^attachment; filename="${name.replace('.', '\\.')}"`));
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  expect(res.headers.get('content-security-policy')).toContain('sandbox');
  expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
}

describe('lib/uploads: cualquier tipo solo en las carpetas de chat', () => {
  it.each([
    ['something.gs', ''],
    ['setup.exe', 'application/x-msdownload'],
    ['app.apk', 'application/vnd.android.package-archive'],
    ['run.sh', 'application/x-sh'],
    ['main.py', 'text/x-python'],
    ['page.html', 'text/html'],
    ['logo.svg', 'image/svg+xml'],
    ['code.js', 'text/javascript'],
    ['feed.xml', 'application/xml'],
    ['x.png', 'text/html'],
  ])('%s (%s): chat e inbox lo guardan como application/octet-stream con su nombre', async (name, declared) => {
    expect(isAllowedUpload(name, declared)).toBe(false);
    expect(anyTypeMime(name, declared)).toBe('application/octet-stream');
    expect(chatAttachmentMime(name, declared)).toBe('application/octet-stream');
    for (const folder of ['chat', 'inbox'] as const) {
      const url = await saveUpload(folder, name, declared, SCRIPT, { ...WS, anyType: true });
      expect(url.endsWith(`/${name}`)).toBe(true);
      const row = (await fileRowForUrl(url))!;
      expect(row).toMatchObject({ folder, name, mime: 'application/octet-stream' });
    }
  });

  it('lo de la lista queda con su tipo (una foto sigue siendo una foto)', async () => {
    const url = await saveUpload('chat', 'foto.png', 'image/png', Buffer.from('x'), { ...WS, anyType: true });
    expect((await fileRowForUrl(url))!.mime).toBe('image/png');
    expect(chatAttachmentMime('foto.png', 'image/png')).toBe('image/png');
  });

  it('sin anyType, o en otra carpeta, la lista sigue igual', async () => {
    await expect(saveUpload('chat', 'something.gs', '', SCRIPT, WS)).rejects.toMatchObject({ code: 'file_type_not_allowed' });
    for (const folder of ['docs', 'track', 'crm', 'tasks', 'boards', 'workspace', 'shop', 'social', 'people'] as const) {
      await expect(saveUpload(folder, 'something.gs', '', SCRIPT, { ...WS, anyType: true })).rejects.toMatchObject({ code: 'file_type_not_allowed' });
      await expect(saveUpload(folder, 'page.html', 'text/html', SCRIPT, { ...WS, anyType: true })).rejects.toMatchObject({ code: 'file_type_not_allowed' });
    }
  });

  it('un nombre raro se guarda saneado, sin rutas', async () => {
    const url = await saveUpload('chat', '../a b/../../x y.gs', '', SCRIPT, { ...WS, anyType: true });
    const row = (await fileRowForUrl(url))!;
    expect(row.name).toMatch(/^[A-Za-z0-9._-]+\.gs$/);
    expect(row.name).not.toContain('/');
  });
});

describe('servir: lo peligroso nunca en línea', () => {
  it.each([
    ['something.gs', 'application/octet-stream'],
    ['page.html', 'text/html'],
    ['page.htm', 'application/octet-stream'],
    ['logo.svg', 'image/svg+xml'],
    ['code.js', 'application/javascript'],
    ['feed.xml', 'application/xml'],
    ['setup.exe', 'application/x-msdownload'],
    ['x.png', 'text/html'],
    ['sin-extension', 'text/html'],
    ['x.txt', 'image/svg+xml'],
  ])('%s declarado %s: descarga octet-stream, nosniff y sandbox', (name, declared) => {
    const s = servingFor(name, declared);
    expect(s.inline).toBe(false);
    expect(s.headers['Content-Type']).toBe('application/octet-stream');
    expect(s.headers['Content-Disposition']).toMatch(/^attachment;/);
    expect(s.headers['X-Content-Type-Options']).toBe('nosniff');
    expect(s.headers['Content-Security-Policy']).toBe("default-src 'none'; sandbox");
  });
});

describe('a WhatsApp: documento con tipo genérico', () => {
  it.each([
    ['', 'application/octet-stream'],
    ['text/html', 'application/octet-stream'],
    ['text/javascript', 'application/octet-stream'],
    ['image/svg+xml', 'application/octet-stream'],
    ['application/xml', 'application/octet-stream'],
    ['nada', 'application/octet-stream'],
    ['application/pdf', 'application/pdf'],
    ['audio/ogg; codecs=opus', 'audio/ogg; codecs=opus'],
    ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ])('wireMimetype(%j) = %s', (mime, want) => expect(wireMimetype(mime)).toBe(want));
});

describe('subida directa (archivos grandes)', () => {
  const prefix = incomingPrefix('person-direct-any', 'lines-media');
  const path = (name: string) => `${prefix}00000000-0000-4000-8000-000000000000-${name}`;

  it('los adjuntos de WhatsApp suben como .bin; Docs, Notes y CRM siguen con la lista', () => {
    // El navegador sube los adjuntos de WhatsApp como "file.bin" (el nombre real va en finalize).
    for (const purpose of ['lines-media', 'inbox-media', 'inbox-schedule'] as const) {
      expect(() => tokenConstraints(purpose, path('file.bin'))).not.toThrow();
      expect(() => tokenConstraints(purpose, path('foto.png'))).not.toThrow();
      // Nada que el store público sirva como página mientras dura la subida.
      expect(() => tokenConstraints(purpose, path('page.html'))).toThrow('file_type_not_allowed');
      expect(() => tokenConstraints(purpose, path('logo.svg'))).toThrow('file_type_not_allowed');
    }
    for (const purpose of ['docs', 'notes', 'crm-media'] as const) {
      expect(() => tokenConstraints(purpose, path('something.gs'))).toThrow('file_type_not_allowed');
      expect(() => tokenConstraints(purpose, path('file.bin'))).toThrow('file_type_not_allowed');
    }
  });

  it('el navegador sube lo desconocido como octet-stream (el storage nunca guarda un tipo ejecutable)', () => {
    expect(directContentType('lines-media', '')).toBe('application/octet-stream');
    expect(directContentType('lines-media', 'text/javascript')).toBe('application/octet-stream');
    expect(directContentType('inbox-media', 'image/svg+xml')).toBe('application/octet-stream');
    expect(directContentType('inbox-media', 'text/html')).toBe('application/octet-stream');
    expect(directContentType('lines-media', 'video/mp4')).toBe('video/mp4');
    expect(directContentType('lines-media', 'application/pdf')).toBe('application/pdf');
    // Otras apps: como antes (el storage rechaza lo que no está).
    expect(directContentType('docs', 'image/svg+xml')).toBe('image/svg+xml');
    expect(isMediaType('video/html')).toBe(false);
  });
});

// ---------------------------------------------------------------- Lines

function form(name: string, type: string, data: Buffer = SCRIPT): Request {
  const f = new FormData();
  f.append('file', new File([new Uint8Array(data)], name, { type }));
  return new Request('http://localhost/api/groups/upload', { method: 'POST', body: f });
}

async function getFile(url: string): Promise<Response> {
  const id = url.split('/')[3];
  return filesGet(new Request(`http://localhost${url}`), { params: Promise.resolve({ id }) });
}

describe('Lines: subir un .gs y mandarlo', () => {
  let w: AccessWorkspace;
  let chatId = '';
  let messageId = '';
  let inboundId = '';
  let numberId = '';
  let labelId = '';

  beforeAll(async () => {
    vi.stubEnv('GROUPS_FAKE', '1');
    resetFakeProvider();
    w = await workspaceWithMember('anytype-lines');
    const ws = w.owner.id;
    const n = await groups.createNumber(ws, ws, { provider: 'fake', visibility: 'all' });
    numberId = n.id;
    await groups.connectNumber(ws, n.id);
    // El número falso ya "escaneado" (si no, tarda en conectar).
    const fake = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(n.id);
    if (fake) fake.connectedAt = Date.now() - 5000;
    await getDb().prepare("UPDATE groups_numbers SET status = 'connected' WHERE id = ?").run(n.id);
    const number = (await groups.getNumberRowById(n.id))!;
    const chat = '15550009001@s.whatsapp.net';
    const base = { type: 'message' as const, chatId: chat, isGroup: false, fromMe: false, senderPhone: '15550009001', senderName: 'Cliente Prueba', timestamp: new Date().toISOString() };
    const gs = `gs-${Math.random().toString(36).slice(2)}`;
    await groups.ingestEvents(number, [
      { ...base, providerMessageId: `t-${Math.random().toString(36).slice(2)}`, body: 'hola' },
      // Un documento de un tipo desconocido que llega (Evolution: se baja del gateway).
      {
        ...base,
        providerMessageId: gs,
        body: '',
        media: { url: `evo:${gs}`, type: 'application/javascript', name: 'script.gs', fetchRef: { providerMessageId: gs, chatId: chat, fromMe: false }, info: { kind: 'document' } },
      },
    ]);
    const [c] = (await groups.listChats(ws, ws, {})).rows;
    chatId = c.id;
    const msgs = await groups.listMessages(ws, chatId, { limit: 10 });
    inboundId = msgs.find((m) => m.media?.name === 'script.gs')!.id;
    // El chat lleva una etiqueta con acceso: `member` la tiene, `friend` no (miembro sin acceso al chat).
    const label = await groups.createLabel(ws, { name: 'zz-anytype' });
    labelId = label.id;
    await groups.updateChat(ws, chatId, { labelIds: [label.id] });
    await updatePlatformSettings(ws, { labelAccess: true, maskRoles: [] });
    await setLabelAccess(ws, label.id, [w.member.id]);
    vi.unstubAllEnvs();
  });

  it('la subida acepta .gs, .exe y .html como application/octet-stream; solo quien sube lo baja por /api/files', async () => {
    const cases: Array<[string, string]> = [
      ['something.gs', ''],
      ['setup.exe', 'application/x-msdownload'],
      ['page.html', 'text/html'],
    ];
    for (const [name, type] of cases) {
      session.user = asMember(w.owner, w.member);
      const res = await linesUpload(form(name, type));
      expect(res.status).toBe(201);
      const body = (await res.json()) as { url: string; mimetype: string; filename: string };
      expect(body).toMatchObject({ mimetype: 'application/octet-stream', filename: name });
      expect(body.url).toMatch(new RegExp(`^/api/files/[A-Za-z0-9_-]+/${name.replace('.', '\\.')}$`));

      const own = await getFile(body.url);
      expect(own.status).toBe(200);
      expectDownloadOnly(own, name);
      expect(Buffer.from(await own.arrayBuffer())).toEqual(SCRIPT);
      // ?download=1 igual.
      expectDownloadOnly(await filesGet(new Request(`http://localhost${body.url}?download=1`), { params: Promise.resolve({ id: body.url.split('/')[3] }) }), name);

      session.user = null;
      expect((await getFile(body.url)).status).toBe(401);
      session.user = asOwner(w.stranger);
      expect((await getFile(body.url)).status).toBe(404);
      session.user = asMember(w.owner, w.friend);
      expect((await getFile(body.url)).status).toBe(404);
    }
    session.user = null;
    expect((await linesUpload(form('something.gs', ''))).status).toBe(401);
  });

  it('se manda como documento con su nombre y un tipo genérico; el chat lo sirve solo como descarga a quien ve el chat', async () => {
    session.user = asMember(w.owner, w.member);
    const up = (await (await linesUpload(form('something.gs', 'text/javascript'))).json()) as { url: string; mimetype: string };
    vi.stubEnv('GROUPS_FAKE', '1');
    const before = fakeSent(numberId).length;
    const msg = await groups.sendMessage(w.owner.id, w.member.id, chatId, { body: '', media: { url: up.url, mimetype: 'text/javascript', filename: 'something.gs' } });
    messageId = msg.id;
    const out = fakeSent(numberId).slice(before);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: 'media', media: { kind: 'document', mimetype: 'application/octet-stream', filename: 'something.gs' } });
    expect(msg.status).toBe('sent');

    const get = (user: SessionUser | null) => {
      session.user = user;
      return linesMedia(new Request(`http://localhost/api/groups/media/${messageId}`), { params: Promise.resolve({ id: messageId }) });
    };
    expect((await get(null)).status).toBe(401);
    expect((await get(asOwner(w.stranger))).status).toBe(404);
    expect((await get(asMember(w.owner, w.friend))).status).toBe(404);
    for (const user of [asMember(w.owner, w.member), asOwner(w.owner)]) {
      const res = await get(user);
      expect(res.status).toBe(200);
      expectDownloadOnly(res, 'something.gs');
      expect(Buffer.from(await res.arrayBuffer())).toEqual(SCRIPT);
    }
  });

  it('un documento de tipo desconocido que llega se baja y se sirve solo como descarga', async () => {
    vi.stubEnv('GROUPS_FAKE', '1');
    const get = (user: SessionUser | null) => {
      session.user = user;
      return linesMedia(new Request(`http://localhost/api/groups/media/${inboundId}`), { params: Promise.resolve({ id: inboundId }) });
    };
    expect((await get(null)).status).toBe(401);
    expect((await get(asOwner(w.stranger))).status).toBe(404);
    expect((await get(asMember(w.owner, w.friend))).status).toBe(404);
    const res = await get(asOwner(w.owner));
    expect(res.status).toBe(200);
    expectDownloadOnly(res, 'script.gs');
    expect((await res.text()).startsWith('function main()')).toBe(true);
    const row = (await getDb().prepare('SELECT media_url FROM groups_messages WHERE id = ?').get(inboundId)) as { media_url: string };
    expect(row.media_url).toMatch(/^\/api\/files\//);
    expect((await fileRowForUrl(row.media_url))!).toMatchObject({ mime: 'application/octet-stream', access: 'internal', name: 'script.gs' });
    const member = await get(asMember(w.owner, w.member));
    expect(member.status).toBe(200);
    expectDownloadOnly(member, 'script.gs');
    expect(labelId).toBeTruthy();
  });
});

// ---------------------------------------------------------------- Inbox

describe('Inbox: subir y mandar un .gs; lo que llega se baja', () => {
  let w: AccessWorkspace;
  let account: import('@/lib/inbox/core').AccountRow;
  let threadId = '';
  let inboundId = '';

  beforeAll(async () => {
    vi.stubEnv('GROUPS_FAKE', '1');
    w = await workspaceWithMember('anytype-inbox');
    const { connectWhatsapp, ingestWhatsappEvents } = await import('@/lib/inbox/whatsapp');
    const { listMessages, listThreads } = await import('@/lib/inbox/core');
    account = (await connectWhatsapp(w.owner.id)).account;
    await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(account.id);
    account = { ...account, status: 'connected' };
    // El proveedor falso tarda 1,5 s en "escanear".
    await new Promise((r) => setTimeout(r, 1600));
    const chat = '15550009002@s.whatsapp.net';
    const base = { type: 'message' as const, chatId: chat, isGroup: false, fromMe: false, senderPhone: '15550009002', senderName: 'Cliente Prueba', timestamp: new Date().toISOString() };
    const gs = `gs-${Math.random().toString(36).slice(2)}`;
    await ingestWhatsappEvents(account, [
      { ...base, providerMessageId: `t-${Math.random().toString(36).slice(2)}`, body: 'hola' },
      { ...base, providerMessageId: gs, body: '', media: { url: '', type: 'application/javascript', name: 'script.gs', fetchRef: { providerMessageId: gs, chatId: chat, fromMe: false }, info: { kind: 'document' } } },
    ]);
    const th = (await listThreads(w.owner.id, { view: 'whatsapp' })).find((t) => t.handle === '15550009002')!;
    threadId = th.id;
    inboundId = (await listMessages(w.owner.id, th.id)).messages.find((m) => m.mediaName === 'script.gs')!.id;
    vi.unstubAllEnvs();
  }, 20_000);

  it('/api/inbox/upload acepta un .gs como application/octet-stream, privado de quien lo sube', async () => {
    session.user = asOwner(w.owner);
    const f = new FormData();
    f.append('file', new File([new Uint8Array(SCRIPT)], 'something.gs', { type: '' }));
    const res = await inboxUpload(new Request('http://localhost/api/inbox/upload', { method: 'POST', body: f }));
    expect(res.status).toBe(201);
    const body = (await res.json()) as { url: string; name: string; type: string };
    expect(body).toMatchObject({ name: 'something.gs', type: 'application/octet-stream' });
    const own = await getFile(body.url);
    expect(own.status).toBe(200);
    expectDownloadOnly(own, 'something.gs');
    session.user = null;
    expect((await getFile(body.url)).status).toBe(401);
    session.user = asOwner(w.stranger);
    expect((await getFile(body.url)).status).toBe(404);
    session.user = asMember(w.owner, w.member);
    expect((await getFile(body.url)).status).toBe(404);
  });

  it('se manda como documento con su nombre y un tipo genérico', async () => {
    vi.stubEnv('GROUPS_FAKE', '1');
    const { sendWhatsappMedia } = await import('@/lib/inbox/wa-media');
    const sent = () => fakeSent(`inbox-${account.id}`);
    const before = sent().length;
    await sendWhatsappMedia(w.owner.id, threadId, { data: SCRIPT, mimetype: 'text/javascript', filename: 'something.gs', size: SCRIPT.length });
    const out = sent().slice(before);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: 'media', media: { kind: 'document', mimetype: 'application/octet-stream', filename: 'something.gs' } });
  });

  it('el documento que llega: solo la dueña lo baja, como descarga', async () => {
    vi.stubEnv('GROUPS_FAKE', '1');
    const { GET } = await import('@/lib/routes/inbox/media/[id]/route');
    const get = (user: SessionUser | null) => {
      session.user = user;
      return GET(new Request(`http://localhost/api/inbox/media/${inboundId}`), { params: Promise.resolve({ id: inboundId }) });
    };
    expect((await get(null)).status).toBe(401);
    expect([403, 404]).toContain((await get(asOwner(w.stranger))).status);
    expect([403, 404]).toContain((await get(asMember(w.owner, w.member))).status);
    const res = await get(asOwner(w.owner));
    expect(res.status).toBe(200);
    expectDownloadOnly(res, 'script.gs');
    expect((await res.text()).startsWith('function main()')).toBe(true);
  });
});
