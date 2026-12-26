import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { applyFavoriteOrder, moveFavorite } from '@/lib/track-favorite-order';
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

async function order(): Promise<string[]> {
  const res = await route.GET();
  expect(res.status).toBe(200);
  return ((await res.json()) as { order: string[] }).order;
}

describe('orden de Favoritos (puro)', () => {
  it('sin orden guardado deja el de siempre', () => {
    expect(applyFavoriteOrder(['issue:a', 'plan:b', 'view:c'], [])).toEqual(['issue:a', 'plan:b', 'view:c']);
  });

  it('pone primero lo guardado en su orden y lo nuevo al final, como Linear', () => {
    expect(applyFavoriteOrder(['issue:a', 'issue:new', 'plan:b', 'view:c'], ['view:c', 'issue:a', 'plan:b'])).toEqual([
      'view:c',
      'issue:a',
      'plan:b',
      'issue:new',
    ]);
  });

  it('ignora claves guardadas que ya no son favoritas y repetidas', () => {
    expect(applyFavoriteOrder(['plan:b', 'issue:a'], ['cycle:gone', 'issue:a', 'issue:a', 'plan:b'])).toEqual(['issue:a', 'plan:b']);
  });

  it('mover baja o sube una fila al lugar de otra', () => {
    const keys = ['a:1', 'b:2', 'c:3', 'd:4'];
    expect(moveFavorite(keys, 'a:1', 'c:3')).toEqual(['b:2', 'c:3', 'a:1', 'd:4']);
    expect(moveFavorite(keys, 'd:4', 'b:2')).toEqual(['a:1', 'd:4', 'b:2', 'c:3']);
    // Sobre sí misma o con una clave que no está: igual (misma referencia).
    expect(moveFavorite(keys, 'a:1', 'a:1')).toBe(keys);
    expect(moveFavorite(keys, 'x:9', 'a:1')).toBe(keys);
  });
});

describe('PATCH /api/track/favorites (orden)', () => {
  it('sin sesión responde 401', async () => {
    session.user = null;
    expect((await route.GET()).status).toBe(401);
    expect((await route.PATCH(patch({ order: [] }))).status).toBe(401);
  });

  it('guarda el orden por persona, sin repetidos, y lo devuelve en el GET', async () => {
    const a = await makeUser('fav-order-a');
    const b = await makeUser('fav-order-b');
    session.user = { id: a.id, team: null, role: 'owner' };
    expect(await order()).toEqual([]);

    const res = await route.PATCH(patch({ order: ['view:v1', 'issue:i1', 'plan:p1', 'issue:i1', 'pview:x-1'] }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ order: ['view:v1', 'issue:i1', 'plan:p1', 'pview:x-1'], folders: [] });
    expect(await order()).toEqual(['view:v1', 'issue:i1', 'plan:p1', 'pview:x-1']);

    // Volver a guardar reemplaza la lista.
    await route.PATCH(patch({ order: ['plan:p1', 'view:v1'] }));
    expect(await order()).toEqual(['plan:p1', 'view:v1']);

    // Otra persona no ve el orden de la primera.
    session.user = { id: b.id, team: null, role: 'owner' };
    expect(await order()).toEqual([]);
  });

  it('rechaza claves de otro tipo, que no son texto o una lista demasiado larga', async () => {
    const u = await makeUser('fav-order-bad');
    session.user = { id: u.id, team: null, role: 'owner' };
    for (const body of [
      { order: ['page:1'] },
      { order: ['issue:'] },
      { order: ['issue:a b'] },
      { order: [1] },
      { order: 'issue:1' },
      {},
      { order: Array.from({ length: 251 }, (_, i) => `issue:${i}`) },
    ]) {
      expect((await route.PATCH(patch(body))).status).toBe(400);
    }
    expect(await order()).toEqual([]);
  });
});
