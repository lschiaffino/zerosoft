/**
 * CRM: archivo de propiedades y lista de Ajustes › Datos (como la página de
 * propiedades de HubSpot). Archivar saca la propiedad pero guarda sus valores,
 * permisos y reglas; restaurar los devuelve; borrar del archivo es definitivo.
 * Solo owner/admin, y nunca sobre otro workspace. Uso por propiedad y la
 * búsqueda, filtros y CSV de la lista. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createContact, createCustomField, listCustomFields } from '@/lib/crm';
import { getDb } from '@/lib/db';
import { MEMBER_SUBJECT, listFieldPermissions, setFieldPermissions } from '@/lib/crm-field-perms';
import { listConditions } from '@/lib/crm-property-conditions';
import { archivePurgeAt, customFieldUsage, listArchivedProperties, purgeExpiredArchivedProperties } from '@/lib/crm-property-archive';
import { matchesPropertyFilter, NO_GROUP, propertiesCsv, propertyGroups } from '@/lib/crm-property-list';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('next/server', async (orig) => ({ ...((await orig()) as object), after: () => undefined }));

const archiveRoute = await import('@/lib/routes/crm/custom-fields/[id]/archive/route');
const archivedRoute = await import('@/lib/routes/crm/custom-fields/archived/[id]/route');
const conditionsRoute = await import('@/app/api/crm/property-conditions/route');

beforeEach(() => {
  session.user = null;
});

const req = (method: string) => new NextRequest('http://x/api/crm/custom-fields', { method });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe('archivar y restaurar propiedades', () => {
  it('archiva con valores, permisos y reglas; restaura todo; solo owner/admin del workspace', async () => {
    const w = await workspaceWithMember('parch');
    const plan = await createCustomField(w.owner.id, { entity: 'contacts', name: 'plan', label: 'Plan', type: 'select', options: ['Free', 'Pro'], group: 'Billing' });
    const seats = await createCustomField(w.owner.id, { entity: 'contacts', name: 'seats', label: 'Seats', type: 'number' });
    await setFieldPermissions(w.owner.id, seats.id, [{ subject: MEMBER_SUBJECT, access: 'read' }]);
    session.user = asOwner(w.owner);
    const rule = await conditionsRoute.POST(
      new NextRequest('http://x/api/crm/property-conditions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ entity: 'contacts', controller: 'plan', values: ['Pro'], dependent: 'seats' }),
      }),
    );
    expect(rule.status).toBe(201);
    const ana = await createContact(w.owner.id, { firstName: 'Ana', custom: { plan: 'Pro', seats: 12 } });
    await createContact(w.owner.id, { firstName: 'Beto', custom: { plan: 'Free' } });

    // Uso: cuántos registros tienen valor.
    expect(await customFieldUsage(w.owner.id, [plan, seats])).toEqual({ [plan.id]: 2, [seats.id]: 1 });

    // Anónimo, member y otro workspace no archivan.
    session.user = null;
    expect((await archiveRoute.POST(req('POST'), params(seats.id))).status).toBe(401);
    session.user = asMember(w.owner, w.member);
    expect((await archiveRoute.POST(req('POST'), params(seats.id))).status).toBe(403);
    session.user = asOwner(w.stranger);
    expect((await archiveRoute.POST(req('POST'), params(seats.id))).status).toBe(404);

    // El owner archiva: sale de la lista y de las reglas, los valores quedan en el registro.
    session.user = asOwner(w.owner);
    expect((await archiveRoute.POST(req('POST'), params(seats.id))).status).toBe(200);
    expect((await listCustomFields(w.owner.id, 'contacts')).map((f) => f.name)).toEqual(['plan']);
    expect(await listConditions(w.owner.id, 'contacts')).toEqual([]);
    expect((await listFieldPermissions(w.owner.id)).filter((p) => p.field_id === seats.id)).toEqual([]);
    const row = (await getDb().prepare('SELECT custom FROM crm_contacts WHERE id = ?').get(ana.id)) as { custom: string };
    expect(JSON.parse(row.custom)).toMatchObject({ seats: 12 });
    const archived = await listArchivedProperties(w.owner.id);
    expect(archived.map((a) => [a.name, a.label, a.entity])).toEqual([['seats', 'Seats', 'contacts']]);
    expect(await listArchivedProperties(w.stranger.id)).toEqual([]);

    // Otro workspace y un member no restauran ni borran.
    session.user = asOwner(w.stranger);
    expect((await archivedRoute.POST(req('POST'), params(seats.id))).status).toBe(404);
    expect((await archivedRoute.DELETE(req('DELETE'), params(seats.id))).status).toBe(404);
    session.user = asMember(w.owner, w.member);
    expect((await archivedRoute.POST(req('POST'), params(seats.id))).status).toBe(403);

    // Restaurar devuelve la propiedad con su id, permiso y regla.
    session.user = asOwner(w.owner);
    const restored = await archivedRoute.POST(req('POST'), params(seats.id));
    expect(restored.status).toBe(200);
    expect(((await restored.json()) as { id: string; label: string })).toMatchObject({ id: seats.id, label: 'Seats' });
    expect((await listCustomFields(w.owner.id, 'contacts')).map((f) => f.name).sort()).toEqual(['plan', 'seats']);
    expect((await listFieldPermissions(w.owner.id)).filter((p) => p.field_id === seats.id).map((p) => p.access)).toEqual(['read']);
    expect((await listConditions(w.owner.id, 'contacts')).map((r) => [r.controller, r.dependent])).toEqual([['plan', 'seats']]);
    expect(await listArchivedProperties(w.owner.id)).toEqual([]);
    expect(await customFieldUsage(w.owner.id, [seats])).toEqual({ [seats.id]: 1 });
  });

  it('no restaura si otra propiedad tomó el nombre; borrar del archivo es definitivo', async () => {
    const w = await workspaceWithMember('parch2');
    const tier = await createCustomField(w.owner.id, { entity: 'companies', name: 'tier', label: 'Tier', type: 'text' });
    session.user = asOwner(w.owner);
    expect((await archiveRoute.POST(req('POST'), params(tier.id))).status).toBe(200);
    await createCustomField(w.owner.id, { entity: 'companies', name: 'tier', label: 'Tier (new)', type: 'text' });
    const clash = await archivedRoute.POST(req('POST'), params(tier.id));
    expect(clash.status).toBe(409);
    expect(await clash.json()).toEqual({ error: 'name_taken' });

    expect((await archivedRoute.DELETE(req('DELETE'), params(tier.id))).status).toBe(204);
    expect(await listArchivedProperties(w.owner.id)).toEqual([]);
    expect((await archivedRoute.POST(req('POST'), params(tier.id))).status).toBe(404);
  });

  it('a los 90 días en el archivo se borra para siempre, en todos los workspaces; lo más nuevo queda', async () => {
    const a = await workspaceWithMember('parch3');
    const b = await workspaceWithMember('parch4');
    const old = await createCustomField(a.owner.id, { entity: 'contacts', name: 'legacy', label: 'Legacy', type: 'text' });
    const recent = await createCustomField(a.owner.id, { entity: 'contacts', name: 'recent', label: 'Recent', type: 'text' });
    const otherOld = await createCustomField(b.owner.id, { entity: 'deals', name: 'legacy', label: 'Legacy', type: 'number' });
    const ana = await createContact(a.owner.id, { firstName: 'Ana', custom: { legacy: 'x' } });
    for (const [w, f] of [[a, old], [a, recent], [b, otherOld]] as const) {
      session.user = asOwner(w.owner);
      expect((await archiveRoute.POST(req('POST'), params(f.id))).status).toBe(200);
    }
    const now = new Date('2027-04-01T12:00:00Z');
    const setArchivedAt = (id: string, iso: string) =>
      getDb().prepare('UPDATE crm_custom_fields_archived SET archived_at = ? WHERE id = ?').run(iso.slice(0, 19).replace('T', ' '), id);
    await setArchivedAt(old.id, '2026-12-31T11:00:00Z'); // 91 días antes
    await setArchivedAt(otherOld.id, '2026-12-01T00:00:00Z');
    await setArchivedAt(recent.id, '2027-01-02T12:00:00Z'); // 89 días antes

    // La fecha de la purga se muestra en la lista: archived_at + 90 días.
    const listed = await listArchivedProperties(a.owner.id);
    expect(listed.find((p) => p.id === recent.id)?.purgeAt).toBe('2027-04-02T12:00:00.000Z');
    expect(archivePurgeAt('2027-01-02 12:00:00')).toBe('2027-04-02T12:00:00.000Z');
    expect(archivePurgeAt('not a date')).toBe('');

    expect(await purgeExpiredArchivedProperties(now)).toBeGreaterThanOrEqual(2);
    expect((await listArchivedProperties(a.owner.id)).map((p) => p.id)).toEqual([recent.id]);
    expect(await listArchivedProperties(b.owner.id)).toEqual([]);
    // Como borrar a mano: los valores quedan en el registro, y una segunda corrida no borra nada más.
    const row = (await getDb().prepare('SELECT custom FROM crm_contacts WHERE id = ?').get(ana.id)) as { custom: string };
    expect(JSON.parse(row.custom)).toMatchObject({ legacy: 'x' });
    expect(await purgeExpiredArchivedProperties(now)).toBe(0);
    session.user = asOwner(a.owner);
    expect((await archivedRoute.POST(req('POST'), params(old.id))).status).toBe(404);
    expect((await archivedRoute.POST(req('POST'), params(recent.id))).status).toBe(200);
  });
});

describe('lista de propiedades', () => {
  const fields = [
    { id: '1', entity: 'contacts', name: 'plan', label: 'Plan', type: 'select', group_name: 'Billing', description: '', options: '["Free","Pro"]', is_unique: 0 },
    { id: '2', entity: 'contacts', name: 'nps', label: 'Puntuación', type: 'number', group_name: '', description: 'Encuesta trimestral', options: '[]', is_unique: 0 },
    { id: '3', entity: 'deals', name: 'vat_id', label: '=VAT', type: 'text', group_name: 'billing', description: '', options: '[]', is_unique: 1 },
  ];
  const none = { query: '', entity: '', type: '', group: '' };

  it('busca por etiqueta, nombre, grupo y descripción sin acentos ni mayúsculas', () => {
    const q = (query: string) => fields.filter((f) => matchesPropertyFilter(f, { ...none, query })).map((f) => f.id);
    expect(q('puntuacion')).toEqual(['2']);
    expect(q('VAT_')).toEqual(['3']);
    expect(q('trimestral')).toEqual(['2']);
    expect(q('billing')).toEqual(['1', '3']);
    expect(q('')).toEqual(['1', '2', '3']);
  });

  it('filtra por objeto, tipo y grupo (incluido sin grupo)', () => {
    const f = (filter: Partial<typeof none>) => fields.filter((x) => matchesPropertyFilter(x, { ...none, ...filter })).map((x) => x.id);
    expect(f({ entity: 'deals' })).toEqual(['3']);
    expect(f({ type: 'number' })).toEqual(['2']);
    expect(f({ group: 'Billing' })).toEqual(['1', '3']);
    expect(f({ group: NO_GROUP })).toEqual(['2']);
    expect(propertyGroups(fields)).toEqual(['Billing']);
  });

  it('exporta a CSV sin fórmulas y con el uso si lo hay', () => {
    const labels = {
      headers: ['Label', 'Name', 'Object', 'Type', 'Group', 'Description', 'Options', 'Unique', 'Records'] as [string, string, string, string, string, string, string, string, string],
      entity: (e: string) => e.toUpperCase(),
      type: (t: string) => t,
      yes: 'Yes',
      no: 'No',
    };
    const csv = propertiesCsv(fields, labels, { '1': 4 });
    const lines = csv.replace('﻿', '').trim().split('\r\n');
    expect(lines[0]).toBe('Label,Name,Object,Type,Group,Description,Options,Unique,Records');
    expect(lines[1]).toBe('Plan,plan,CONTACTS,select,Billing,,Free; Pro,No,4');
    expect(lines[3]).toBe("'=VAT,vat_id,DEALS,text,billing,,,Yes,0");
    expect(propertiesCsv(fields, labels).split('\r\n')[0]).not.toContain('Records');
  });
});
