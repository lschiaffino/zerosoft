import { mkdtemp, realpath, rm } from 'fs/promises';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Respuestas guardadas con archivo (como las respuestas rápidas de WhatsApp Business): la respuesta rápida de Lines y
 * el snippet de Inbox llevan una foto, un video o un documento que sale con el texto.
 */

vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => null,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  userCanUseApp: () => true,
}));

const groups = await import('@/lib/groups');
const inbox = await import('@/lib/inbox/core');
const { fileRowForUrl } = await import('@/lib/files/store');
const { getDb } = await import('@/lib/db');
const { savedMediaFile, SAVED_MEDIA_MAX } = await import('@/lib/saved-reply-media');
const { makeUser } = await import('./helpers');

const photo = (name = 'menu.png', size = 64) => new File([new Uint8Array(size).fill(7)], name, { type: 'image/png' });
const rand = () => Math.random().toString(36).slice(2, 10);

async function storedUrl(table: 'groups_quick_replies' | 'inbox_snippets', id: string): Promise<string> {
  const r = (await getDb().prepare(`SELECT media_url FROM ${table} WHERE id = ?`).get(id)) as { media_url: string } | undefined;
  return r?.media_url ?? '';
}

describe('Respuestas guardadas con archivo', () => {
  let tmp: string;
  const prev = { dir: process.env.UPLOADS_DIR, blob: process.env.BLOB_READ_WRITE_TOKEN, vercel: process.env.VERCEL };

  beforeAll(async () => {
    tmp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'zs-saved-media-')));
    process.env.UPLOADS_DIR = tmp;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.FILES_BLOB_READ_WRITE_TOKEN;
    delete process.env.BLOB_PRIVATE_READ_WRITE_TOKEN;
    delete process.env.VERCEL;
  });
  afterAll(async () => {
    for (const [k, v] of [['UPLOADS_DIR', prev.dir], ['BLOB_READ_WRITE_TOKEN', prev.blob], ['VERCEL', prev.vercel]] as const) {
      if (v === undefined) delete process.env[k];
      else (process.env as Record<string, string | undefined>)[k] = v;
    }
    await rm(tmp, { recursive: true, force: true });
  });

  it('el archivo del formulario: vacío no cuenta y más de 4 MB no entra', () => {
    expect(savedMediaFile(null)).toBeNull();
    expect(savedMediaFile(new File([], 'x.png'))).toBeNull();
    expect(savedMediaFile(photo())?.name).toBe('menu.png');
    expect(() => savedMediaFile(new File([new Uint8Array(SAVED_MEDIA_MAX + 1)], 'big.pdf'))).toThrow('file_too_large');
  });

  it('Lines: una respuesta rápida lleva un archivo, el texto puede quedar vacío y al borrarla se borra el archivo', async () => {
    const ws = (await makeUser('Quick Media')).id;
    // Sin texto ni archivo no se crea; con archivo, sí.
    await expect(groups.createQuickReply(ws, { shortcut: 'menu', body: '' })).rejects.toMatchObject({ code: 'empty_message' });
    const q = await groups.createQuickReply(ws, { shortcut: 'menu', body: '' }, true);
    const withFile = await groups.setQuickReplyMedia(ws, q.id, photo());
    expect(withFile.media).toMatchObject({ name: 'menu.png', type: 'image/png', size: 64 });
    expect((await groups.listQuickReplies(ws))[0].media?.name).toBe('menu.png');
    const first = await storedUrl('groups_quick_replies', q.id);
    expect(await groups.quickReplyMediaUrl(ws, q.id)).toBe(first);
    // Otro workspace no lo ve.
    expect(await groups.quickReplyMediaUrl(`ws-qr-${rand()}`, q.id)).toBeNull();

    // Sin texto no se le saca el archivo; con texto, sí (y el archivo se borra).
    await expect(groups.setQuickReplyMedia(ws, q.id, null)).rejects.toMatchObject({ code: 'empty_message' });
    await expect(groups.updateQuickReply(ws, q.id, { shortcut: 'menu', body: '' }, 'remove')).rejects.toMatchObject({ code: 'empty_message' });

    // Cambiar el archivo borra el anterior.
    const swapped = await groups.setQuickReplyMedia(ws, q.id, photo('price-list.pdf', 32));
    expect(swapped.media?.name).toBe('price-list.pdf');
    expect(await fileRowForUrl(first)).toBeNull();

    const edited = await groups.updateQuickReply(ws, q.id, { shortcut: 'menu', body: 'Our menu' });
    expect(edited).toMatchObject({ body: 'Our menu', media: { name: 'price-list.pdf' } });
    const second = await storedUrl('groups_quick_replies', q.id);
    const cleared = await groups.setQuickReplyMedia(ws, q.id, null);
    expect(cleared.media).toBeUndefined();
    expect(await fileRowForUrl(second)).toBeNull();

    await groups.setQuickReplyMedia(ws, q.id, photo());
    const third = await storedUrl('groups_quick_replies', q.id);
    expect(await groups.deleteQuickReply(ws, q.id)).toBe(true);
    expect(await fileRowForUrl(third)).toBeNull();
  });

  it('Inbox: el archivo de un snippet lo baja quien lo creó y, compartido, su equipo; nadie más', async () => {
    const team = `ws-snip-media-${rand()}`;
    const ana = await makeUser('Ana Media');
    const beto = await makeUser('Beto Media');
    await expect(inbox.createSnippet(ana.id, { title: 'Menu', body: '' }, team)).rejects.toMatchObject({ code: 'invalid_input' });
    const s = await inbox.createSnippet(ana.id, { title: 'Menu', body: '', shortcut: 'menu' }, team, true);
    await inbox.setSnippetMedia(ana.id, s.id, photo(), team);
    expect((await inbox.listSnippets(ana.id, team))[0].media).toMatchObject({ name: 'menu.png', size: 64 });

    const url = await storedUrl('inbox_snippets', s.id);
    expect(await inbox.usableSnippetMedia(ana.id, s.id, team)).toEqual({ url, owner: ana.id });
    // Privado: el equipo no lo baja.
    expect(await inbox.usableSnippetMedia(beto.id, s.id, team)).toBeNull();
    await inbox.updateSnippet(ana.id, s.id, { shared: true }, team);
    expect(await inbox.usableSnippetMedia(beto.id, s.id, team)).toEqual({ url, owner: ana.id });
    expect(await inbox.usableSnippetMedia(beto.id, s.id, `ws-other-${rand()}`)).toBeNull();
    // Beto no le cambia el archivo.
    await expect(inbox.setSnippetMedia(beto.id, s.id, photo('x.png'), team)).rejects.toMatchObject({ code: 'not_found' });

    // Sin texto no se le saca el archivo; el texto vacío vale mientras tenga archivo.
    await expect(inbox.setSnippetMedia(ana.id, s.id, null, team)).rejects.toMatchObject({ code: 'invalid_input' });
    await inbox.updateSnippet(ana.id, s.id, { body: '' }, team);
    await expect(inbox.updateSnippet(ana.id, s.id, { body: '' }, team, 'remove')).rejects.toMatchObject({ code: 'invalid_input' });

    await inbox.deleteSnippet(ana.id, s.id);
    expect(await fileRowForUrl(url)).toBeNull();
  });
});
