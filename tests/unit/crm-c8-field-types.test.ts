/**
 * CRM C8: dos tipos nuevos de propiedad propia, como HubSpot: texto de varias
 * líneas y fecha con hora. Cómo se guardan y se muestran, los filtros (la
 * fecha con hora se filtra por su día), el import CSV, el import y el sync de
 * HubSpot (sus "datetime" y "textarea" toman estos tipos y vuelven igual), y el
 * acceso a crear la propiedad (anónimo, member, owner, otro workspace). Datos
 * inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createContact, createCustomField, listContacts, listCustomFields } from '@/lib/crm';
import { coerceCustomFieldValue, customDateTime, filterTypeFor, formatCustomFieldValue } from '@/lib/crm-custom-fields';
import { hubspotFieldType } from '@/lib/crm-import-hubspot';
import { importContacts, type MappedContactRow } from '@/lib/crm-import';
import { mapCustom } from '@/lib/crm-hubspot-sync/inbound-map';
import { toHubspot, type OutboundCtx } from '@/lib/crm-hubspot-sync/outbound-map';
import { customPropFields } from '@/components/crm/customPropFields';
import { readCustomFields } from '@/components/crm/formPayload';
import { getClient, getDb } from '@/lib/db';
import migration from '@/lib/schema/migration-files/20261129_1312_crm_custom_field_textarea_datetime';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const fieldsRoute = await import('@/app/api/crm/custom-fields/route');

beforeEach(() => {
  session.user = null;
});

const uid = () => Math.random().toString(36).slice(2, 8);
const post = (body: unknown) =>
  fieldsRoute.POST(new NextRequest('http://x/api/crm/custom-fields', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));

describe('tipos nuevos: valores (puro)', () => {
  it('varias líneas: los saltos quedan, \\r\\n pasa a \\n, sin espacios de más y con tope', () => {
    const def = { type: 'textarea' as const, options: '[]' };
    expect(coerceCustomFieldValue(def, '  Línea uno\r\nLínea dos\n  ')).toBe('Línea uno\nLínea dos');
    expect((coerceCustomFieldValue(def, 'x'.repeat(6000)) as string).length).toBe(5000);
    expect(coerceCustomFieldValue(def, 42)).toBeUndefined();
    expect(filterTypeFor('textarea')).toBe('text');
  });

  it('fecha con hora: ISO en UTC desde ISO con zona, "fecha hora" sin zona (UTC) o una fecha sola; lo demás no', () => {
    expect(customDateTime('2026-11-29T15:30:00-03:00')).toBe('2026-11-29T18:30:00.000Z');
    expect(customDateTime('2026-11-29 15:30')).toBe('2026-11-29T15:30:00.000Z');
    expect(customDateTime('2026-11-29')).toBe('2026-11-29T00:00:00.000Z');
    expect(customDateTime('29/11/2026')).toBeNull();
    expect(customDateTime('2026-13-40 10:00')).toBeNull();
    const def = { type: 'datetime' as const, options: '[]' };
    expect(coerceCustomFieldValue(def, '2026-11-29T15:30:00Z')).toBe('2026-11-29T15:30:00.000Z');
    expect(coerceCustomFieldValue(def, 'mañana')).toBeUndefined();
    expect(filterTypeFor('datetime')).toBe('date');
  });

  it('se muestra en la zona de quien mira; la ficha la edita como fecha y hora', () => {
    const def = { type: 'datetime' as const, options: '[]' };
    const ctx = { locale: 'en-US', yes: 'Yes', no: 'No' };
    expect(formatCustomFieldValue(def, '2026-11-29T18:30:00.000Z', { ...ctx, timeZone: 'America/New_York' })).toContain('1:30');
    expect(formatCustomFieldValue(def, '2026-11-29T18:30:00.000Z', { ...ctx, timeZone: 'UTC' })).toContain('6:30');
    const [dt, ta] = customPropFields(
      [
        { id: '1', user_id: 'w', entity: 'contacts', name: 'kickoff', label: 'Kickoff', type: 'datetime', options: '[]', position: 0 },
        { id: '2', user_id: 'w', entity: 'contacts', name: 'notes', label: 'Notes', type: 'textarea', options: '[]', position: 1 },
      ],
      { kickoff: '2026-11-29T18:30:00.000Z', notes: 'a\nb' },
      { yes: 'Yes', no: 'No', locale: 'en-US', timeZone: 'UTC' },
    );
    expect(dt).toMatchObject({ key: 'custom.kickoff', type: 'datetime', value: '2026-11-29T18:30:00.000Z' });
    expect(dt.display).toContain('6:30');
    expect(ta).toMatchObject({ key: 'custom.notes', type: 'textarea', value: 'a\nb' });
  });

  it('formulario de alta: la hora local del navegador pasa a ISO en UTC', () => {
    const fd = new FormData();
    fd.set('custom.kickoff', '2026-11-29T15:30');
    fd.set('custom.notes', 'línea 1\nlínea 2');
    const out = readCustomFields(fd, [
      { name: 'kickoff', label: 'Kickoff', type: 'datetime', options: [] },
      { name: 'notes', label: 'Notes', type: 'textarea', options: [] },
    ]);
    expect(out.kickoff).toBe(new Date('2026-11-29T15:30').toISOString());
    expect(out.notes).toBe('línea 1\nlínea 2');
  });
});

describe('tipos nuevos: propiedad, filtros e import', () => {
  it('crear la propiedad: anónimo 401; member y owner, como cualquier propiedad propia; otro workspace no la ve', async () => {
    const w = await workspaceWithMember('c8-types-route');
    expect((await post({ entity: 'contacts', name: 'kickoff', label: 'Kickoff', type: 'datetime' })).status).toBe(401);
    // Como hoy: cualquiera del workspace crea propiedades propias (solo "valor único" es de owner/admin).
    session.user = asMember(w.owner, w.member);
    expect((await post({ entity: 'contacts', name: 'kickoff', label: 'Kickoff', type: 'datetime' })).status).toBe(201);
    session.user = asOwner(w.owner);
    expect((await post({ entity: 'contacts', name: 'notes', label: 'Notes', type: 'textarea' })).status).toBe(201);
    expect((await post({ entity: 'contacts', name: 'bad', label: 'Bad', type: 'richtext' })).status).toBe(400);
    expect((await listCustomFields(w.owner.id, 'contacts')).map((f) => f.type).sort()).toEqual(['datetime', 'textarea']);
    expect(await listCustomFields(w.stranger.id, 'contacts')).toEqual([]);
  });

  it('filtros: la fecha con hora se filtra por su día (UTC); el texto de varias líneas como texto', async () => {
    const w = await workspaceWithMember('c8-types-filter');
    const ws = w.owner.id;
    await createCustomField(ws, { entity: 'contacts', name: 'kickoff', label: 'Kickoff', type: 'datetime' });
    await createCustomField(ws, { entity: 'contacts', name: 'notes', label: 'Notes', type: 'textarea' });
    await createContact(ws, { firstName: 'Early', custom: { kickoff: '2026-11-29T09:00:00.000Z', notes: 'Call back\nafter lunch' } });
    await createContact(ws, { firstName: 'Late', custom: { kickoff: '2026-11-30T23:00:00.000Z' } });
    await createContact(ws, { firstName: 'None' });
    // Los tipos de cada propiedad, como los arma la ruta (lib/crm-filter-http.ts con filterTypeFor).
    const customTypes = Object.fromEntries((await listCustomFields(ws, 'contacts')).map((d) => [d.name, filterTypeFor(d.type)]));
    const names = async (rules: Array<{ f: string; o: string; v?: string | string[] }>) =>
      (await listContacts(ws, { filters: { v: 1, groups: [{ rules }] } as never, customTypes, pageSize: 50 })).rows.map((r) => r.first_name).sort();
    expect(await names([{ f: 'custom:kickoff', o: 'on', v: '2026-11-29' }])).toEqual(['Early']);
    expect(await names([{ f: 'custom:kickoff', o: 'after', v: '2026-11-29' }])).toEqual(['Late']);
    expect(await names([{ f: 'custom:kickoff', o: 'unknown' }])).toEqual(['None']);
    expect(await names([{ f: 'custom:notes', o: 'contains', v: 'lunch' }])).toEqual(['Early']);
  });

  it('filtros en la zona de quien mira: una fecha y hora cae en su día local; una fecha sola, igual que siempre', async () => {
    const w = await workspaceWithMember('c8-types-filter-tz');
    const ws = w.owner.id;
    await createCustomField(ws, { entity: 'contacts', name: 'kickoff', label: 'Kickoff', type: 'datetime' });
    await createCustomField(ws, { entity: 'contacts', name: 'due', label: 'Due', type: 'date' });
    // 02:00 UTC del 30 = 21:00 del 29 en Nueva York.
    await createContact(ws, { firstName: 'Evening', custom: { kickoff: '2026-11-30T02:00:00.000Z', due: '2026-11-29' } });
    const customTypes = Object.fromEntries((await listCustomFields(ws, 'contacts')).map((d) => [d.name, filterTypeFor(d.type)]));
    const ny = { viewerId: ws, timeZone: 'America/New_York', now: new Date('2026-11-29T23:00:00.000Z') };
    const names = async (rules: Array<{ f: string; o: string; v?: string }>, env = ny) =>
      (await listContacts(ws, { filters: { v: 1, groups: [{ rules }] } as never, customTypes, filterEnv: env as never, pageSize: 50 })).rows.map((r) => r.first_name);
    expect(await names([{ f: 'custom:kickoff', o: 'on', v: '2026-11-29' }])).toEqual(['Evening']);
    expect(await names([{ f: 'custom:kickoff', o: 'on', v: '2026-11-30' }])).toEqual([]);
    expect(await names([{ f: 'custom:kickoff', o: 'today' }])).toEqual(['Evening']);
    // En UTC, el mismo instante es del 30.
    expect(await names([{ f: 'custom:kickoff', o: 'on', v: '2026-11-30' }], { ...ny, timeZone: 'UTC' })).toEqual(['Evening']);
    // Una fecha sola no se corre con la zona.
    expect(await names([{ f: 'custom:due', o: 'on', v: '2026-11-29' }])).toEqual(['Evening']);
    expect(await names([{ f: 'custom:due', o: 'on', v: '2026-11-29' }], { ...ny, timeZone: 'Asia/Tokyo' })).toEqual(['Evening']);
  });

  it('la migración corre dos veces sin tocar las propiedades que ya había (grupo, ayuda, valor único)', async () => {
    const w = await workspaceWithMember('c8-types-migration');
    const ws = w.owner.id;
    await createCustomField(ws, { entity: 'contacts', name: 'kept', label: 'Kept', type: 'text', group: 'Billing', description: 'Help', isUnique: true });
    await migration.up(getClient());
    await migration.up(getClient());
    const [kept] = await listCustomFields(ws, 'contacts');
    expect(kept).toMatchObject({ name: 'kept', label: 'Kept', group_name: 'Billing', description: 'Help', is_unique: 1 });
    await createCustomField(ws, { entity: 'contacts', name: 'when_at', label: 'When', type: 'datetime' });
    expect((await listCustomFields(ws, 'contacts')).map((f) => f.type)).toContain('datetime');
  });

  it('import CSV: fecha con hora y texto de varias líneas; una fecha que no se entiende queda afuera con aviso', async () => {
    const w = await workspaceWithMember('c8-types-import');
    const ws = w.owner.id;
    await createCustomField(ws, { entity: 'contacts', name: 'kickoff', label: 'Kickoff', type: 'datetime' });
    await createCustomField(ws, { entity: 'contacts', name: 'notes', label: 'Notes', type: 'textarea' });
    const rows: MappedContactRow[] = [
      { email: `a-${uid()}@example.test`, firstName: 'ImpA', custom: { kickoff: '2026-11-29 15:30', notes: 'uno\r\ndos' } },
      { email: `b-${uid()}@example.test`, firstName: 'ImpB', custom: { kickoff: '29/11/2026' } },
      { email: `c-${uid()}@example.test`, firstName: 'ImpC', custom: { kickoff: 'someday' } },
      // Una hora en otro formato no se adivina (no queda a medianoche sin aviso).
      { email: `d-${uid()}@example.test`, firstName: 'ImpD', custom: { kickoff: '11/29/2026 3:30 PM' } },
    ];
    const res = await importContacts(ws, rows, 'skip');
    expect(res.created).toBe(4);
    expect(res.errors.some((e) => e.includes('3:30 PM'))).toBe(true);
    expect(res.errors.some((e) => e.includes('someday'))).toBe(true);
    const got = (await getDb().prepare("SELECT first_name, custom FROM crm_contacts WHERE user_id = ? AND first_name LIKE 'Imp%'").all(ws)) as Array<{ first_name: string; custom: string }>;
    const by = Object.fromEntries(got.map((r) => [r.first_name, JSON.parse(r.custom) as Record<string, unknown>]));
    expect(by.ImpA).toEqual({ kickoff: '2026-11-29T15:30:00.000Z', notes: 'uno\ndos' });
    expect(by.ImpB.kickoff).toBe('2026-11-29T00:00:00.000Z');
    expect(by.ImpC.kickoff).toBeUndefined();
    expect(by.ImpD.kickoff).toBeUndefined();
  });
});

describe('tipos nuevos: HubSpot', () => {
  it('datetime y textarea de HubSpot toman los tipos nuevos; date sigue como fecha', () => {
    expect(hubspotFieldType({ type: 'datetime', fieldType: 'date' })).toBe('datetime');
    expect(hubspotFieldType({ type: 'string', fieldType: 'textarea' })).toBe('textarea');
    expect(hubspotFieldType({ type: 'date', fieldType: 'date' })).toBe('date');
    expect(hubspotFieldType({ type: 'string', fieldType: 'text' })).toBe('text');
  });

  it('sync: el instante de HubSpot (ms o ISO) entra como ISO y vuelve igual, sin diferencias', () => {
    const fields = [
      { key: 'last_review_at', name: 'last_review', type: 'datetime' as const, options: [] },
      { key: 'csm_notes', name: 'csm_notes', type: 'textarea' as const, options: [] },
    ];
    const fromMs = mapCustom(fields, { last_review_at: String(Date.parse('2026-11-29T18:30:00.000Z')), csm_notes: 'a\r\nb' });
    expect(fromMs.values).toEqual({ 'custom.last_review': JSON.stringify('2026-11-29T18:30:00.000Z'), 'custom.csm_notes': JSON.stringify('a\nb') });
    expect(fromMs.skip).toEqual([]);
    const fromIso = mapCustom(fields, { last_review_at: '2026-11-29T18:30:00Z' });
    expect(fromIso.values['custom.last_review']).toBe(JSON.stringify('2026-11-29T18:30:00.000Z'));

    const ctx: OutboundCtx = {
      owners: new Map(),
      stages: new Map(),
      fields,
      defs: { last_review_at: { type: 'datetime', readOnly: false }, csm_notes: { type: 'string', readOnly: false } },
    } as unknown as OutboundCtx;
    expect(toHubspot('companies' as never, 'custom.last_review', JSON.stringify('2026-11-29T18:30:00.000Z'), ctx)).toEqual({
      ok: true,
      props: { last_review_at: '2026-11-29T18:30:00.000Z' },
    });
    expect(toHubspot('companies' as never, 'custom.csm_notes', JSON.stringify('a\nb'), ctx)).toEqual({ ok: true, props: { csm_notes: 'a\nb' } });
  });
});
