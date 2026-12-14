/** Tickets como objeto de vistas guardadas: vistas por defecto, qué guarda una vista y permisos por campo. */
import { describe, expect, it } from 'vitest';
import { createCustomField } from '@/lib/crm';
import { setFieldPermissions } from '@/lib/crm-field-perms';
import { createView, listViewContext, sessionViewViewer } from '@/lib/crm-views';
import { DEFAULT_VIEWS, isViewEntity, resolveViewState } from '@/lib/crm-views-shared';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

describe('vistas guardadas de tickets', () => {
  it('Todos, Mis tickets abiertos y Abiertos son las vistas por defecto; Todos se abre sin `sv`', async () => {
    expect(isViewEntity('tickets')).toBe(true);
    expect(DEFAULT_VIEWS.tickets.map((d) => d.key)).toEqual(['all', 'mine', 'open']);
    const w = await workspaceWithMember('tk-views-default');
    const viewer = await sessionViewViewer(asOwner(w.owner));
    const ctx = await listViewContext(viewer, 'tickets', undefined, new Set());
    expect(ctx.activeKey).toBe('all');
    expect(ctx.tabs.map((x) => x.key)).toEqual(['all', 'mine', 'open']);
    expect((await listViewContext(viewer, 'tickets', 'mine', new Set())).activeQuery).toEqual({ owner: 'me', status: 'open' });
  });

  it('guarda filtros, orden y columnas; la tabla o el tablero y la página no son de la vista', async () => {
    const w = await workspaceWithMember('tk-views-save');
    const viewer = await sessionViewViewer(asOwner(w.owner));
    const res = await createView(viewer, {
      entity: 'tickets',
      name: 'Urgentes',
      query: { q: 'login', status: 'open', stage: 'st1', priority: 'urgent', owner: 'me', sort: 'priority', cols: 'name,priority,source', view: 'board', page: '3' },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.view.query).toEqual({ q: 'login', status: 'open', stage: 'st1', priority: 'urgent', owner: 'me', sort: 'priority', cols: 'name,priority,source' });
    const ctx = await listViewContext(viewer, 'tickets', res.view.id, new Set());
    // Con "la URL manda", quitar un filtro deja la vista modificada.
    const cleared = resolveViewState('tickets', { sv: res.view.id, m: '1', priority: 'urgent' }, ctx.activeQuery);
    expect(cleared.state).toEqual({ priority: 'urgent' });
    expect(cleared.modified).toBe(true);
    // Otro workspace no la ve.
    const stranger = await sessionViewViewer(asOwner(w.stranger));
    expect((await listViewContext(stranger, 'tickets', res.view.id, new Set())).activeKey).toBe('all');
  });

  it('un filtro por un campo propio oculto no se guarda ni le llega a quien no lo ve', async () => {
    const w = await workspaceWithMember('tk-views-perms');
    const secret = await createCustomField(w.owner.id, { entity: 'tickets', name: 'refund', label: 'Refund', type: 'text' });
    await setFieldPermissions(w.owner.id, secret.id, [{ subject: 'role:member', access: 'hidden' }]);
    // El member no puede guardarlo.
    const member = await sessionViewViewer(asMember(w.owner, w.member));
    const mine = await createView(member, { entity: 'tickets', name: 'Mía', query: { custom_refund: 'yes', priority: 'high' } });
    expect(mine.ok && mine.view.query).toEqual({ priority: 'high' });
    // Una compartida del owner con ese filtro le llega sin él, marcada como parcial.
    const shared = await createView(await sessionViewViewer(asOwner(w.owner)), {
      entity: 'tickets',
      name: 'Con reembolso',
      visibility: 'everyone',
      query: { custom_refund: 'yes', cols: 'name,custom:refund' },
    });
    expect(shared.ok).toBe(true);
    if (!shared.ok) return;
    const ctx = await listViewContext(member, 'tickets', shared.view.id, new Set(['refund']));
    expect(ctx.activeQuery.custom_refund).toBeUndefined();
    expect(ctx.activeQuery.cols ?? '').not.toContain('custom:refund');
  });
});
