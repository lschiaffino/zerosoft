/**
 * CRM: carpetas de listas (como las de HubSpot). Lo puro de la pantalla
 * (qué carpeta está abierta, qué listas entran, conteos), y las rutas:
 * crear, renombrar y borrar carpetas (las listas quedan sin carpeta), mover
 * varias listas, crear una lista en una carpeta. Acceso: anónimo, otro
 * workspace, compañero y owner; y la privacidad de las listas no cambia (una
 * lista que la persona no ve no se mueve). Subcarpetas: el árbol, ciclos, el
 * tope de niveles y borrar una carpeta con hijas. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCustomField, createList } from '@/lib/crm';
import { MEMBER_SUBJECT, setFieldPermissions, sessionFieldViewer } from '@/lib/crm-field-perms';
import { listsForViewer } from '@/lib/crm-list-access';
import { cleanFolderName, listFolders, LIST_FOLDER_MAX_DEPTH, MAX_LIST_FOLDERS } from '@/lib/crm-list-folders';
import {
  ALL_FOLDERS,
  UNFILED,
  ancestorIds,
  canNestIn,
  childFolders,
  folderCounts,
  folderPath,
  folderTree,
  moveTargets,
  resolveFolderKey,
  rollupCounts,
  rowsInFolder,
} from '@/components/crm/listFolders';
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

describe('subcarpetas: el árbol en la pantalla', () => {
  // A ⊃ B ⊃ C; D suelta. Las listas: 2 en A, 1 en B, 3 en C, 1 sin carpeta.
  const folders = [
    { id: 'A', name: 'A', parentId: null },
    { id: 'B', name: 'B', parentId: 'A' },
    { id: 'C', name: 'C', parentId: 'B' },
    { id: 'D', name: 'D', parentId: null },
  ];
  const counts = new Map<string | null, number>([
    ['A', 2],
    ['B', 1],
    ['C', 3],
    [null, 1],
  ]);

  it('orden de lectura, plegadas, ruta e hijas', () => {
    expect(folderTree(folders).map((r) => [r.folder.id, r.depth])).toEqual([
      ['A', 0],
      ['B', 1],
      ['C', 2],
      ['D', 0],
    ]);
    expect(folderTree(folders, new Set(['B'])).map((r) => r.folder.id)).toEqual(['A', 'B', 'D']);
    expect(folderPath(folders, 'C').map((f) => f.id)).toEqual(['A', 'B', 'C']);
    expect(ancestorIds(folders, 'C')).toEqual(['A', 'B']);
    expect(childFolders(folders, null).map((f) => f.id)).toEqual(['A', 'D']);
    expect(childFolders(folders, 'A').map((f) => f.id)).toEqual(['B']);
    // Un ciclo (dato roto) no cuelga la ruta.
    const loop = [
      { id: 'x', name: 'x', parentId: 'y' },
      { id: 'y', name: 'y', parentId: 'x' },
    ];
    expect(folderPath(loop, 'x').map((f) => f.id)).toEqual(['y', 'x']);
  });

  it('plegada, una carpeta cuenta las listas de toda su rama', () => {
    const totals = rollupCounts(folders, counts);
    expect(totals.get('A')).toBe(6);
    expect(totals.get('B')).toBe(4);
    expect(totals.get('C')).toBe(3);
    expect(totals.get('D')).toBe(0);
  });

  it('destinos al mover una carpeta: ni ella, ni su rama, ni más hondo que el tope', () => {
    expect(moveTargets(folders, 'A').map((f) => f.id)).toEqual(['D']);
    // A es donde ya está (el diálogo la marca como "Está acá").
    expect(moveTargets(folders, 'B').map((f) => f.id)).toEqual(['A', 'D']);
    expect(moveTargets(folders, 'C').map((f) => f.id)).toEqual(['A', 'B', 'D']);
    expect(moveTargets(folders, 'D').map((f) => f.id)).toEqual(['A', 'B', 'C']);
    // Cuatro niveles (0..3): en una del nivel 3 no entra otra.
    const deep = [...folders, { id: 'E', name: 'E', parentId: 'C' }];
    expect(canNestIn(deep, 'C')).toBe(true);
    expect(canNestIn(deep, 'E')).toBe(false);
    expect(moveTargets(deep, 'D').map((f) => f.id)).toEqual(['A', 'B', 'C']);
    // A, con tres niveles debajo, no entra en D (quedaría de cinco).
    expect(moveTargets(deep, 'A').map((f) => f.id)).toEqual([]);
    expect(LIST_FOLDER_MAX_DEPTH).toBe(3);
  });
});

describe('subcarpetas: rutas', () => {
  const parentOf = async (id: string) =>
    ((await getDb().prepare('SELECT parent_id FROM crm_list_folders WHERE id = ?').get(id)) as { parent_id: string | null } | undefined)?.parent_id;
  const sub = async (name: string, parentId: string | null) => {
    const res = await folderRoute.POST(req(F, 'POST', { name, parentId }));
    expect(res.status).toBe(201);
    return (await res.json()) as { id: string; parent_id: string | null };
  };

  it('un compañero crea subcarpetas y las mueve; nunca dentro de sí misma ni de su rama', async () => {
    const w = await workspaceWithMember('lfold-nest');
    session.user = asMember(w.owner, w.member);
    const events = await newFolder('Events');
    const y2027 = await sub('2027', events.id);
    expect(y2027.parent_id).toBe(events.id);
    const q1 = await sub('Q1', y2027.id);
    // Los nombres siguen siendo únicos en todo el workspace.
    expect((await folderRoute.POST(req(F, 'POST', { name: 'events', parentId: y2027.id }))).status).toBe(409);

    // Ciclos: dentro de sí misma, de su hija o de su nieta.
    for (const parentId of [events.id, y2027.id, q1.id]) {
      const res = await folderRoute.PATCH(req(F, 'PATCH', { id: events.id, parentId }));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_parent_folder' });
    }
    expect(await parentOf(events.id)).toBeNull();
    // Un padre que no existe tampoco.
    expect((await folderRoute.PATCH(req(F, 'PATCH', { id: q1.id, parentId: 'nope' }))).status).toBe(400);
    expect((await folderRoute.POST(req(F, 'POST', { name: 'Orphan', parentId: 'nope' }))).status).toBe(400);

    // Mover a otra y al primer nivel; renombrar y mover a la vez.
    const archive = await newFolder('Archive');
    const moved = await folderRoute.PATCH(req(F, 'PATCH', { id: q1.id, parentId: archive.id, name: 'Q1 2027' }));
    expect(moved.status).toBe(200);
    expect(await moved.json()).toMatchObject({ name: 'Q1 2027', parent_id: archive.id });
    expect((await folderRoute.PATCH(req(F, 'PATCH', { id: q1.id, parentId: null }))).status).toBe(200);
    expect(await parentOf(q1.id)).toBeNull();
    // Sin nombre ni carpeta: cuerpo inválido.
    expect((await folderRoute.PATCH(req(F, 'PATCH', { id: q1.id }))).status).toBe(400);

    // El GET devuelve el padre de cada una.
    const rows = ((await (await folderRoute.GET()).json()) as { rows: Array<{ id: string; parent_id: string | null }> }).rows;
    expect(rows.find((r) => r.id === y2027.id)?.parent_id).toBe(events.id);
  });

  it('tope de niveles: crear y mover', async () => {
    const w = await workspaceWithMember('lfold-deep');
    session.user = asOwner(w.owner);
    let parent: string | null = null;
    const ids: string[] = [];
    for (let i = 0; i <= LIST_FOLDER_MAX_DEPTH; i++) {
      parent = (await sub(`L${i}`, parent)).id;
      ids.push(parent);
    }
    const tooDeep = await folderRoute.POST(req(F, 'POST', { name: 'Too deep', parentId: parent }));
    expect(tooDeep.status).toBe(400);
    expect(await tooDeep.json()).toEqual({ error: 'folder_too_deep' });
    // Una carpeta con una hija no entra en el último nivel.
    const top = await newFolder('Top');
    await sub('Child', top.id);
    const res = await folderRoute.PATCH(req(F, 'PATCH', { id: top.id, parentId: ids[LIST_FOLDER_MAX_DEPTH - 1] }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'folder_too_deep' });
  });

  it('otro workspace no anida en carpetas ajenas ni mueve las del otro', async () => {
    const w = await workspaceWithMember('lfold-nest-other');
    session.user = asOwner(w.owner);
    const mine = await newFolder('Mine');
    session.user = asOwner(w.stranger);
    const theirs = await newFolder('Theirs');
    expect((await folderRoute.POST(req(F, 'POST', { name: 'Inside', parentId: mine.id }))).status).toBe(400);
    expect((await folderRoute.PATCH(req(F, 'PATCH', { id: theirs.id, parentId: mine.id }))).status).toBe(400);
    expect((await folderRoute.PATCH(req(F, 'PATCH', { id: mine.id, parentId: theirs.id }))).status).toBe(404);
    expect(await parentOf(mine.id)).toBeNull();
    expect(await parentOf(theirs.id)).toBeNull();
    session.user = null;
    expect((await folderRoute.PATCH(req(F, 'PATCH', { id: mine.id, parentId: null }))).status).toBe(401);
  });

  it('borrar una carpeta con hijas: sus listas y subcarpetas suben un nivel; nada se borra', async () => {
    const w = await workspaceWithMember('lfold-nest-del');
    session.user = asMember(w.owner, w.member);
    const events = await newFolder('Events');
    const y2027 = await sub('2027', events.id);
    const q1 = await sub('Q1', y2027.id);
    const a = await createList(w.owner.id, { name: 'A', kind: 'static', folderId: y2027.id });
    const b = await createList(w.owner.id, { name: 'B', kind: 'static', folderId: q1.id });

    // 2027 estaba en Events: A y Q1 pasan a Events; B sigue en Q1.
    expect((await folderRoute.DELETE(req(`${F}?id=${y2027.id}`, 'DELETE'))).status).toBe(204);
    expect(await folderOf(a.id)).toBe(events.id);
    expect(await parentOf(q1.id)).toBe(events.id);
    expect(await folderOf(b.id)).toBe(q1.id);

    // Events era de primer nivel: A queda sin carpeta y Q1 en el primer nivel.
    expect((await folderRoute.DELETE(req(`${F}?id=${events.id}`, 'DELETE'))).status).toBe(204);
    expect(await folderOf(a.id)).toBeNull();
    expect(await parentOf(q1.id)).toBeNull();
    expect((await listFolders(w.owner.id)).map((f) => f.name)).toEqual(['Q1']);
    const lists = await listsForViewer(sessionFieldViewer(session.user!), undefined);
    expect(lists.map((l) => l.name).sort()).toEqual(['A', 'B']);
  });
});
