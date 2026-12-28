/**
 * Pestañas propias en la columna del medio de la ficha (las tabs custom de
 * HubSpot): la limpieza pura (ids, nombres, tarjetas del catálogo, máximos),
 * el orden en la fila de pestañas, `?tab=` con una pestaña propia y el
 * guardado por /api/crm/record-layouts, por defecto y por vista de equipo.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSalesTeam } from '@/lib/crm-visibility';
import {
  MAX_CUSTOM_TABS,
  MAX_TAB_NAME,
  customTabCards,
  defaultRecordLayout,
  isCustomTabId,
  newCustomTabId,
  sanitizeRecordLayout,
} from '@/lib/crm-record-layout-shared';
import { layoutTabHref, middlePanelFor, orderedLayoutTabs, parseLayoutTab } from '@/components/crm/recordLayout';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const route = await import('@/app/api/crm/record-layouts/route');

beforeEach(() => {
  session.user = null;
});

const req = (url: string, method = 'GET', body?: unknown) =>
  new NextRequest(url, body === undefined ? { method } : { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const R = 'http://x/api/crm/record-layouts';

describe('pestañas propias: limpieza pura', () => {
  it('ids nuevos válidos; sin pestañas propias por defecto', () => {
    const id = newCustomTabId();
    expect(isCustomTabId(id)).toBe(true);
    expect(isCustomTabId('overview')).toBe(false);
    expect(isCustomTabId('tab_A B')).toBe(false);
    expect(defaultRecordLayout('contacts').customTabs).toEqual([]);
  });

  it('tarjetas del Resumen y de la derecha, sin repetir; nombre recortado; sin nombre o id inválido se descarta', () => {
    const layout = sanitizeRecordLayout(
      'contacts',
      {
        customTabs: [
          { id: 'tab_service1', name: '  Service  ', cards: ['highlights', 'deals', 'about', 'nope', 'deals', 'customProps'] },
          { id: 'tab_service1', name: 'Repeated id', cards: [] },
          { id: 'bad id', name: 'Bad', cards: [] },
          { id: 'tab_noname1', name: '   ', cards: ['files'] },
          { id: 'tab_long0001', name: 'x'.repeat(MAX_TAB_NAME + 20), cards: ['files'] },
        ],
        tabs: ['tab_long0001', 'activity', 'tab_ghost01'],
      },
      new Set(),
    );
    expect(layout.customTabs).toEqual([
      { id: 'tab_service1', name: 'Service', cards: ['highlights', 'deals'] },
      { id: 'tab_long0001', name: 'x'.repeat(MAX_TAB_NAME), cards: ['files'] },
    ]);
    // La fila: lo pedido (sin pestañas que no existen) y lo que falta al final, las de fábrica primero.
    expect(layout.tabs).toEqual(['tab_long0001', 'activity', 'overview', 'tab_service1']);
    // Las tarjetas de la pestaña no salen de su lugar de siempre.
    expect(layout.right).toContain('deals');
    expect(layout.overview).toContain('highlights');
  });

  it('como mucho MAX_CUSTOM_TABS; cada objeto con su catálogo', () => {
    const many = Array.from({ length: MAX_CUSTOM_TABS + 3 }, (_, i) => ({ id: `tab_many${i}0`, name: `T${i}`, cards: [] }));
    expect(sanitizeRecordLayout('deals', { customTabs: many }, new Set()).customTabs).toHaveLength(MAX_CUSTOM_TABS);
    expect(customTabCards('deals')).toEqual(expect.arrayContaining(['lineItems', 'quotes', 'contacts', 'splits']));
    expect(customTabCards('obj:abc')).toEqual(expect.arrayContaining(['highlights', 'contacts', 'deals']));
    expect(customTabCards('leads')).not.toContain('about');
  });
});

describe('pestañas propias: ?tab= y la fila', () => {
  it('una pestaña propia de la vista se abre por ?tab=; una que no está vuelve a la primera', () => {
    expect(parseLayoutTab('tab_service1', 'overview', ['tab_service1'])).toBe('tab_service1');
    expect(parseLayoutTab('tab_gone0001', 'overview', ['tab_service1'])).toBe('overview');
    expect(middlePanelFor('tab_service1')).toBe('tab_service1');
    expect(middlePanelFor('related')).toBe('overview');
  });

  it('puede abrir primero: sin ?tab= la ficha abre la pestaña propia', () => {
    expect(parseLayoutTab(undefined, 'tab_service1', ['tab_service1'])).toBe('tab_service1');
    expect(layoutTabHref('/app/crm/contacts/c1', 'tab_service1', 'tab_service1')).toBe('/app/crm/contacts/c1');
    expect(layoutTabHref('/app/crm/contacts/c1', 'overview', 'tab_service1')).toBe('/app/crm/contacts/c1?tab=overview');
  });

  it('la fila: las del medio como las ordenó la vista, con las propias, y después las de una columna', () => {
    expect(orderedLayoutTabs(['activity', 'tab_service1', 'overview'])).toEqual(['activity', 'tab_service1', 'overview', 'properties', 'related']);
  });
});

describe('pestañas propias: guardado', () => {
  it('el admin las guarda por defecto y por vista de equipo; el member del equipo ve las suyas y no las cambia', async () => {
    const w = await workspaceWithMember('ctabs');
    const sales = await createSalesTeam(w.owner.id, { name: 'Ventas', members: [w.member.id] });
    session.user = asOwner(w.owner);
    const d = defaultRecordLayout('contacts');
    const withTab = { ...d, customTabs: [{ id: 'tab_default1', name: 'Service', cards: ['deals', 'highlights'] }], tabs: ['tab_default1', 'overview', 'activity'] };
    const teamLayout = { ...d, customTabs: [{ id: 'tab_team0001', name: 'Renewals', cards: ['files'] }] };
    const put = await route.PUT(req(R, 'PUT', { entity: 'contacts', default: withTab, views: [{ id: 'v-sales', name: 'Ventas', teamIds: [sales.id], layout: teamLayout }] }));
    expect(put.status).toBe(200);

    const mine = (await (await route.GET(req(`${R}?entity=contacts`))).json()) as { layout: { tabs: string[]; customTabs: Array<{ name: string }> } };
    expect(mine.layout.tabs[0]).toBe('tab_default1');
    expect(mine.layout.customTabs.map((x) => x.name)).toEqual(['Service']);

    session.user = asMember(w.owner, w.member);
    const theirs = (await (await route.GET(req(`${R}?entity=contacts`))).json()) as { layout: { tabs: string[]; customTabs: Array<{ name: string }> } };
    expect(theirs.layout.customTabs.map((x) => x.name)).toEqual(['Renewals']);
    expect(theirs.layout.tabs).toEqual(['overview', 'activity', 'tab_team0001']);
    expect((await route.PUT(req(R, 'PUT', { entity: 'contacts', default: d, views: [] }))).status).toBe(403);
  });

  it('más pestañas de las permitidas: 400', async () => {
    const w = await workspaceWithMember('ctabs-max');
    session.user = asOwner(w.owner);
    const d = defaultRecordLayout('deals');
    const many = Array.from({ length: MAX_CUSTOM_TABS + 1 }, (_, i) => ({ id: `tab_max00${i}`, name: `T${i}`, cards: [] }));
    expect((await route.PUT(req(R, 'PUT', { entity: 'deals', default: { ...d, customTabs: many }, views: [] }))).status).toBe(400);
  });
});
