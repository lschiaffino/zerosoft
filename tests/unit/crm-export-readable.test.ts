/**
 * CRM, export para leer (CSV y Excel como el de HubSpot): nombres en lugar de
 * ids, una columna por propiedad propia, las columnas de la vista en su orden
 * con el Record ID primero, y las combinaciones inválidas rechazadas. El
 * export crudo (ids, JSON) no cambia. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import enCrm from '@/messages/en/crm.json';
import {
  createActivity,
  createCompany,
  createContact,
  createCustomField,
  createDeal,
  createPipeline,
  createStage,
} from '@/lib/crm';
import { localDateTime, readableCsvCell, readablePlan } from '@/lib/crm-export-readable';
import { openXlsx } from '@/lib/crm-xlsx';
import type { CrmCustomFieldRow } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

/** Un `t` como el de next-intl sobre los mensajes reales en inglés (con `has`). */
function enT(base?: string) {
  const lookup = (key: string): unknown => (base ? `${base}.${key}` : key).split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), enCrm);
  const t = (key: string) => {
    const v = lookup(key);
    return typeof v === 'string' ? v : key;
  };
  return Object.assign(t, { has: (key: string) => typeof lookup(key) === 'string' });
}
// getTranslations no corre en vitest.
vi.mock('next-intl/server', () => ({ getTranslations: async () => enT() }));

const exportRoute = await import('@/app/api/crm/export/route');
const get = (qs: string) => exportRoute.GET(new NextRequest(`http://test.local/api/crm/export?${qs}`));

beforeEach(() => {
  session.user = null;
});

/** CSV simple (sin comas ni saltos adentro de las celdas de estos datos). */
function parseCsv(text: string): string[][] {
  return text
    .replace(/^\uFEFF/, '')
    .trim()
    .split('\r\n')
    .map((l) => l.split(','));
}

const field = (name: string, label: string, type: CrmCustomFieldRow['type'] = 'text'): CrmCustomFieldRow =>
  ({ id: name, user_id: 'w', entity: 'contacts', name, label, type, options: '[]', position: 0 }) as CrmCustomFieldRow;

describe('readablePlan (puro)', () => {
  const t = enT();
  it('full export: built-in columns then every custom property', () => {
    const plan = readablePlan('contacts', [field('tier', 'Tier')], t);
    expect(plan[0]).toMatchObject({ type: 'builtin', id: 'recordId', label: 'Record ID' });
    expect(plan.map((c) => c.label)).toContain('First name');
    expect(plan.at(-1)).toMatchObject({ type: 'custom', label: 'Tier' });
  });

  it('view columns keep their order and table names, Record ID goes first, unknown and hidden ids are dropped', () => {
    const plan = readablePlan('deals', [field('tier', 'Tier', 'number')], t, ['stage', 'nope', 'custom:tier', 'custom:hidden', 'name', 'stage']);
    expect(plan.map((c) => c.label)).toEqual(['Record ID', 'Stage', 'Tier', 'Deal']);
    expect(plan[2].kind).toBe('number');
    const moved = readablePlan('contacts', [], t, ['email', 'recordId']);
    expect(moved.map((c) => (c.type === 'builtin' ? c.id : ''))).toEqual(['recordId', 'email']);
  });

  it('a view with no known column falls back to the full export', () => {
    expect(readablePlan('companies', [], t, ['x', 'y']).length).toBeGreaterThan(10);
  });
});

describe('localDateTime and CSV cells (puros)', () => {
  it('stored UTC timestamps move to the zone; plain dates stay', () => {
    expect(localDateTime('2026-03-10 15:30:00', 'America/Argentina/Buenos_Aires')).toBe('2026-03-10 12:30');
    expect(localDateTime('2026-03-10T15:30:00.000Z', 'UTC')).toBe('2026-03-10 15:30');
    expect(localDateTime('2026-03-10', 'Asia/Tokyo')).toBe('2026-03-10');
    expect(localDateTime('', 'UTC')).toBe('');
    expect(localDateTime('2026-03-10 15:30:00', 'Not/AZone')).toBe('2026-03-10 15:30');
  });

  it('formula-looking text is neutralised; phone numbers and negatives are not', () => {
    expect(readableCsvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(readableCsvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(readableCsvCell('-cmd')).toBe("'-cmd");
    expect(readableCsvCell('+54 11 5555 0000')).toBe('+54 11 5555 0000');
    expect(readableCsvCell(-12.5)).toBe('-12.5');
    expect(readableCsvCell('a,b')).toBe('"a,b"');
    expect(readableCsvCell(null)).toBe('');
  });
});

describe('GET /api/crm/export readable', () => {
  it('contacts CSV: names in place of ids, option names, one column per property, BOM', async () => {
    const w = await workspaceWithMember('rx-c');
    const co = await createCompany(w.owner.id, { name: 'Acme Readable' });
    await createCustomField(w.owner.id, { entity: 'contacts', name: 'tier', label: 'Customer tier', type: 'select', options: ['Gold', 'Silver'] });
    await createCustomField(w.owner.id, { entity: 'contacts', name: 'seats', label: 'Seats', type: 'number' });
    const c = await createContact(w.owner.id, {
      firstName: 'Ana',
      lastName: 'Readable',
      email: 'ana-rx@example.test',
      companyId: co.id,
      ownerId: w.member.id,
      lifecycleStage: 'customer',
      custom: { tier: 'Gold', seats: 12 },
    });
    session.user = asOwner(w.owner);
    const res = await get('entity=contacts&format=csv&layout=readable');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    const bytes = new Uint8Array(await res.arrayBuffer());
    // BOM de UTF-8 (Response.text() lo saca al leer).
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder().decode(bytes);
    const [header, ...rows] = parseCsv(text);
    const row = rows.find((r) => r[0] === c.id)!;
    const at = (h: string) => row[header.indexOf(h)];
    expect(header.slice(0, 3)).toEqual(['Record ID', 'First name', 'Last name']);
    expect(at('Company')).toBe('Acme Readable');
    expect(at('Owner')).toBe('rx-c-member');
    expect(at('Lifecycle stage')).toBe('Customer');
    expect(at('Customer tier')).toBe('Gold');
    expect(at('Seats')).toBe('12');
    expect(header).not.toContain('custom');
    expect(text).not.toContain(co.id);
  });

  it('deals Excel with the view columns: Record ID first, stage and company by name, numbers as numbers', async () => {
    const w = await workspaceWithMember('rx-d');
    const p = await createPipeline(w.owner.id, 'Readable pipeline');
    const s = (await createStage(w.owner.id, p.id, { name: 'Proposal sent' }))!;
    const co = await createCompany(w.owner.id, { name: 'Globex Readable' });
    const contact = await createContact(w.owner.id, { firstName: 'Bo', lastName: 'Buyer', email: 'bo-rx@example.test' });
    await createCustomField(w.owner.id, { entity: 'deals', name: 'region', label: 'Region', type: 'text' });
    const d = await createDeal(w.owner.id, {
      pipelineId: p.id,
      stageId: s.id,
      name: 'Big renewal',
      amount: 1500,
      companyId: co.id,
      contactIds: [contact.id],
      custom: { region: 'South' },
    });
    if (!d.ok) throw new Error(d.reason);
    session.user = asOwner(w.owner);
    const list = encodeURIComponent(`pipeline=${p.id}`);
    const res = await get(`entity=deals&format=xlsx&list=${list}&columns=${encodeURIComponent('name,stage,amount,company,contacts,custom:region')}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(res.headers.get('content-disposition')).toMatch(/\.xlsx"$/);
    const opened = await openXlsx(new Uint8Array(await res.arrayBuffer()));
    if (!opened.ok) throw new Error(opened.error);
    const sheet = await opened.book.read(0);
    if (!sheet.ok) throw new Error(sheet.error);
    const [header, ...rows] = sheet.rows;
    expect(header).toEqual(['Record ID', 'Deal', 'Stage', 'Amount', 'Company', 'Contacts', 'Region']);
    expect(rows).toEqual([[d.deal.id, 'Big renewal', 'Proposal sent', '1500', 'Globex Readable', 'Bo Buyer', 'South']]);
  });

  it('activities: the contact by name; a task shows if it is done', async () => {
    const w = await workspaceWithMember('rx-a');
    const contact = await createContact(w.owner.id, { firstName: 'Cy', lastName: 'Called', email: 'cy-rx@example.test' });
    const a = await createActivity(w.owner.id, { type: 'call', subject: 'Intro call', contactId: contact.id, durationMin: 15 });
    session.user = asOwner(w.owner);
    const [header, ...rows] = parseCsv(await (await get('entity=activities&format=csv&layout=readable')).text());
    const row = rows.find((r) => r[0] === a.id)!;
    expect(row[header.indexOf('Activity type')]).toBe('Call');
    expect(row[header.indexOf('Contact')]).toBe('Cy Called');
    expect(row[header.indexOf('Duration (minutes)')]).toBe('15');
    expect(row[header.indexOf('Completed')]).toBe('');
  });

  it('rejects bad combinations; members still cannot export; raw CSV keeps ids', async () => {
    const w = await workspaceWithMember('rx-e');
    const co = await createCompany(w.owner.id, { name: 'Initech Raw' });
    await createContact(w.owner.id, { firstName: 'Raw', email: 'raw-rx@example.test', companyId: co.id });
    session.user = asMember(w.owner, w.member);
    expect((await get('entity=contacts&format=xlsx')).status).toBe(403);
    session.user = asOwner(w.owner);
    expect((await get('entity=contacts&format=json&layout=readable')).status).toBe(400);
    expect((await get('entity=contacts&format=xlsx&layout=raw')).status).toBe(400);
    expect((await get('entity=contacts&format=csv&layout=raw&columns=name')).status).toBe(400);
    expect((await get('entity=activities&format=csv&columns=subject')).status).toBe(400);
    expect((await get('entity=contacts&format=csv&layout=pretty')).status).toBe(400);
    expect((await get('entity=contacts&format=pdf')).status).toBe(400);
    const raw = await (await get('entity=contacts&format=csv')).text();
    expect(raw.split('\r\n')[0]).toContain('company_id');
    expect(raw).toContain(co.id);
  });
});
