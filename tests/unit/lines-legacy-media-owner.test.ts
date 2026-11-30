/**
 * Lines: un mensaje con un archivo de antes (Blob público o /uploads de este servidor) se sirve, se transcribe o se
 * usa como sticker solo si la migración lo registró como de este workspace. Sin registro (o de otro), no se lee: la
 * ruta responde que ya no está y los lectores devuelven nada. URLs y datos inventados.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
// Sin el módulo original (la ruta de la media lo importa en ciclo con file-attachments): solo lo que usa este camino.
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role: string }) => u.role === 'owner' || u.role === 'admin',
  userCanUseApp: () => true,
  hasAllApps: () => true,
  workspaceTeamId: async () => null,
}));

const { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats, listMessages } = await import('@/lib/groups');
const { readStoredUpload } = await import('@/lib/wa-stickers');
const { localUploadPath } = await import('@/lib/uploads');
const { GET } = await import('@/lib/routes/groups/media/[id]/route');

const written: string[] = [];
afterAll(() => {
  for (const f of written) rmSync(f, { force: true });
});
afterEach(() => {
  session.user = null;
  vi.unstubAllEnvs();
});

async function register(url: string, ws: string) {
  const key = url.startsWith('/') ? url.slice(1) : new URL(url).pathname.slice(1);
  await getDb()
    .prepare(
      `INSERT OR IGNORE INTO stored_files (id, workspace_id, user_id, app, folder, access, scope, ref, name, mime, size, header, legacy_key, created_at)
       VALUES (?, ?, NULL, 'groups', 'chat', 'internal', NULL, ?, 'x', 'image/webp', 4, NULL, ?, ?)`,
    )
    .run(`legacy-${Math.random().toString(36).slice(2)}`, ws, `legacy:${url}`, key, new Date().toISOString());
}

function localFile(url: string, data = 'RIFF') {
  const file = localUploadPath(url, 'chat')!;
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, data);
  written.push(file);
}

let ws = '';
let other = '';
let messageId = '';

beforeAll(async () => {
  vi.stubEnv('GROUPS_FAKE', '1');
  const u = await makeUser('lines-legacy-own');
  ws = u.id;
  other = (await makeUser('lines-legacy-other')).id;
  const n = await createNumber(ws, ws, { provider: 'fake' });
  await connectNumber(ws, n.id);
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected' WHERE id = ?").run(n.id);
  const number = (await getNumberRowById(n.id))!;
  await ingestEvents(number, [
    { type: 'message', chatId: '5491155550077@s.whatsapp.net', isGroup: false, fromMe: false, senderPhone: '5491155550077', senderName: 'Ana Prueba', body: 'hola', providerMessageId: 'leg-1', timestamp: new Date().toISOString() },
  ]);
  const [chat] = (await listChats(ws, ws, {})).rows;
  messageId = (await listMessages(ws, chat.id, { limit: 5 }))[0].id;
  vi.unstubAllEnvs();
});

async function serveWith(url: string) {
  await getDb().prepare("UPDATE groups_messages SET media_url = ?, media_type = 'image/webp', media_name = 'x.webp' WHERE id = ?").run(url, messageId);
  session.user = { ...((await getDb().prepare('SELECT * FROM users WHERE id = ?').get(ws)) as object), role: 'owner', apps: '*' };
  return GET(new Request(`http://localhost/api/groups/media/${messageId}`), { params: Promise.resolve({ id: messageId }) });
}

describe('Lines: archivos de antes, solo con registro de este workspace', () => {
  it('la ruta de la media: sin registro o de otro workspace, 410; registrado acá, se sirve', async () => {
    const loose = '/uploads/chat/aaaaaaaa-1111-2222-3333-444444444401-suelto.webp';
    localFile(loose);
    expect((await serveWith(loose)).status).toBe(410);
    const theirs = '/uploads/chat/aaaaaaaa-1111-2222-3333-444444444402-ajeno.webp';
    localFile(theirs);
    await register(theirs, other);
    expect((await serveWith(theirs)).status).toBe(410);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    expect((await serveWith('https://store1.public.blob.vercel-storage.com/chat/aaaaaaaa-1111-2222-3333-444444444403-x.webp')).status).toBe(410);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
    const mine = '/uploads/chat/aaaaaaaa-1111-2222-3333-444444444404-mio.webp';
    localFile(mine, 'RIFFmio');
    await register(mine, ws);
    const ok = await serveWith(mine);
    expect(ok.status).toBe(200);
    expect(Buffer.from(await ok.arrayBuffer()).toString()).toBe('RIFFmio');
  });

  it('stickers (readStoredUpload): sin registro o de otro, nada; registrado acá, los bytes', async () => {
    const loose = '/uploads/chat/bbbbbbbb-1111-2222-3333-444444444401-suelto.webp';
    localFile(loose);
    expect(await readStoredUpload(loose, { workspaceId: ws })).toBeNull();
    const theirs = '/uploads/chat/bbbbbbbb-1111-2222-3333-444444444402-ajeno.webp';
    localFile(theirs);
    await register(theirs, other);
    expect(await readStoredUpload(theirs, { workspaceId: ws })).toBeNull();
    const mine = '/uploads/chat/bbbbbbbb-1111-2222-3333-444444444403-mio.webp';
    localFile(mine, 'RIFFok');
    await register(mine, ws);
    expect((await readStoredUpload(mine, { workspaceId: ws }))?.toString()).toBe('RIFFok');
    // Un Blob público sin registro (también uno bajo uploads/, que no tiene clave) no se pide por la red.
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    expect(await readStoredUpload('https://store1.public.blob.vercel-storage.com/chat/bbbbbbbb-0000-0000-0000-000000000009-s.webp', { workspaceId: ws })).toBeNull();
    expect(await readStoredUpload('https://store1.public.blob.vercel-storage.com/uploads/chat/s.webp', { workspaceId: ws })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('transcripción: un audio de antes sin registro no se lee', async () => {
    const loose = '/uploads/chat/cccccccc-1111-2222-3333-444444444401-audio.ogg';
    localFile(loose, 'OggS');
    await getDb().prepare("UPDATE groups_messages SET media_url = ?, media_type = 'audio/ogg', media_name = 'a.ogg' WHERE id = ?").run(loose, messageId);
    const { linesTranscript } = await import('@/lib/groups-transcript');
    const r = (await linesTranscript(ws, messageId, true)) as { status: string; text: string; error?: string };
    // Falla porque el archivo no se lee (media_gone), no más adelante en la transcripción.
    expect(r).toMatchObject({ status: 'failed', text: '', error: 'media_gone' });
  });
});
