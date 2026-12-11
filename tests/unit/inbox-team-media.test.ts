/**
 * Inbox, hilo compartido con el equipo: quien lo recibe ve sus archivos (fotos, documentos, el correo con formato y
 * sus imágenes, los adjuntos) por /api/inbox/media/<id>, con el permiso mirado en cada pedido (lib/inbox/team.ts
 * mediaOwnerFor). Nadie más los ve, dejar de compartir los corta y lo que es solo de la dueña (guardar la vista
 * previa, "ver una vez", mensajes ocultos, un adjunto grande en su cuenta de correo) sigue siendo suyo. Datos
 * inventados (INBOX_FAKE=1).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { addMessage, createAccount, getAccount, upsertThread } from '@/lib/inbox/core';
import { connectFakeGmail, syncGmail } from '@/lib/inbox/gmail';
import { storeMedia } from '@/lib/inbox/media-store';
import { mediaOwnerFor, shareThread, sharedThreadView, unshareThread } from '@/lib/inbox/team';
import { asMember, asOwner, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

// Un PNG de 1×1.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const THUMB = `data:image/jpeg;base64,${Buffer.from('thumb').toString('base64')}`;

let w: AccessWorkspace;
let waThread = '';
let photo = '';
let once = '';
let hidden = '';
let mailThread = '';
let mailWithAtts = '';
let mailHtmlThread = '';
let mailHtml = '';

async function idOf(threadId: string, externalId: string): Promise<string> {
  const r = (await getDb().prepare('SELECT id FROM inbox_messages WHERE thread_id = ? AND external_id = ?').get(threadId, externalId)) as { id: string };
  return r.id;
}

async function get(id: string, q = '') {
  const { GET } = await import('@/lib/routes/inbox/media/[id]/route');
  return GET(new Request(`http://localhost/api/inbox/media/${id}${q}`), { params: Promise.resolve({ id }) });
}

beforeAll(async () => {
  vi.stubEnv('INBOX_FAKE', '1');
  w = await workspaceWithMember('ib-team-media');
  const wa = await createAccount(w.owner.id, { kind: 'whatsapp', provider: 'fake' });
  const c = await upsertThread(wa, { externalId: '15550001111@s.whatsapp.net', kind: 'dm', title: 'Demo client', handle: '15550001111' });
  waThread = c.id;
  await addMessage(c, { externalId: 'p1', fromMe: false, body: 'Photo of the issue', mediaType: 'image', mediaName: 'issue.png', mediaRef: 'ref-p1', meta: JSON.stringify({ width: 1, height: 1, mime: 'image/png', thumb: THUMB }) });
  await addMessage(c, { externalId: 'p2', fromMe: false, body: '', mediaType: 'image', mediaName: '', mediaRef: 'ref-p2', meta: JSON.stringify({ viewOnce: true, mime: 'image/png' }) });
  await addMessage(c, { externalId: 'p3', fromMe: false, body: '', mediaType: 'image', mediaName: 'hidden.png', mediaRef: 'ref-p3', meta: JSON.stringify({ mime: 'image/png' }) });
  photo = await idOf(c.id, 'p1');
  once = await idOf(c.id, 'p2');
  hidden = await idOf(c.id, 'p3');
  for (const id of [photo, once, hidden]) await storeMedia(w.owner.id, id, { data: PNG, mimetype: 'image/png', filename: 'issue.png' });
  await getDb().prepare('UPDATE inbox_messages SET hidden_at = ? WHERE id = ?').run(new Date().toISOString(), hidden);

  const gmail = await connectFakeGmail(w.owner.id);
  await syncGmail(await getAccount(w.owner.id, gmail.id));
  const t1 = (await getDb().prepare("SELECT id FROM inbox_threads WHERE owner_id = ? AND external_id = 'fake-t1'").get(w.owner.id)) as { id: string };
  const t2 = (await getDb().prepare("SELECT id FROM inbox_threads WHERE owner_id = ? AND external_id = 'fake-t2'").get(w.owner.id)) as { id: string };
  mailThread = t1.id;
  mailHtmlThread = t2.id;
  mailWithAtts = await idOf(t1.id, 'fake-t1-m1');
  mailHtml = await idOf(t2.id, 'fake-t2-m1');
  vi.unstubAllEnvs();
}, 30_000);

afterEach(() => {
  session.user = null;
  vi.unstubAllEnvs();
});

describe('archivos de un hilo compartido', () => {
  it('antes de compartir: solo la dueña; anónimo 401, el resto 404 (sin decir si existe)', async () => {
    expect((await get(photo)).status).toBe(401);
    for (const u of [asMember(w.owner, w.member), asMember(w.owner, w.friend), asOwner(w.stranger)]) {
      session.user = u;
      expect((await get(photo)).status).toBe(404);
      expect((await get(photo, '?thumb=1')).status).toBe(404);
    }
    await expect(mediaOwnerFor(w.member.id, photo)).rejects.toMatchObject({ status: 404 });
    await expect(mediaOwnerFor(w.member.id, 'ibm_nope')).rejects.toMatchObject({ status: 404 });
    session.user = asOwner(w.owner);
    const own = await get(photo);
    expect(own.status).toBe(200);
    expect(own.headers.get('cache-control')).toBe('private, max-age=3600');
  });

  it('compartido: quien lo recibe ve la foto y la miniatura, sin caché en su navegador; nadie más', async () => {
    await shareThread(w.owner.id, w.owner.id, waThread, [w.member.id]);
    session.user = asMember(w.owner, w.member);
    const res = await get(photo);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-disposition')).toMatch(/^inline/);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    expect(Buffer.from(await res.arrayBuffer()).equals(PNG)).toBe(true);
    const thumb = await get(photo, '?thumb=1');
    expect(thumb.status).toBe(200);
    expect(thumb.headers.get('cache-control')).toBe('private, no-store');
    // Otra persona del mismo workspace sin el hilo, y alguien de otro workspace: igual que antes.
    session.user = asMember(w.owner, w.friend);
    expect((await get(photo)).status).toBe(404);
    session.user = asOwner(w.stranger);
    expect((await get(photo)).status).toBe(404);
  });

  it('lo que es solo de la dueña sigue siéndolo: "ver una vez", ocultos y guardar la vista previa', async () => {
    session.user = asMember(w.owner, w.member);
    expect((await get(once)).status).toBe(404);
    expect((await get(hidden)).status).toBe(404);
    const { PUT } = await import('@/lib/routes/inbox/media/[id]/route');
    const put = await PUT(new Request(`http://localhost/api/inbox/media/${photo}`, { method: 'PUT', body: JSON.stringify({ thumb: THUMB }) }), { params: Promise.resolve({ id: photo }) });
    expect(put.status).toBe(404);
    // La dueña sí ve lo suyo.
    session.user = asOwner(w.owner);
    expect((await get(once)).status).toBe(200);
  });

  it('la vista del hilo compartido trae lo que hace falta para dibujar el archivo, sin referencias internas', async () => {
    const view = await sharedThreadView(w.member.id, waThread);
    const p = view.messages.find((m) => m.id === photo)!;
    expect(p).toMatchObject({ hasMedia: true, hasHtml: false, mediaType: 'image', media: { width: 1, height: 1, mime: 'image/png', thumb: THUMB }, attachments: [] });
    expect(JSON.stringify(p)).not.toContain('ref-p1');
    const o = view.messages.find((m) => m.id === once)!;
    expect(o).toMatchObject({ hasMedia: false, media: null });
    expect(view.messages.some((m) => m.id === hidden)).toBe(false);
  });

  it('dejar de compartir corta los archivos en el próximo pedido', async () => {
    await unshareThread(w.owner.id, waThread, w.member.id);
    session.user = asMember(w.owner, w.member);
    expect((await get(photo)).status).toBe(404);
    expect((await get(photo, '?thumb=1')).status).toBe(404);
    session.user = asOwner(w.owner);
    expect((await get(photo)).status).toBe(200);
  });

  it('salir del workspace también los corta', async () => {
    await shareThread(w.owner.id, w.owner.id, waThread, [w.friend.id]);
    session.user = asMember(w.owner, w.friend);
    expect((await get(photo)).status).toBe(200);
    // Pasa a invitada (listPeople deja afuera a las invitadas): ya no es del workspace en que se compartió.
    const inWs = "user_id = ? AND team_id IN (SELECT id FROM teams WHERE owner_id = ?)";
    const before = (await getDb().prepare(`SELECT team_id, role FROM team_members WHERE ${inWs}`).all(w.friend.id, w.owner.id)) as Array<{ team_id: string; role: string }>;
    expect(before.length).toBeGreaterThan(0);
    await getDb().prepare(`UPDATE team_members SET role = 'guest' WHERE ${inWs}`).run(w.friend.id, w.owner.id);
    try {
      expect((await get(photo)).status).toBe(404);
    } finally {
      for (const r of before) await getDb().prepare('UPDATE team_members SET role = ? WHERE team_id = ? AND user_id = ?').run(r.role, r.team_id, w.friend.id);
      await unshareThread(w.owner.id, waThread, w.friend.id);
    }
  });

  it('correo compartido: los adjuntos se bajan, uno grande no abre la cuenta de la dueña', async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    await shareThread(w.owner.id, w.owner.id, mailThread, [w.member.id]);
    session.user = asMember(w.owner, w.member);
    const att = await get(mailWithAtts, '?att=0');
    expect(att.status).toBe(200);
    expect(att.headers.get('content-disposition')).toMatch(/^attachment; filename="contrato-alquiler\.pdf"/);
    const big = await get(mailWithAtts, '?att=1');
    expect(big.status).toBe(413);
    expect(big.headers.get('location')).toBeNull();
    const view = await sharedThreadView(w.member.id, mailThread);
    expect(view.messages.find((m) => m.id === mailWithAtts)!.attachments.map((a) => a.name)).toEqual(['contrato-alquiler.pdf', 'planos-del-departamento.zip']);
    // La dueña sigue yendo a Gmail con uno grande.
    session.user = asOwner(w.owner);
    expect((await get(mailWithAtts, '?att=1')).status).toBe(302);
  });

  it('correo con formato: quien lo recibe lo ve aislado y con las imágenes del propio correo', async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    session.user = asMember(w.owner, w.member);
    expect((await get(mailHtml, '?html=1')).status).toBe(404);
    await shareThread(w.owner.id, w.owner.id, mailHtmlThread, [w.member.id]);
    const view = await sharedThreadView(w.member.id, mailHtmlThread);
    expect(view.messages.find((m) => m.id === mailHtml)).toMatchObject({ hasHtml: true });
    const res = await get(mailHtml, '?html=1');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/html/);
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
    const html = await res.text();
    expect(html).toContain('Tu resumen');
    expect(html).not.toContain('cid:firma@banco.example.test');
    await unshareThread(w.owner.id, mailHtmlThread, w.member.id);
    expect((await get(mailHtml, '?html=1')).status).toBe(404);
  });
});
