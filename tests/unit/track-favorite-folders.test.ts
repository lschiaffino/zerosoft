import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  cleanFolderName,
  createFolder,
  deleteFolder,
  FOLDER_MAX,
  layoutFavorites,
  moveToFolder,
  newFolderId,
  FOLDER_ID_RE,
  placeFavorite,
  renameFolder,
  sanitizeFolders,
  stepFavorite,
  type FavoriteState,
} from '@/lib/track-favorite-folders';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));

const route = await import('@/app/api/track/favorites/route');

const patch = (body: unknown) =>
  new NextRequest('http://localhost/api/track/favorites', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }) as never;

/** El árbol como texto corto: `a`, `[Work: b c]`. */
function tree(visible: string[], s: FavoriteState): string[] {
  return layoutFavorites(visible, s).map((n) => (n.type === 'item' ? n.key : `[${n.name}: ${n.keys.join(' ')}]`));
}

const V = ['issue:a', 'plan:b', 'cycle:c', 'view:d'];
const base = (): FavoriteState => ({ order: [], folders: [] });

describe('carpetas de Favoritos (puro)', () => {
  it('sin carpetas el árbol es el orden de siempre', () => {
    expect(tree(V, base())).toEqual(V);
  });

  it('crear con un favorito pone la carpeta en su lugar y el favorito adentro', () => {
    const s = createFolder(V, base(), 'fwork01', 'Work', 'plan:b')!;
    expect(tree(V, s)).toEqual(['issue:a', '[Work: plan:b]', 'cycle:c', 'view:d']);
    expect(s.order).toEqual(['issue:a', 'folder:fwork01', 'cycle:c', 'view:d']);
  });

  it('crear sin favorito la deja vacía al final; una carpeta vacía también se ve', () => {
    const s = createFolder(V, base(), 'fempty1', 'Empty')!;
    expect(tree(V, s)).toEqual([...V, '[Empty: ]']);
  });

  it('no crea con nombre vacío, id inválido, id repetido ni pasado el máximo', () => {
    expect(createFolder(V, base(), 'fwork01', '   ')).toBeNull();
    expect(createFolder(V, base(), 'BAD ID', 'X')).toBeNull();
    const s = createFolder(V, base(), 'fwork01', 'Work')!;
    expect(createFolder(V, s, 'fwork01', 'Again')).toBeNull();
    const full: FavoriteState = { order: [], folders: Array.from({ length: FOLDER_MAX }, (_, i) => ({ id: `fmax${String(i).padStart(3, '0')}`, name: `F${i}`, keys: [] })) };
    expect(createFolder(V, full, 'fone001', 'One more')).toBeNull();
  });

  it('soltar un favorito sobre una carpeta lo mete al final; sobre uno de adentro, en ese lugar', () => {
    let s = createFolder(V, base(), 'fwork01', 'Work', 'plan:b')!;
    s = placeFavorite(V, s, 'view:d', 'folder:fwork01');
    expect(tree(V, s)).toEqual(['issue:a', '[Work: plan:b view:d]', 'cycle:c']);
    s = placeFavorite(V, s, 'issue:a', 'plan:b');
    expect(tree(V, s)).toEqual(['[Work: issue:a plan:b view:d]', 'cycle:c']);
    // Dentro de la misma carpeta se reordena como en el primer nivel.
    s = placeFavorite(V, s, 'issue:a', 'view:d');
    expect(tree(V, s)).toEqual(['[Work: plan:b view:d issue:a]', 'cycle:c']);
  });

  it('soltar uno de adentro sobre uno del primer nivel lo saca a ese lugar', () => {
    let s = createFolder(V, base(), 'fwork01', 'Work', 'plan:b')!;
    s = placeFavorite(V, s, 'plan:b', 'view:d');
    expect(tree(V, s)).toEqual(['issue:a', '[Work: ]', 'cycle:c', 'plan:b', 'view:d']);
    expect(s.folders[0].keys).toEqual([]);
  });

  it('una carpeta se reordena en el primer nivel, y sobre algo de otra carpeta toma el lugar de esa carpeta', () => {
    let s = createFolder(V, base(), 'fone001', 'One', 'plan:b')!;
    s = createFolder(V, s, 'ftwo001', 'Two', 'view:d')!;
    expect(tree(V, s)).toEqual(['issue:a', '[One: plan:b]', 'cycle:c', '[Two: view:d]']);
    s = placeFavorite(V, s, 'folder:ftwo001', 'issue:a');
    expect(tree(V, s)).toEqual(['[Two: view:d]', 'issue:a', '[One: plan:b]', 'cycle:c']);
    s = placeFavorite(V, s, 'folder:ftwo001', 'plan:b');
    expect(tree(V, s)).toEqual(['issue:a', '[One: plan:b]', '[Two: view:d]', 'cycle:c']);
  });

  it('sin cambios devuelve el mismo estado', () => {
    const s = createFolder(V, base(), 'fwork01', 'Work', 'plan:b')!;
    expect(placeFavorite(V, s, 'plan:b', 'plan:b')).toBe(s);
    expect(placeFavorite(V, s, 'plan:b', 'folder:fwork01')).toBe(s);
    expect(placeFavorite(V, s, 'issue:gone', 'plan:b')).toBe(s);
    expect(stepFavorite(V, s, 'plan:b', -1)).toBe(s);
    expect(moveToFolder(V, s, 'issue:a', null)).toBe(s);
    expect(moveToFolder(V, s, 'issue:a', 'fnothere')).toBe(s);
  });

  it('Alt+flechas cambia de lugar dentro de su nivel (el primer nivel incluye carpetas)', () => {
    let s = createFolder(V, base(), 'fwork01', 'Work', 'plan:b')!;
    s = moveToFolder(V, s, 'cycle:c', 'fwork01');
    expect(tree(V, s)).toEqual(['issue:a', '[Work: plan:b cycle:c]', 'view:d']);
    s = stepFavorite(V, s, 'cycle:c', -1);
    expect(tree(V, s)).toEqual(['issue:a', '[Work: cycle:c plan:b]', 'view:d']);
    s = stepFavorite(V, s, 'issue:a', 1);
    expect(tree(V, s)).toEqual(['[Work: cycle:c plan:b]', 'issue:a', 'view:d']);
    s = stepFavorite(V, s, 'folder:fwork01', 1);
    expect(tree(V, s)).toEqual(['issue:a', '[Work: cycle:c plan:b]', 'view:d']);
  });

  it('mover a otra carpeta y sacar de la carpeta (queda justo debajo de ella)', () => {
    let s = createFolder(V, base(), 'fone001', 'One', 'plan:b')!;
    s = createFolder(V, s, 'ftwo001', 'Two')!;
    s = moveToFolder(V, s, 'plan:b', 'ftwo001');
    expect(tree(V, s)).toEqual(['issue:a', '[One: ]', 'cycle:c', 'view:d', '[Two: plan:b]']);
    s = moveToFolder(V, s, 'plan:b', null);
    expect(tree(V, s)).toEqual(['issue:a', '[One: ]', 'cycle:c', 'view:d', '[Two: ]', 'plan:b']);
  });

  it('crear desde un favorito que ya estaba en una carpeta lo pasa a la nueva, debajo de la vieja', () => {
    let s = createFolder(V, base(), 'fone001', 'One', 'plan:b')!;
    s = createFolder(V, s, 'ftwo001', 'Two', 'plan:b')!;
    expect(tree(V, s)).toEqual(['issue:a', '[One: ]', '[Two: plan:b]', 'cycle:c', 'view:d']);
  });

  it('renombrar limpia el nombre e ignora uno vacío', () => {
    const s = createFolder(V, base(), 'fwork01', 'Work')!;
    expect(renameFolder(s, 'fwork01', '  Q1   plans ').folders[0].name).toBe('Q1 plans');
    expect(renameFolder(s, 'fwork01', '   ')).toBe(s);
  });

  it('borrar una carpeta deja sus favoritos en su lugar, sin sacarlos de Favoritos', () => {
    let s = createFolder(V, base(), 'fwork01', 'Work', 'plan:b')!;
    s = moveToFolder(V, s, 'view:d', 'fwork01');
    s = deleteFolder(V, s, 'fwork01');
    expect(s.folders).toEqual([]);
    expect(tree(V, s)).toEqual(['issue:a', 'plan:b', 'view:d', 'cycle:c']);
    expect(s.order.some((k) => k.startsWith('folder:'))).toBe(false);
  });

  it('lo que no se ve (otro workspace) se conserva en la carpeta y en el orden', () => {
    const s: FavoriteState = { order: ['issue:hidden', 'folder:fwork01', 'issue:a'], folders: [{ id: 'fwork01', name: 'Work', keys: ['plan:gone', 'plan:b'] }] };
    expect(tree(V, s)).toEqual(['[Work: plan:b]', 'issue:a', 'cycle:c', 'view:d']);
    const next = moveToFolder(V, s, 'view:d', 'fwork01');
    expect(next.folders[0].keys).toEqual(['plan:b', 'view:d', 'plan:gone']);
    expect(next.order).toContain('issue:hidden');
  });

  it('sanitizeFolders descarta lo inválido, repetidos y claves en dos carpetas', () => {
    expect(
      sanitizeFolders([
        { id: 'fgood01', name: ' Work ', keys: ['plan:b', 'folder:fx00001', 'bad', 'plan:b'] },
        { id: 'fgood01', name: 'Dup', keys: [] },
        { id: 'NOPE', name: 'Bad id', keys: [] },
        { id: 'fnoname', name: '  ', keys: [] },
        { id: 'fother1', name: 'Other', keys: ['plan:b', 'issue:a'] },
        'junk',
      ]),
    ).toEqual([
      { id: 'fgood01', name: 'Work', keys: ['plan:b'] },
      { id: 'fother1', name: 'Other', keys: ['issue:a'] },
    ]);
    expect(sanitizeFolders('nope')).toEqual([]);
    expect(cleanFolderName('x'.repeat(200))).toHaveLength(60);
    expect(FOLDER_ID_RE.test(newFolderId())).toBe(true);
  });
});

describe('PATCH /api/track/favorites (carpetas)', () => {
  it('guarda carpetas por persona y un PATCH sin carpetas no las toca', async () => {
    const a = await makeUser('fav-folders-a');
    const b = await makeUser('fav-folders-b');
    session.user = { id: a.id, team: null, role: 'owner' };
    const folders = [{ id: 'fwork01', name: 'Work', keys: ['plan:p1'] }];
    const res = await route.PATCH(patch({ order: ['issue:i1', 'folder:fwork01'], folders }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ order: ['issue:i1', 'folder:fwork01'], folders });

    // Solo el orden (el arrastre de antes): las carpetas quedan.
    const only = await route.PATCH(patch({ order: ['folder:fwork01', 'issue:i1'] }));
    expect(((await only.json()) as { folders: unknown }).folders).toEqual(folders);
    const got = (await (await route.GET()).json()) as { order: string[]; folders: unknown };
    expect(got.order).toEqual(['folder:fwork01', 'issue:i1']);
    expect(got.folders).toEqual(folders);

    // Otra persona no ve las carpetas de la primera.
    session.user = { id: b.id, team: null, role: 'owner' };
    expect(((await (await route.GET()).json()) as { folders: unknown }).folders).toEqual([]);
  });

  it('una clave en dos carpetas queda solo en la primera', async () => {
    const u = await makeUser('fav-folders-dup');
    session.user = { id: u.id, team: null, role: 'owner' };
    const res = await route.PATCH(
      patch({
        order: [],
        folders: [
          { id: 'fone001', name: 'One', keys: ['plan:p1'] },
          { id: 'ftwo001', name: 'Two', keys: ['plan:p1', 'issue:i2'] },
        ],
      }),
    );
    expect(((await res.json()) as { folders: unknown }).folders).toEqual([
      { id: 'fone001', name: 'One', keys: ['plan:p1'] },
      { id: 'ftwo001', name: 'Two', keys: ['issue:i2'] },
    ]);
  });

  it('rechaza carpetas inválidas sin guardar nada', async () => {
    const u = await makeUser('fav-folders-bad');
    session.user = { id: u.id, team: null, role: 'owner' };
    for (const folders of [
      [{ id: 'BAD ID', name: 'X', keys: [] }],
      [{ id: 'fgood01', name: '', keys: [] }],
      [{ id: 'fgood01', name: 'x'.repeat(61), keys: [] }],
      [{ id: 'fgood01', name: 'X', keys: ['page:1'] }],
      Array.from({ length: FOLDER_MAX + 1 }, (_, i) => ({ id: `fmax${String(i).padStart(3, '0')}`, name: 'X', keys: [] })),
      'nope',
    ]) {
      expect((await route.PATCH(patch({ order: [], folders }))).status).toBe(400);
    }
    expect(((await (await route.GET()).json()) as { folders: unknown }).folders).toEqual([]);
  });
});
