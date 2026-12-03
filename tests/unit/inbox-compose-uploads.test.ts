/**
 * Inbox: lo subido para mandar que nunca salió se borra. Al sacarlo de la lista o cerrar el correo (DELETE
 * /api/inbox/upload, solo lo propio, de Inbox y que ningún programado use) y, lo que quede, con el barrido del cron
 * a los tres días. Lo que Inbox guarda para mostrar (otra carpeta) no se toca. Datos inventados.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { fileRowForUrl } from '@/lib/files/store';
import { saveUpload } from '@/lib/uploads';
import { discardComposeUploads, sweepComposeUploads } from '@/lib/inbox/compose-uploads';
import { asMember, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

let w: AccessWorkspace;
const exists = async (url: string) => !!(await fileRowForUrl(url));
const upload = (name: string, userId: string, folder: 'inbox' | 'chat' = 'inbox') =>
  saveUpload(folder, name, 'application/pdf', Buffer.from(`contenido ${name}`), { workspaceId: w.owner.id, userId, ...(folder === 'inbox' ? { app: 'inbox', access: 'user' as const } : {}) });
const age = async (url: string, hours: number) => {
  const row = (await fileRowForUrl(url))!;
  await getDb().prepare('UPDATE stored_files SET created_at = ? WHERE id = ?').run(new Date(Date.now() - hours * 3_600_000).toISOString(), row.id);
};

beforeAll(async () => {
  w = await workspaceWithMember('compose-up');
});
afterEach(() => {
  session.user = null;
});

/** Un programado pendiente que usa ese archivo. */
async function scheduledWith(url: string, status = 'pending') {
  const { createAccount, upsertThread } = await import('@/lib/inbox/core');
  const account = await createAccount(w.member.id, { kind: 'whatsapp', provider: 'fake', label: 'WhatsApp' });
  const thread = await upsertThread(account, { externalId: `1555000${Math.floor(Math.random() * 9000 + 1000)}@s.whatsapp.net`, kind: 'dm', handle: '15550001234' });
  const now = new Date().toISOString();
  await getDb()
    .prepare(
      `INSERT INTO inbox_scheduled (id, owner_id, thread_id, body, send_at, status, media_url, media_type, media_name, created_at, updated_at)
       VALUES (?, ?, ?, '', ?, ?, ?, 'application/pdf', 'x.pdf', ?, ?)`,
    )
    .run(`sch-${Math.random().toString(36).slice(2)}`, w.member.id, thread.id, now, status, url, now, now);
}

describe('borrar lo subido que no se manda', () => {
  it('solo lo propio, de Inbox y que ningún programado vigente use', async () => {
    const mine = await upload('mio.pdf', w.member.id);
    const theirs = await upload('ajeno.pdf', w.friend.id);
    const otherFolder = await upload('chat.pdf', w.member.id, 'chat');
    const scheduled = await upload('programado.pdf', w.member.id);
    await scheduledWith(scheduled);
    expect(await discardComposeUploads(w.member.id, [mine, theirs, otherFolder, scheduled, '/uploads/inbox/x.pdf', 42])).toBe(1);
    expect(await exists(mine)).toBe(false);
    expect(await exists(theirs)).toBe(true);
    expect(await exists(otherFolder)).toBe(true);
    expect(await exists(scheduled)).toBe(true);
  });

  it('DELETE /api/inbox/upload: anónimo 401; otra persona no borra lo ajeno; la dueña sí', async () => {
    const { DELETE } = await import('@/app/api/inbox/upload/route');
    const url = await upload('dialogo.pdf', w.member.id);
    const call = () => DELETE(new Request('http://localhost/api/inbox/upload', { method: 'DELETE', body: JSON.stringify({ urls: [url] }), headers: { 'content-type': 'application/json' } }));
    expect((await call()).status).toBe(401);
    session.user = asMember(w.owner, w.friend);
    expect(await (await call()).json()).toEqual({ deleted: 0 });
    expect(await exists(url)).toBe(true);
    session.user = asMember(w.owner, w.member);
    expect(await (await call()).json()).toEqual({ deleted: 1 });
    expect(await exists(url)).toBe(false);
  });

  it('el barrido: lo de Inbox de más de un día que nada usa; lo reciente, lo programado y lo de otra carpeta quedan', async () => {
    const old = await upload('viejo.pdf', w.member.id);
    const recent = await upload('reciente.pdf', w.member.id);
    const failedSched = await upload('fallido.pdf', w.member.id);
    const sentSched = await upload('ya-salio.pdf', w.member.id);
    const otherFolder = await upload('otro.pdf', w.member.id, 'chat');
    const sendingSched = await upload('saliendo.pdf', w.member.id);
    for (const u of [old, failedSched, sentSched, otherFolder, sendingSched]) await age(u, 80);
    await age(recent, 30);
    await scheduledWith(failedSched, 'failed');
    await scheduledWith(sentSched, 'sent');
    await scheduledWith(sendingSched, 'sending');
    // Dos corridas a la vez: cada archivo se borra una sola vez (lo reclama la que borra su fila).
    const [a, b] = await Promise.all([sweepComposeUploads(), sweepComposeUploads()]);
    expect(a + b).toBeGreaterThanOrEqual(2);
    expect(await exists(old)).toBe(false);
    expect(await exists(sentSched)).toBe(false);
    expect(await exists(recent)).toBe(true);
    expect(await exists(failedSched)).toBe(true);
    expect(await exists(otherFolder)).toBe(true);
    expect(await exists(sendingSched)).toBe(true);
  });

  it('otro workspace no borra lo de esta persona', async () => {
    const url = await upload('ws.pdf', w.member.id);
    expect(await discardComposeUploads(w.stranger.id, [url])).toBe(0);
    expect(await exists(url)).toBe(true);
  });
});
