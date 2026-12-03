/**
 * Archivos de Inbox y Lines de una versión anterior (/uploads/... local o Blob público): no tienen dueño salvo que la
 * migración los haya registrado. Sin registro (o registrados a otra persona) no se leen ni se borran: lo que los usa
 * falla con media_reattach ("volvé a adjuntarlo"). URLs y datos inventados.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { ownedLegacyRow } from '@/lib/files/store';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deleteOwnedUploads, localUploadPath } from '@/lib/uploads';
import { readInboxMedia } from '@/lib/inbox/schedule';
import { sendScheduled } from '@/lib/inbox/send';
import { workspaceWithMember, type AccessWorkspace } from './access-helpers';

const LOCAL = '/uploads/inbox/11111111-2222-3333-4444-555555555555-plano.pdf';
const BLOB = 'https://store1.public.blob.vercel-storage.com/inbox/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee-foto.jpg';
const LINES_LOCAL = '/uploads/chat/99999999-8888-7777-6666-555555555555-audio.ogg';

let w: AccessWorkspace;

/** Registra un archivo de antes como lo hace la migración (stored_files con legacy_key). */
async function register(url: string, workspaceId: string, userId: string | null, folder: string, size = 1) {
  const key = url.startsWith('/') ? url.slice(1) : new URL(url).pathname.slice(1);
  await getDb()
    .prepare(
      `INSERT OR IGNORE INTO stored_files (id, workspace_id, user_id, app, folder, access, scope, ref, name, mime, size, header, legacy_key, created_at)
       VALUES (?, ?, ?, ?, ?, 'user', NULL, ?, 'x', 'application/octet-stream', ?, NULL, ?, ?)`,
    )
    .run(`legacy-${Math.random().toString(36).slice(2)}`, workspaceId, userId, folder === 'inbox' ? 'inbox' : 'groups', folder, `legacy:${url}`, size, key, new Date().toISOString());
}

beforeAll(async () => {
  w = await workspaceWithMember('legacy-media');
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Los archivos que el test escribe en la carpeta de subidas, para borrarlos al final. */
const written: string[] = [];
afterAll(() => {
  for (const f of written) rmSync(f, { force: true });
});

describe('archivos de antes: dueño solo por registro', () => {
  it('ownedLegacyRow: sin registro null; registrado a otra persona o workspace null; al dueño, la fila', async () => {
    expect(await ownedLegacyRow(LOCAL, { userId: w.member.id })).toBeNull();
    await register(BLOB, w.owner.id, w.friend.id, 'inbox');
    expect(await ownedLegacyRow(BLOB, { userId: w.member.id })).toBeNull();
    expect(await ownedLegacyRow(BLOB, { userId: w.friend.id })).toMatchObject({ user_id: w.friend.id });
    await register(LINES_LOCAL, w.owner.id, null, 'chat');
    expect(await ownedLegacyRow(LINES_LOCAL, { workspaceId: w.stranger.id })).toBeNull();
    expect(await ownedLegacyRow(LINES_LOCAL, { workspaceId: w.owner.id })).toMatchObject({ workspace_id: w.owner.id });
    // Variantes que no tienen que encontrar la fila: con consulta, con "..", absoluta a otro host, mayúsculas.
    for (const v of [`${LINES_LOCAL}?x=1`, '/uploads/chat/../chat/99999999-8888-7777-6666-555555555555-audio.ogg', `https://evil.example${LINES_LOCAL}`, LINES_LOCAL.toUpperCase()]) {
      expect(await ownedLegacyRow(v, { workspaceId: w.owner.id })).toBeNull();
    }
  });

  it('readInboxMedia: uno de antes sin registro, o de otra persona, no se lee (media_reattach)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await expect(readInboxMedia(LOCAL, w.member.id)).rejects.toMatchObject({ code: 'media_reattach' });
    await expect(readInboxMedia(BLOB, w.member.id)).rejects.toMatchObject({ code: 'media_reattach' });
    // Nunca se pide el Blob público por la red.
    expect(fetchSpy).not.toHaveBeenCalled();
    // Uno de antes registrado como de esta persona y de Inbox sí se lee (por su fila).
    const ownUrl = '/uploads/inbox/bbbbbbbb-0000-0000-0000-000000000001-propio.pdf';
    const ownFile = localUploadPath(ownUrl, 'inbox')!;
    mkdirSync(path.dirname(ownFile), { recursive: true });
    writeFileSync(ownFile, 'propio');
    written.push(ownFile);
    await register(ownUrl, w.owner.id, w.member.id, 'inbox', 'propio'.length);
    expect((await readInboxMedia(ownUrl, w.member.id)).toString()).toBe('propio');
    // Registrado a la persona pero de otra carpeta: no se lee desde Inbox.
    const chatUrl = '/uploads/inbox/bbbbbbbb-0000-0000-0000-000000000002-otra.pdf';
    await register(chatUrl, w.owner.id, w.member.id, 'chat');
    await expect(readInboxMedia(chatUrl, w.member.id)).rejects.toMatchObject({ code: 'media_reattach' });
    // Una URL cualquiera tampoco.
    await expect(readInboxMedia('https://example.test/x.pdf', w.member.id)).rejects.toMatchObject({ code: 'media_unavailable' });
  });

  it('deleteOwnedUploads: lo de antes sin registro o ajeno queda; lo registrado al dueño se borra', async () => {
    // Archivos locales de antes, de verdad en el disco.
    const mine = '/uploads/inbox/aaaaaaaa-0000-0000-0000-000000000001-mio.pdf';
    const theirs = '/uploads/inbox/aaaaaaaa-0000-0000-0000-000000000002-ajeno.pdf';
    const loose = '/uploads/inbox/aaaaaaaa-0000-0000-0000-000000000003-suelto.pdf';
    for (const u of [mine, theirs, loose]) {
      const file = localUploadPath(u, 'inbox')!;
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, 'x');
      written.push(file);
    }
    await register(mine, w.owner.id, w.member.id, 'inbox');
    await register(theirs, w.owner.id, w.friend.id, 'inbox');
    await deleteOwnedUploads({ userId: w.member.id }, [mine, theirs, loose], { folder: 'inbox' });
    expect(existsSync(localUploadPath(mine, 'inbox')!)).toBe(false);
    // Su registro tampoco queda.
    expect(await ownedLegacyRow(mine, { userId: w.member.id })).toBeNull();
    expect(existsSync(localUploadPath(theirs, 'inbox')!)).toBe(true);
    expect(existsSync(localUploadPath(loose, 'inbox')!)).toBe(true);
    // De otra carpeta, aunque sea suyo, tampoco desde Inbox.
    await deleteOwnedUploads({ userId: w.friend.id }, [theirs], { folder: 'chat' });
    expect(existsSync(localUploadPath(theirs, 'inbox')!)).toBe(true);
  });

  it('un programado de WhatsApp con un archivo de antes falla con "volvé a adjuntarlo" y el archivo no se toca', async () => {
    const { createAccount, upsertThread } = await import('@/lib/inbox/core');
    const account = await createAccount(w.member.id, { kind: 'whatsapp', provider: 'fake', label: 'WhatsApp' });
    await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(account.id);
    const thread = await upsertThread(account, { externalId: '15550007001@s.whatsapp.net', kind: 'dm', handle: '15550007001' });
    const id = `sch-${Math.random().toString(36).slice(2)}`;
    const now = new Date().toISOString();
    await getDb()
      .prepare(
        `INSERT INTO inbox_scheduled (id, owner_id, thread_id, body, send_at, status, media_url, media_type, media_name, created_at, updated_at)
         VALUES (?, ?, ?, '', ?, 'pending', ?, 'application/pdf', 'plano.pdf', ?, ?)`,
      )
      .run(id, w.member.id, thread.id, now, LOCAL, now, now);
    expect(await sendScheduled(id, new Date(Date.now() + 1000), true)).toBe('failed');
    const row = (await getDb().prepare('SELECT status, error FROM inbox_scheduled WHERE id = ?').get(id)) as { status: string; error: string };
    expect(row).toMatchObject({ status: 'failed', error: 'media_reattach' });
  });
});
