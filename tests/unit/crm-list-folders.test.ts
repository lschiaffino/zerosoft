/**
 * CRM: carpetas de listas (como las de HubSpot). Lo puro de la pantalla
 * (qué carpeta está abierta, qué listas entran, conteos), y las rutas:
 * crear, renombrar y borrar carpetas (las listas quedan sin carpeta), mover
 * varias listas, crear una lista en una carpeta. Acceso: anónimo, otro
 * workspace, compañero y owner; y la privacidad de las listas no cambia (una
 * lista que la persona no ve no se mueve). Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCustomField, createList } from '@/lib/crm';
import { MEMBER_SUBJECT, setFieldPermissions, sessionFieldViewer } from '@/lib/crm-field-perms';
import { listsForViewer } from '@/lib/crm-list-access';
import { cleanFolderName, listFolders, MAX_LIST_FOLDERS } from '@/lib/crm-list-folders';
import { ALL_FOLDERS, UNFILED, folderCounts, resolveFolderKey, rowsInFolder } from '@/components/crm/listFolders';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const folderRoute = await import('@/app/api/crm/list-folders/route');
const listsRoute = await import('@/app/api/crm/lists/route');
const listRoute = await import('@/lib/routes/crm/lists/[id]/route');

beforeEach(() => {
  session.user = null;
});

const req = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const F = 'http://x/api/crm/list-folders';
const L = 'http://x/api/crm/lists';

async function folderOf(listId: string): Promise<string | null> {
  const row = (await getDb().prepare('SELECT folder_id FROM crm_lists WHERE id = ?').get(listId)) as { folder_id: string | null };
  return row.folder_id;
}

async function newFolder(name: string): Promise<{ id: string; name: string }> {
  const res = await folderRoute.POST(req(F, 'POST', { name }));
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; name: string };
}

describe('pantalla: carpeta abierta, filas y conteos', () => {
  const folders = [{ id: 'f1' }, { id: 'f2' }];
  const rows = [
    { id: 'a', folderId: 'f1' },
    { id: 'b', folderId: null },
    { id: 'c', folderId: 'f1' },
  ];

  it('?folder= abre una carpeta que existe, Sin carpeta o, si no, Todas', () => {
    expect(resolveFolderKey(null, folders)).toBe(ALL_FOLDERS);
    expect(resolveFolderKey('none', folders)).toBe(UNFILED);
    expect(resolveFolderKey('f2', folders)).toBe('f2');
    expect(resolveFolderKey('gone', folders)).toBe(ALL_FOLDERS);
  });

  it('filas de cada carpeta y conteos', () => {
    expect(rowsInFolder(rows, ALL_FOLDERS).map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(rowsInFolder(rows, UNFILED).map((r) => r.id)).toEqual(['b']);
    expect(rowsInFolder(rows, 'f1').map((r) => r.id)).toEqual(['a', 'c']);
    expect(rowsInFolder(rows, 'f2')).toEqual([]);
    const counts = folderCounts(rows);
    expect(counts.get('f1')).toBe(2);
    expect(counts.get(null)).toBe(1);
    expect(counts.get('f2')).toBeUndefined();
  });

  it('nombre limpio', () => {
    expect(cleanFolderName('  Q1   events ')).toBe('Q1 events');
    expect(cleanFolderName('x'.repeat(100))).toHaveLength(80);
  });
});

describe('rutas de carpetas', () => {
  it('anónimo no entra; un compañero crea, renombra y borra; nombres repetidos no', async () => {
    const w = await workspaceWithMember('lfold-crud');
    expect((await folderRoute.GET()).status).toBe(401);
    expect((await folderRoute.POST(req(F, 'POST', { name: 'Events' }))).status).toBe(401);

    session.user = asMember(w.owner, w.member);
    const events = await newFolder('  Events ');
    expect(events.name).toBe('Events');
    // Mismo nombre (sin importar mayúsculas): 409 con código.
    const dup = await folderRoute.POST(req(F, 'POST', { name: 'events' }));
    expect(dup.status).toBe(409);
    expect(await dup.json()).toEqual({ error: 'folder_exists' });
    const empty = await folderRoute.POST(req(F, 'POST', { name: '   ' }));
    expect(empty.status).toBe(400);
    expect(await empty.json()).toEqual({ error: 'missing_name' });

    const webinars = await newFolder('Webinars');
    const renamed = await folderRoute.PATCH(req(F, 'PATCH', { id: webinars.id, name: 'Archive' }));
    expect(renamed.status).toBe(200);
    expect(((await renamed.json()) as { name: string }).name).toBe('Archive');
    expect((await folderRoute.PATCH(req(F, 'PATCH', { id: webinars.id, name: 'EVENTS' }))).status).toBe(409);

    // El owner ve las mismas carpetas (son del workspace), por nombre.
    session.user = asOwner(w.owner);
    const rows = ((await (await folderRoute.GET()).json()) as { rows: Array<{ name: string }> }).rows;
    expect(rows.map((r) => r.name)).toEqual(['Archive', 'Events']);

    expect((await folderRoute.DELETE(req(`${F}?id=${webinars.id}`, 'DELETE'))).status).toBe(204);
    expect((await folderRoute.DELETE(req(`${F}?id=${webinars.id}`, 'DELETE'))).status).toBe(404);
    expect((await listFolders(w.owner.id)).map((f) => f.name)).toEqual(['Events']);
  });

  it('otro workspace no ve, renombra, borra ni usa las carpetas', async () => {
    const w = await workspaceWithMember('lfold-other');
    session.user = asOwner(w.owner);
    const folder = await newFolder('Partners');
    const list = await createList(w.owner.id, { name: 'Leads', kind: 'static' });

    session.user = asOwner(w.stranger);
    expect(((await (await folderRoute.GET()).json()) as { rows: unknown[] }).rows).toEqual([]);
    expect((await folderRoute.PATCH(req(F, 'PATCH', { id: folder.id, name: 'Mine' }))).status).toBe(404);
    expect((await folderRoute.DELETE(req(`${F}?id=${folder.id}`, 'DELETE'))).status).toBe(404);
    // Su propia lista no entra en una carpeta ajena; una lista ajena no se mueve.
    const own = await createList(w.stranger.id, { name: 'Own', kind: 'static' });
    const intoForeign = await listsRoute.PATCH(req(L, 'PATCH', { ids: [own.id], folderId: folder.id }));
    expect(intoForeign.status).toBe(400);
    expect(await intoForeign.json()).toEqual({ error: 'folder_not_found' });
    const strangerFolder = await newFolder('Stranger');
    const foreignList = await listsRoute.PATCH(req(L, 'PATCH', { ids: [list.id], folderId: strangerFolder.id }));
    expect(await foreignList.json()).toEqual({ moved: 0 });
    expect(await folderOf(list.id)).toBeNull();
    expect((await listsRoute.POST(req(L, 'POST', { name: 'X', folderId: folder.id }))).status).toBe(400);
    expect((await listFolders(w.owner.id)).map((f) => f.name)).toEqual(['Partners']);
  });

  it(`tope de ${MAX_LIST_FOLDERS} carpetas por workspace`, async () => {
    const w = await workspaceWithMember('lfold-cap');
    const db = getDb();
    for (let i = 0; i < MAX_LIST_FOLDERS; i++) {
      await db.prepare('INSERT INTO crm_list_folders (id, user_id, name) VALUES (?, ?, ?)').run(`cap-${w.owner.id}-${i}`, w.owner.id, `F${i}`);
    }
    session.user = asOwner(w.owner);
    const res = await folderRoute.POST(req(F, 'POST', { name: 'One more' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'too_many_folders' });
  });
});

describe('mover listas', () => {
  it('varias a una carpeta, a otra y a ninguna; una nueva se crea en la carpeta; borrar la carpeta las deja sin carpeta', async () => {
    const w = await workspaceWithMember('lfold-move');
    session.user = asMember(w.owner, w.member);
    const events = await newFolder('Events');
    const archive = await newFolder('Archive');
    const a = await createList(w.owner.id, { name: 'A', kind: 'static' });
    const b = await createList(w.owner.id, { name: 'B', kind: 'static' });

    const moved = await listsRoute.PATCH(req(L, 'PATCH', { ids: [a.id, b.id, a.id], folderId: events.id }));
    expect(await moved.json()).toEqual({ moved: 2 });
    expect([await folderOf(a.id), await folderOf(b.id)]).toEqual([events.id, events.id]);

    // Una sola desde su ficha (PATCH de la lista) y otra a ninguna.
    const one = await listRoute.PATCH(req(`${L}/${a.id}`, 'PATCH', { folderId: archive.id }), { params: Promise.resolve({ id: a.id }) });
    expect(one.status).toBe(200);
    expect(await folderOf(a.id)).toBe(archive.id);
    const foreign = await listRoute.PATCH(req(`${L}/${a.id}`, 'PATCH', { folderId: 'nope' }), { params: Promise.resolve({ id: a.id }) });
    expect(foreign.status).toBe(400);
    await listsRoute.PATCH(req(L, 'PATCH', { ids: [b.id], folderId: null }));
    expect(await folderOf(b.id)).toBeNull();

    // Lista nueva dentro de una carpeta.
    const created = await listsRoute.POST(req(L, 'POST', { name: 'C', kind: 'static', folderId: archive.id }));
    expect(created.status).toBe(201);
    const c = (await created.json()) as { id: string; folder_id: string | null };
    expect(c.folder_id).toBe(archive.id);

    // Borrar Archive: A y C quedan sin carpeta, nada se borra.
    expect((await folderRoute.DELETE(req(`${F}?id=${archive.id}`, 'DELETE'))).status).toBe(204);
    expect([await folderOf(a.id), await folderOf(c.id)]).toEqual([null, null]);
    const lists = await listsForViewer(sessionFieldViewer(session.user!), undefined);
    expect(lists.map((l) => l.name).sort()).toEqual(['A', 'B', 'C']);

    // Cuerpos inválidos.
    expect((await listsRoute.PATCH(req(L, 'PATCH', { ids: [], folderId: events.id }))).status).toBe(400);
    expect((await listsRoute.PATCH(req(L, 'PATCH', { ids: [a.id] }))).status).toBe(400);
    session.user = null;
    expect((await listsRoute.PATCH(req(L, 'PATCH', { ids: [a.id], folderId: null }))).status).toBe(401);
  });

  it('la carpeta no cambia quién ve qué: una lista que filtra por un campo oculto no se le mueve ni se le muestra', async () => {
    const w = await workspaceWithMember('lfold-priv');
    const salary = await createCustomField(w.owner.id, { entity: 'contacts', name: 'salary', label: 'Salary band', type: 'select', options: ['Low', 'High'] });
    await setFieldPermissions(w.owner.id, salary.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
    const hidden = await createList(w.owner.id, { name: 'High earners', kind: 'dynamic', filter: { filters: [{ f: 'custom:salary', o: 'is', v: 'High' }] } });
    const open = await createList(w.owner.id, { name: 'Newsletter', kind: 'static' });

    session.user = asOwner(w.owner);
    const folder = await newFolder('Finance');
    // El member intenta mover las dos: solo se mueve la que ve.
    session.user = asMember(w.owner, w.member);
    const res = await listsRoute.PATCH(req(L, 'PATCH', { ids: [hidden.id, open.id], folderId: folder.id }));
    expect(await res.json()).toEqual({ moved: 1 });
    expect(await folderOf(hidden.id)).toBeNull();
    expect(await folderOf(open.id)).toBe(folder.id);
    // Tampoco la mueve una por una (404, como si no existiera).
    const single = await listRoute.PATCH(req(`${L}/${hidden.id}`, 'PATCH', { folderId: folder.id }), { params: Promise.resolve({ id: hidden.id }) });
    expect(single.status).toBe(404);

    // El owner la pone en la carpeta: el member sigue sin verla en el índice (y la carpeta no la cuenta para él).
    session.user = asOwner(w.owner);
    await listsRoute.PATCH(req(L, 'PATCH', { ids: [hidden.id], folderId: folder.id }));
    const memberView = await listsForViewer(sessionFieldViewer(asMember(w.owner, w.member)), undefined);
    expect(memberView.map((l) => l.name)).toEqual(['Newsletter']);
    expect(folderCounts(memberView.map((l) => ({ folderId: l.folder_id }))).get(folder.id)).toBe(1);

    // Borrar la carpeta desde el member deja sin carpeta también la que no ve.
    session.user = asMember(w.owner, w.member);
    expect((await folderRoute.DELETE(req(`${F}?id=${folder.id}`, 'DELETE'))).status).toBe(204);
    expect(await folderOf(hidden.id)).toBeNull();
  });
});
