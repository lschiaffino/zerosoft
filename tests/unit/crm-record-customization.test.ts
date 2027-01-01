/**
 * Ficha de registro configurable por los admins (HubSpot "Record
 * customization"): la limpieza pura de las vistas, qué vista le toca a cada
 * persona según sus equipos, y GET/PUT /api/crm/record-layouts con las miradas
 * de acceso (anónimo, otro workspace, member, member con un campo oculto,
 * admin). Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCustomField } from '@/lib/crm';
import { createObject } from '@/lib/crm-objects';
import { MEMBER_SUBJECT, sessionFieldViewer, setFieldPermissions } from '@/lib/crm-field-perms';
import { createSalesTeam } from '@/lib/crm-visibility';
import { getRecordLayoutConfig, resolveRecordLayout } from '@/lib/crm-record-layout';
import {
  DEFAULT_ABOUT,
  MIDDLE_TABS,
  OVERVIEW_CARDS,
  RECORD_CARDS,
  defaultRecordLayout,
  homeColumn,
  pickRecordView,
  recordPropertyLabelKey,
  recordPropertySections,
  sanitizeRecordConfig,
  sanitizeRecordLayout,
  sectionCard,
  type RecordLayout,
} from '@/lib/crm-record-layout-shared';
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

const URL_ = 'http://x/api/crm/record-layouts';

describe('ficha configurable: limpieza pura', () => {
  it('sin nada guardado, la vista de siempre', () => {
    const l = sanitizeRecordLayout('contacts', null, new Set());
    expect(l).toEqual(defaultRecordLayout('contacts'));
    expect(l.left).toEqual([...RECORD_CARDS.contacts.left]);
    expect(l.about).toEqual([...DEFAULT_ABOUT.contacts]);
  });

  it('saca tarjetas desconocidas y repetidas, no deja ocultar Acerca de y suma las nuevas a su columna', () => {
    const l = sanitizeRecordLayout(
      'deals',
      { left: ['customProps', 'bogus', 'ai'], right: ['ai', 'contacts'], hidden: ['about', 'files', 'files'], about: ['amount'] },
      new Set(),
    );
    // "ai" quedó a la izquierda (primera aparición), "about" volvió visible arriba de la izquierda.
    expect(l.left.slice(0, 3)).toEqual(['about', 'customProps', 'ai']);
    expect(l.right.slice(0, 1)).toEqual(['contacts']);
    expect(l.hidden).toEqual(['files']);
    // Las que la vista no nombraba aparecen en su columna de siempre, al final.
    expect(l.left).toContain('ownership');
    expect(l.right).toEqual(expect.arrayContaining(['insight', 'companies', 'splits', 'objects', 'workflows']));
    const all = [...l.left, ...l.right, ...l.hidden];
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBe(RECORD_CARDS.deals.left.length + RECORD_CARDS.deals.right.length);
  });

  it('Acerca de: solo propiedades que existen; vacío vuelve a lo de siempre', () => {
    const custom = new Set(['plan']);
    expect(sanitizeRecordLayout('deals', { about: ['amount', 'email', 'custom.plan', 'custom.gone', 'amount'] }, custom).about).toEqual(['amount', 'custom.plan']);
    expect(sanitizeRecordLayout('deals', { about: [] }, custom).about).toEqual([...DEFAULT_ABOUT.deals]);
  });

  it('vistas de equipo: equipos que no existen fuera, ids repetidos reemplazados, nombre recortado', () => {
    const c = sanitizeRecordConfig(
      'companies',
      {
        default: {},
        views: [
          { id: 'v1', name: '  Ventas  ', teamIds: ['t1', 'nope', 't1'], layout: {} },
          { id: 'v1', name: 'x'.repeat(200), teamIds: ['t2'], layout: {} },
          'basura',
        ],
      },
      new Set(),
      new Set(['t1', 't2']),
    );
    expect(c.views).toHaveLength(2);
    expect(c.views[0]).toMatchObject({ id: 'v1', name: 'Ventas', teamIds: ['t1'] });
    expect(c.views[1].id).not.toBe('v1');
    expect(c.views[1].name.length).toBe(60);
  });

  it('a cada persona le toca la primera vista que incluye a uno de sus equipos', () => {
    const a: RecordLayout = { ...defaultRecordLayout('contacts'), hidden: ['files'] };
    const b: RecordLayout = { ...defaultRecordLayout('contacts'), hidden: ['lists'] };
    const config = {
      default: defaultRecordLayout('contacts'),
      views: [
        { id: 'va', name: 'A', teamIds: ['t1'], layout: a },
        { id: 'vb', name: 'B', teamIds: ['t1', 't2'], layout: b },
      ],
    };
    expect(pickRecordView(config, new Set(['t2', 't1'])).viewId).toBe('va');
    expect(pickRecordView(config, new Set(['t2'])).viewId).toBe('vb');
    expect(pickRecordView(config, new Set(['t9']))).toEqual({ layout: config.default, viewId: null });
    expect(pickRecordView(config, new Set())).toEqual({ layout: config.default, viewId: null });
  });

  it('secciones de propiedades: Acerca de en su orden, Otras propiedades con lo que salió, sin repetir', () => {
    const rest = [
      { id: 'address', title: 'Address', keys: ['streetAddress', 'city', 'country'] },
      { id: 'custom', title: 'Custom', keys: ['custom.plan'] },
      { id: 'custom.billing', title: 'Billing', keys: ['custom.iban'] },
    ];
    const s = recordPropertySections('contacts', ['city', 'email', 'custom.iban'], rest, { about: 'About', more: 'More' });
    expect(s.map((x) => x.id)).toEqual(['about', 'more', 'address', 'custom']);
    expect(s[0].keys).toEqual(['city', 'email', 'custom.iban']);
    expect(s[1].keys).toEqual(DEFAULT_ABOUT.contacts.filter((k) => k !== 'email'));
    expect(s[2].keys).toEqual(['streetAddress', 'country']);
    // Con la vista de siempre no hay "Otras propiedades".
    expect(recordPropertySections('deals', DEFAULT_ABOUT.deals, [], { about: 'a', more: 'm' }).map((x) => x.id)).toEqual(['about']);
    expect(['about', 'more', 'address', 'custom', 'custom.billing', 'custom.billing-2'].map(sectionCard)).toEqual([
      'about', 'about', 'address', 'customProps', 'customProps', 'customProps',
    ]);
  });

  it('columna del medio: tarjetas del Resumen en orden, ocultables, sin pasar a los costados; pestañas sin repetir', () => {
    const l = sanitizeRecordLayout(
      'deals',
      {
        left: ['about', 'quotes'],
        right: ['highlights', 'ai'],
        overview: ['communications', 'lineItems', 'bogus', 'communications', 'ai'],
        hidden: ['quotes', 'summaryContacts'],
        tabs: ['activity', 'activity', 'nope'],
      },
      new Set(),
    );
    // Las del Resumen no entran en las columnas de los costados ni las de los costados en el Resumen.
    expect(l.left).not.toContain('quotes');
    expect(l.right).not.toContain('highlights');
    expect(l.right).toContain('ai');
    expect(l.overview.slice(0, 2)).toEqual(['communications', 'lineItems']);
    // Las que la vista no nombraba vuelven al final del Resumen; las ocultas no.
    expect(l.overview).toEqual(['communications', 'lineItems', 'highlights', 'summaryCompanies']);
    expect(l.hidden).toEqual(['quotes', 'summaryContacts']);
    expect(l.tabs).toEqual(['activity', 'overview']);
    const all = [...l.overview, ...l.hidden.filter((h) => OVERVIEW_CARDS.deals.includes(h))];
    expect(new Set(all)).toEqual(new Set(OVERVIEW_CARDS.deals));
    // Una vista guardada antes de que existiera la columna del medio queda como siempre.
    const old = sanitizeRecordLayout('contacts', { left: [], right: [], hidden: [], about: [] }, new Set());
    expect(old.overview).toEqual([...OVERVIEW_CARDS.contacts]);
    expect(old.tabs).toEqual([...MIDDLE_TABS]);
    expect(homeColumn('deals', 'quotes')).toBe('overview');
    expect(homeColumn('deals', 'ai')).toBe('right');
    expect(homeColumn('contacts', 'address')).toBe('left');
  });

  it('leads: la misma ficha configurable, con sus tarjetas y propiedades', () => {
    expect(defaultRecordLayout('leads')).toEqual({
      left: ['about', 'ownership', 'customProps'],
      right: ['contact', 'company', 'deal', 'objects', 'workflows'],
      overview: ['highlights', 'communications'],
      tabs: ['overview', 'activity'],
      customTabs: [],
      hidden: [],
      about: ['name', 'stageId', 'source', 'disqualifyReason'],
      customCards: [],
    });
    const l = sanitizeRecordLayout('leads', { right: ['deal', 'contact'], hidden: ['company', 'about'], about: ['ownerId', 'amount', 'custom.tier'] }, new Set(['tier']));
    expect(l.right).toEqual(['deal', 'contact', 'objects', 'workflows']);
    expect(l.hidden).toEqual(['company']);
    expect(l.left[0]).toBe('about');
    // Propiedades de otro objeto no entran.
    expect(l.about).toEqual(['ownerId', 'custom.tier']);
    expect(recordPropertyLabelKey('leads', 'stageId')).toBe('leads.form.stage');
    expect(recordPropertyLabelKey('leads', 'disqualifyReason')).toBe('leads.disqualify.reason');
    expect(recordPropertyLabelKey('leads', 'recordId')).toBe('recordId.label');
  });
});

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  const secret = await createCustomField(ws, { entity: 'contacts', name: 'secret', label: 'Secret', type: 'text' });
  await setFieldPermissions(ws, secret.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
  await createCustomField(ws, { entity: 'contacts', name: 'plan', label: 'Plan', type: 'text' });
  const sales = await createSalesTeam(ws, { name: 'Ventas', members: [w.member.id] });
  const support = await createSalesTeam(ws, { name: 'Soporte' });
  return { w, ws, sales, support };
}

/** La vista de siempre con `hidden` ocultas (fuera de sus columnas, como lo manda Ajustes). */
function hiding(hidden: string[]): RecordLayout {
  const d = defaultRecordLayout('contacts');
  return { ...d, left: d.left.filter((c) => !hidden.includes(c)), right: d.right.filter((c) => !hidden.includes(c)), hidden };
}

const body = (views: unknown[] = [], hidden: string[] = []) => ({ entity: 'contacts', default: hiding(hidden), views });

describe('ficha configurable: acceso', () => {
  it('anónimo: 401', async () => {
    expect((await route.GET(req(`${URL_}?entity=contacts`))).status).toBe(401);
    expect((await route.PUT(req(URL_, 'PUT', body()))).status).toBe(401);
  });

  it('entidad desconocida: 400', async () => {
    const s = await setup('rl-bad');
    session.user = asOwner(s.w.owner);
    expect((await route.GET(req(`${URL_}?entity=tickets`))).status).toBe(400);
    expect((await route.PUT(req(URL_, 'PUT', { ...body(), entity: 'tickets' }))).status).toBe(400);
  });

  it('deals y empresas: el owner guarda una vista de equipo copiada de la de por defecto', async () => {
    const s = await setup('rl-deals');
    session.user = asOwner(s.w.owner);
    for (const entity of ['deals', 'companies'] as const) {
      const got = (await (await route.GET(req(`${URL_}?entity=${entity}`))).json()) as { config: { default: RecordLayout } };
      const res = await route.PUT(req(URL_, 'PUT', { entity, default: got.config.default, views: [{ id: 'v_abc12345', name: 'Mobile', teamIds: [], layout: got.config.default }] }));
      expect(res.status, await res.clone().text()).toBe(200);
    }
  });

  it('member: lee su ficha, pero no cambia la configuración', async () => {
    const s = await setup('rl-member');
    session.user = asMember(s.w.owner, s.w.member);
    const res = await route.GET(req(`${URL_}?entity=contacts`));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { canEdit: boolean }).canEdit).toBe(false);
    expect((await route.PUT(req(URL_, 'PUT', body([], ['files'])))).status).toBe(403);
    expect((await getRecordLayoutConfig(s.ws, 'contacts')).default.hidden).toEqual([]);
  });

  it('otro workspace: guarda lo suyo sin tocar al otro y no puede usar sus equipos', async () => {
    const s = await setup('rl-other');
    session.user = asOwner(s.w.stranger);
    const res = await route.PUT(req(URL_, 'PUT', body([{ id: 'v1', name: 'Robo', teamIds: [s.sales.id], layout: defaultRecordLayout('contacts') }])));
    expect(res.status).toBe(200);
    const saved = ((await res.json()) as { config: { views: Array<{ teamIds: string[] }> } }).config;
    expect(saved.views[0].teamIds).toEqual([]);
    expect((await getRecordLayoutConfig(s.ws, 'contacts')).views).toEqual([]);
  });

  it('admin arma una vista por equipo: el member del equipo la ve, el resto ve la de por defecto', async () => {
    const s = await setup('rl-admin');
    session.user = asMember(s.w.owner, s.w.member, 'admin');
    const salesLayout = {
      left: ['about', 'companies'],
      right: ['deals'],
      hidden: ['files', 'lists'],
      about: ['jobTitle', 'custom.secret', 'custom.plan', 'email'],
    };
    const put = await route.PUT(
      req(
        URL_,
        'PUT',
        body(
          [
            { id: 'v-support', name: 'Soporte', teamIds: [s.support.id], layout: hiding(['scores']) },
            { id: 'v-sales', name: 'Ventas', teamIds: [s.sales.id, 'not-a-team'], layout: salesLayout },
          ],
          ['track'],
        ),
      ),
    );
    expect(put.status).toBe(200);
    const config = await getRecordLayoutConfig(s.ws, 'contacts');
    expect(config.views.map((v) => v.id)).toEqual(['v-support', 'v-sales']);
    expect(config.views[1].teamIds).toEqual([s.sales.id]);
    expect(config.default.hidden).toEqual(['track']);

    // El member está en Ventas: le toca esa vista, sin la propiedad que tiene oculta.
    session.user = asMember(s.w.owner, s.w.member);
    const res = await route.GET(req(`${URL_}?entity=contacts`));
    const text = await res.text();
    expect(text).not.toContain('custom.secret');
    const got = JSON.parse(text) as { viewId: string; layout: RecordLayout };
    expect(got.viewId).toBe('v-sales');
    expect(got.layout.about).toEqual(['jobTitle', 'custom.plan', 'email']);
    expect(got.layout.left.slice(0, 2)).toEqual(['about', 'companies']);
    expect(got.layout.hidden).toEqual(['files', 'lists']);

    // El owner no está en ningún equipo: la vista por defecto, con todas sus propiedades.
    const owner = await resolveRecordLayout(sessionFieldViewer(asOwner(s.w.owner)), 'contacts');
    expect(owner.viewId).toBeNull();
    expect(owner.hidden).toEqual(['track']);

    // Si el admin sube la prioridad de Soporte y suma a Ventas, el member en ambos ve la primera.
    session.user = asMember(s.w.owner, s.w.member, 'admin');
    const both = config.views.map((v) => (v.id === 'v-support' ? { ...v, teamIds: [s.support.id, s.sales.id] } : v));
    expect((await route.PUT(req(URL_, 'PUT', { entity: 'contacts', default: config.default, views: both }))).status).toBe(200);
    expect((await resolveRecordLayout(sessionFieldViewer(asMember(s.w.owner, s.w.member)), 'contacts')).viewId).toBe('v-support');
  });
  it('objetos propios: su ficha se guarda por objeto; uno de otro workspace o que no existe, 404; la propiedad oculta no sale', async () => {
    const s = await setup('rl-obj');
    const made = await createObject(s.ws, { singular: 'Vehicle', plural: 'Vehicles', primaryLabel: 'Plate' });
    if (!made.ok) throw new Error('object');
    const entity = `obj:${made.object.id}`;
    const vin = await createCustomField(s.ws, { entity, name: 'vin', label: 'VIN', type: 'text' });
    await setFieldPermissions(s.ws, vin.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
    session.user = asOwner(s.w.owner);
    const d = defaultRecordLayout(entity as `obj:${string}`);
    expect(d.right).toEqual(['contacts', 'companies', 'deals', 'leads', 'tickets', 'objects']);
    const put = await route.PUT(
      req(URL_, 'PUT', { entity, default: { ...d, right: ['deals', 'contacts'], hidden: ['companies'], about: ['name', 'custom.vin', 'custom.gone'] }, views: [] }),
    );
    expect(put.status).toBe(200);
    const saved = await getRecordLayoutConfig(s.ws, entity as `obj:${string}`);
    expect(saved.default.right).toEqual(['deals', 'contacts', 'leads', 'tickets', 'objects']);
    expect(saved.default.about).toEqual(['name', 'custom.vin']);
    // Contactos, empresas y deals tienen la suya aparte.
    expect((await getRecordLayoutConfig(s.ws, 'contacts')).default.hidden).toEqual([]);

    session.user = asMember(s.w.owner, s.w.member);
    const text = await (await route.GET(req(`${URL_}?entity=${entity}`))).text();
    expect(text).not.toContain('custom.vin');
    expect((JSON.parse(text) as { layout: RecordLayout }).layout.about).toEqual(['name']);

    // Otro workspace no la ve ni la cambia; un objeto que no existe tampoco.
    session.user = asOwner(s.w.stranger);
    expect((await route.GET(req(`${URL_}?entity=${entity}`))).status).toBe(404);
    expect((await route.PUT(req(URL_, 'PUT', { entity, default: d, views: [] }))).status).toBe(404);
    session.user = asOwner(s.w.owner);
    expect((await route.GET(req(`${URL_}?entity=obj:nope`))).status).toBe(404);
    expect((await route.GET(req(`${URL_}?entity=obj:bad id`))).status).toBe(400);
  });
});
