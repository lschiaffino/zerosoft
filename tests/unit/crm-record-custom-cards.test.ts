/**
 * Tarjetas armadas de la ficha (las custom cards de HubSpot): la limpieza
 * pura (tipos, propiedades, lugar), los campos ocultos que no llegan, el
 * guardado por la ruta (un reporte de otro workspace no entra) y la tarjeta
 * de reporte filtrada al registro con el alcance de quien mira. Datos
 * inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCompany, createContact, createCustomField, createDeal, createPipeline, createStage } from '@/lib/crm';
import { MEMBER_SUBJECT, setFieldPermissions } from '@/lib/crm-field-perms';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { createCustomReport, recordCondition } from '@/lib/crm-custom-reports';
import { reportConfigSchema } from '@/lib/crm-report-builder';
import { getRecordLayoutConfig } from '@/lib/crm-record-layout';
import { recordReportCards } from '@/lib/crm-record-report-cards';
import { sessionScope } from '@/lib/crm-visibility';
import {
  customTabCards,
  defaultRecordLayout,
  homeColumn,
  MAX_CUSTOM_CARDS,
  placedCustomCards,
  recordLayoutWithoutHidden,
  sanitizeRecordLayout,
  type RecordCustomCard,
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

const propsCard = (id: string, properties: string[], name = 'Billing'): RecordCustomCard => ({ id: id as RecordCustomCard['id'], name, type: 'properties', properties, reportId: null });
const reportCard = (id: string, reportId: string | null, name = 'Deals'): RecordCustomCard => ({ id: id as RecordCustomCard['id'], name, type: 'report', properties: [], reportId });

describe('tarjetas armadas: limpieza pura', () => {
  it('sin lugar, las de propiedades van a la izquierda y las de reporte a la derecha', () => {
    const l = sanitizeRecordLayout('companies', { customCards: [propsCard('card_aaaa1', ['domain']), reportCard('card_bbbb1', 'r-1')] }, new Set());
    expect(l.left.at(-1)).toBe('card_aaaa1');
    expect(l.right.at(-1)).toBe('card_bbbb1');
    expect(homeColumn('companies', 'card_aaaa1', l.customCards)).toBe('left');
    expect(homeColumn('companies', 'card_bbbb1', l.customCards)).toBe('right');
  });

  it('respeta el lugar elegido, la deja ocultar y la deja ir en una pestaña propia', () => {
    const l = sanitizeRecordLayout(
      'deals',
      {
        right: ['card_aaaa1', 'ai'],
        hidden: ['card_bbbb1'],
        customCards: [propsCard('card_aaaa1', ['amount']), reportCard('card_bbbb1', 'r-1')],
        customTabs: [{ id: 'tab_abcd1', name: 'Money', cards: ['card_bbbb1', 'card_gone1', 'files'] }],
      },
      new Set(),
    );
    expect(l.right[0]).toBe('card_aaaa1');
    expect(l.left).not.toContain('card_aaaa1');
    expect(l.hidden).toEqual(['card_bbbb1']);
    // Una tarjeta que no existe no entra en la pestaña.
    expect(l.customTabs[0].cards).toEqual(['card_bbbb1', 'files']);
    expect(customTabCards('deals', l.customCards)).toContain('card_aaaa1');
    // La oculta sigue en la pestaña: se dibuja ahí (como en HubSpot, una tarjeta puede estar en varios lugares).
    expect(placedCustomCards(l).map((c) => c.id)).toEqual(['card_aaaa1', 'card_bbbb1']);
  });

  it('descarta ids, nombres y tipos inválidos; propiedades que no existen; reportes en leads y objetos propios', () => {
    const l = sanitizeRecordLayout(
      'contacts',
      {
        customCards: [
          propsCard('bad id', ['email']),
          propsCard('card_cccc1', ['email', 'amount', 'custom.plan', 'custom.gone', 'email'], '  Datos  '),
          propsCard('card_cccc1', ['phone']),
          { ...propsCard('card_dddd1', []), name: '   ' },
          { ...propsCard('card_eeee1', []), type: 'chart' },
        ],
      },
      new Set(['plan']),
    );
    expect(l.customCards).toEqual([propsCard('card_cccc1', ['email', 'custom.plan'], 'Datos')]);
    expect(sanitizeRecordLayout('leads', { customCards: [reportCard('card_ffff1', 'r-1')] }, new Set()).customCards).toEqual([]);
    expect(sanitizeRecordLayout('obj:abc', { customCards: [reportCard('card_ffff1', 'r-1')] }, new Set()).customCards).toEqual([]);
    const many = Array.from({ length: MAX_CUSTOM_CARDS + 3 }, (_, i) => propsCard(`card_m${String(i).padStart(4, '0')}`, []));
    expect(sanitizeRecordLayout('deals', { customCards: many }, new Set()).customCards).toHaveLength(MAX_CUSTOM_CARDS);
  });

  it('un reporte que no es del workspace queda sin reporte al guardar; al leer se conserva', () => {
    const raw = { customCards: [reportCard('card_gggg1', 'r-ajeno'), reportCard('card_gggg2', 'r-mio')] };
    const saved = sanitizeRecordLayout('companies', raw, new Set(), { reportIds: new Set(['r-mio']) });
    expect(saved.customCards.map((c) => c.reportId)).toEqual([null, 'r-mio']);
    expect(sanitizeRecordLayout('companies', raw, new Set()).customCards.map((c) => c.reportId)).toEqual(['r-ajeno', 'r-mio']);
  });

  it('las propiedades que la persona tiene ocultas salen de la tarjeta', () => {
    const l: RecordLayout = { ...defaultRecordLayout('contacts'), customCards: [propsCard('card_hhhh1', ['email', 'custom.secret', 'custom.plan'])] };
    expect(recordLayoutWithoutHidden(l, new Set(['secret'])).customCards[0].properties).toEqual(['email', 'custom.plan']);
  });

  it('recordCondition: el registro mismo, por las tablas de asociación o directo en la actividad', () => {
    expect(recordCondition('company', { object: 'company', id: 'x' })).toEqual({ sql: 'co.id = ?', args: ['x'] });
    expect(recordCondition('activity', { object: 'deal', id: 'x' })).toEqual({ sql: 'a.deal_id = ?', args: ['x'] });
    expect(recordCondition('deal', { object: 'company', id: 'x' }).sql).toContain('crm_deal_companies');
    expect(recordCondition('contact', { object: 'company', id: 'x' }).args).toEqual(['x', 'x']);
  });
});

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  // El member ve solo lo suyo.
  await setMemberVisibility(ws, 'mine');
  const secret = await createCustomField(ws, { entity: 'deals', name: 'secret', label: 'Secret', type: 'text' });
  await setFieldPermissions(ws, secret.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
  const cSecret = await createCustomField(ws, { entity: 'companies', name: 'csecret', label: 'Secret', type: 'text' });
  await setFieldPermissions(ws, cSecret.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
  const p = await createPipeline(ws, 'Sales');
  const open = (await createStage(ws, p.id, { name: 'Open' }))!;
  const won = (await createStage(ws, p.id, { name: 'Won' }))!;
  const co = await createCompany(ws, { name: 'Acme Test', ownerId: w.member.id });
  const other = await createCompany(ws, { name: 'Other Test', ownerId: ws });
  const deal = async (name: string, ownerId: string, stageId: string, extra: Record<string, unknown> = {}) => {
    const r = await createDeal(ws, { name, pipelineId: p.id, stageId, ownerId, ...extra });
    if (!r.ok) throw new Error('deal');
    return r.deal;
  };
  // A Acme: dos deals del member (uno como empresa no primaria) y uno del owner que el member no ve.
  await deal('M open', w.member.id, open.id, { companyId: co.id });
  await deal('M won', w.member.id, won.id, { companyId: other.id, companyIds: [co.id] });
  await deal('O open', ws, open.id, { companyId: co.id });
  // De otra empresa: no cuenta.
  await deal('Other', w.member.id, open.id, { companyId: other.id });
  const contact = await createContact(ws, { firstName: 'Card', email: 'card-test@example.test', ownerId: w.member.id, companyId: co.id });
  const byStage = await createCustomReport(ws, {
    name: 'Deals por etapa',
    config: reportConfigSchema.parse({ source: 'deals', dimensions: [{ field: 'deal.stage' }], viz: 'bar' }),
    createdBy: ws,
  });
  const secretReport = await createCustomReport(ws, {
    name: 'Secretos',
    config: reportConfigSchema.parse({ source: 'deals', dimensions: [{ field: 'deal.custom:secret' }], viz: 'bar' }),
    createdBy: ws,
  });
  return { w, ws, co, other, contact, open, won, byStage, secretReport };
}

describe('tarjetas armadas: guardado y reporte filtrado al registro', () => {
  it('la ruta guarda las tarjetas; un reporte de otro workspace queda sin reporte; el member no ve la propiedad oculta', async () => {
    const s = await setup('cc-route');
    const foreign = await setup('cc-route-2');
    session.user = asOwner(s.w.owner);
    const d = defaultRecordLayout('companies');
    const res = await route.PUT(
      req(URL_, 'PUT', {
        entity: 'companies',
        default: {
          ...d,
          customCards: [
            propsCard('card_iiii1', ['domain', 'custom.csecret']),
            reportCard('card_iiii2', s.byStage.id),
            reportCard('card_iiii3', foreign.byStage.id),
          ],
        },
        views: [],
      }),
    );
    expect(res.status, await res.clone().text()).toBe(200);
    const saved = await getRecordLayoutConfig(s.ws, 'companies');
    expect(saved.default.customCards.map((c) => c.reportId)).toEqual([null, s.byStage.id, null]);
    expect(saved.default.left).toContain('card_iiii1');
    expect(saved.default.right).toEqual(expect.arrayContaining(['card_iiii2', 'card_iiii3']));

    // Un member no lo cambia, y lo que lee no trae la propiedad oculta.
    session.user = asMember(s.w.owner, s.w.member);
    expect((await route.PUT(req(URL_, 'PUT', { entity: 'companies', default: d, views: [] }))).status).toBe(403);
    const text = await (await route.GET(req(`${URL_}?entity=companies`))).text();
    expect(text).not.toContain('custom.csecret');
    const got = JSON.parse(text) as { layout: RecordLayout };
    expect(got.layout.customCards[0].properties).toEqual(['domain']);
  });

  it('el reporte cuenta solo lo asociado a la empresa (todas sus asociaciones) y solo lo que la persona ve', async () => {
    const s = await setup('cc-run');
    const cards = [reportCard('card_jjjj1', s.byStage.id), reportCard('card_jjjj2', s.secretReport.id), reportCard('card_jjjj3', 'no-existe')];
    const owner = asOwner(s.w.owner);
    const mine = await recordReportCards(owner, cards, { object: 'company', id: s.co.id }, await sessionScope(owner));
    const ok = mine.card_jjjj1;
    if (ok?.kind !== 'ok' || ok.result.kind !== 'aggregate') throw new Error('expected aggregate');
    // El owner ve los tres deals de Acme: dos abiertos (uno suyo) y uno ganado (Acme no primaria).
    expect(ok.result.total).toBe(3);
    expect(Object.fromEntries(ok.result.rows.map((r) => [r.keys[0], r.value]))).toEqual({ [s.open.id]: 2, [s.won.id]: 1 });
    expect(mine.card_jjjj2?.kind).toBe('ok');
    expect(mine.card_jjjj3).toEqual({ kind: 'error', code: 'report_missing' });

    // El member no ve el deal del owner: no cuenta. El reporte con su campo oculto no se corre.
    const member = asMember(s.w.owner, s.w.member);
    const theirs = await recordReportCards(member, cards, { object: 'company', id: s.co.id }, await sessionScope(member));
    const mOk = theirs.card_jjjj1;
    if (mOk?.kind !== 'ok' || mOk.result.kind !== 'aggregate') throw new Error('expected aggregate');
    expect(mOk.result.total).toBe(2);
    expect(theirs.card_jjjj2).toEqual({ kind: 'error', code: 'hidden_field' });
    expect(JSON.stringify(theirs)).not.toContain('secret');
  });

  it('en la ficha de un contacto, los deals asociados a ese contacto (ninguno) y la empresa del contacto', async () => {
    const s = await setup('cc-contact');
    const owner = asOwner(s.w.owner);
    const companies = await createCustomReport(s.ws, {
      name: 'Empresas',
      config: reportConfigSchema.parse({ source: 'companies', columns: ['company.name'] }),
      createdBy: s.ws,
    });
    const out = await recordReportCards(
      owner,
      [reportCard('card_kkkk1', s.byStage.id), reportCard('card_kkkk2', companies.id)],
      { object: 'contact', id: s.contact.id },
      await sessionScope(owner),
    );
    const deals = out.card_kkkk1;
    if (deals?.kind !== 'ok') throw new Error('deals');
    expect(deals.result.total).toBe(0);
    const cos = out.card_kkkk2;
    if (cos?.kind !== 'ok' || cos.result.kind !== 'records') throw new Error('records');
    expect(cos.result.rows.map((r) => r.id)).toEqual([s.co.id]);
  });
});
