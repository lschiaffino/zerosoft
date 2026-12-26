/** Registro de auditoría del CRM (lib/crm-audit.ts): qué se anota, quién lo ve, filtros, paginado y CSV. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createTranslator } from 'next-intl';
import type { UserRow } from '@/lib/db';
import { createContact } from '@/lib/crm';
import { addMember, createTeam } from '@/lib/teams';
import enCrm from '@/messages/en/crm.json';
import esCrm from '@/messages/es/crm.json';
import ptCrm from '@/messages/pt/crm.json';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role: string }) => u.role === 'owner' || u.role === 'admin',
}));

function translator(namespace?: string) {
  const t = createTranslator({ locale: 'en', messages: { crm: enCrm } as never, namespace: namespace as never });
  return Object.assign((key: string, values?: Record<string, unknown>) => (t as unknown as (k: string, v?: unknown) => string)(key, values), {
    has: (key: string) => (t as unknown as { has: (k: string) => boolean }).has(key),
  });
}
vi.mock('next-intl/server', () => ({ getTranslations: async (o: { namespace?: string }) => translator(o?.namespace) }));

const exportRoute = await import('@/app/api/crm/export/route');
const bulkRoute = await import('@/app/api/crm/contacts/bulk/route');
const auditRoute = await import('@/app/api/crm/audit/route');
const settingsRoute = await import('@/app/api/crm/settings/route');
const audit = await import('@/lib/crm-audit');
const describeLib = await import('@/lib/crm-audit-describe');

beforeEach(() => {
  session.user = null;
});

function actAs(owner: UserRow, person: UserRow, role: 'owner' | 'admin' | 'member', caps: string[] = []) {
  session.user =
    person.id === owner.id
      ? { ...owner, role: 'owner', apps: '*', caps: [], team: null }
      : { ...owner, actingUser: person, role, apps: '*', caps, team: null };
}
const get = (url: string) => new NextRequest(url, { headers: { 'accept-language': 'en', 'x-forwarded-for': '203.0.113.7, 10.0.0.1' } }) as never;
const post = (url: string, body: unknown, method = 'POST') =>
  new NextRequest(url, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.7' } }) as never;

async function workspace(tag: string) {
  const owner = await makeUser(`au-${tag}-own`);
  const admin = await makeUser(`au-${tag}-adm`);
  const member = await makeUser(`au-${tag}-mem`);
  const team = await createTeam(owner.id, 'Sales');
  await addMember(team.id, admin.id, 'admin');
  await addMember(team.id, member.id, 'member');
  const ids: string[] = [];
  for (const name of ['Ana', 'Bruno', 'Carla']) ids.push((await createContact(owner.id, { firstName: name, lastName: tag, email: `${name.toLowerCase()}@${tag}.test` })).id);
  return { owner, admin, member, ids };
}

describe('qué se anota', () => {
  it('un export, un borrado masivo y un ajuste quedan con quién, cuántos y la IP', async () => {
    const { owner, admin, ids } = await workspace('log');
    actAs(owner, admin, 'admin');
    const res = await exportRoute.GET(get('http://x/api/crm/export?entity=contacts&format=csv&layout=readable'));
    expect(res.status).toBe(200);
    expect((await bulkRoute.POST(post('http://x/api/crm/contacts/bulk', { action: 'delete', ids: ids.slice(0, 2) }))).status).toBe(200);
    expect((await settingsRoute.PATCH(post('http://x/api/crm/settings', { lifecycleAuto: false }, 'PATCH'))).status).toBe(200);

    const rows = await audit.listCrmAudit(owner.id);
    expect(rows.map((r) => r.action)).toEqual(['settings.general', 'delete.bulk', 'export.file']);
    const [settings, del, exp] = rows;
    expect(exp).toMatchObject({ workspace_id: owner.id, actor_id: admin.id, entity: 'contacts', ip: '203.0.113.7' });
    expect(exp.count).toBeGreaterThanOrEqual(3);
    expect(JSON.parse(exp.meta)).toMatchObject({ format: 'csv', kind: 'all' });
    expect(del).toMatchObject({ actor_id: admin.id, entity: 'contacts', count: 2 });
    expect(JSON.parse(settings.meta)).toEqual({ keys: 'lifecycleAuto' });
    // Nada en otro workspace.
    expect(await audit.listCrmAudit(admin.id)).toEqual([]);
  });

  it('un member sin permiso no deja rastro: lo que no pasó no se anota', async () => {
    const { owner, member, ids } = await workspace('deny');
    actAs(owner, member, 'member');
    expect((await exportRoute.GET(get('http://x/api/crm/export?entity=contacts&format=csv'))).status).toBe(403);
    expect((await bulkRoute.POST(post('http://x/api/crm/contacts/bulk', { action: 'delete', ids }))).status).toBe(403);
    expect(await audit.listCrmAudit(owner.id)).toEqual([]);
  });

  it('escribir nunca rompe la acción', async () => {
    const { owner } = await workspace('safe');
    actAs(owner, owner, 'owner');
    await expect(audit.logCrmAudit(session.user as never, 'export.file', { count: Number.NaN, target: 'x'.repeat(5000) })).resolves.toBeUndefined();
    const [row] = await audit.listCrmAudit(owner.id);
    expect(row.count).toBeNull();
    expect(row.target.length).toBe(300);
  });
});

describe('la página y la API', () => {
  it('solo admins; filtra por categoría y persona y pagina sin repetir', async () => {
    const { owner, admin, member } = await workspace('api');
    actAs(owner, member, 'member');
    expect((await auditRoute.GET(get('http://x/api/crm/audit'))).status).toBe(403);

    actAs(owner, admin, 'admin');
    for (let i = 0; i < 5; i++) await audit.logCrmAudit(session.user as never, 'export.file', { entity: 'deals', count: i });
    actAs(owner, owner, 'owner');
    await audit.logCrmAudit(session.user as never, 'settings.pipeline_created', { entity: 'deals', target: 'Renewals' });

    const all = (await (await auditRoute.GET(get('http://x/api/crm/audit'))).json()) as { rows: Array<{ action: string; actor_id: string }> };
    expect(all.rows).toHaveLength(6);
    const settings = (await (await auditRoute.GET(get('http://x/api/crm/audit?action=settings'))).json()) as { rows: Array<{ action: string }> };
    expect(settings.rows.map((r) => r.action)).toEqual(['settings.pipeline_created']);
    const byAdmin = (await (await auditRoute.GET(get(`http://x/api/crm/audit?actor=${admin.id}`))).json()) as { rows: Array<{ actor_id: string }> };
    expect(byAdmin.rows).toHaveLength(5);
    expect(byAdmin.rows.every((r) => r.actor_id === admin.id)).toBe(true);
    // Una acción desconocida no filtra por nada raro: trae todo.
    expect(((await (await auditRoute.GET(get('http://x/api/crm/audit?action=zzz'))).json()) as { rows: unknown[] }).rows).toHaveLength(6);

    const seen = new Set<string>();
    let cursor: string | null = null;
    do {
      const url: string = `http://x/api/crm/audit?limit=2${cursor ? `&before=${encodeURIComponent(cursor)}` : ''}`;
      const page = (await (await auditRoute.GET(get(url))).json()) as { rows: Array<{ id: string }>; next: string | null };
      for (const r of page.rows) {
        expect(seen.has(r.id)).toBe(false);
        seen.add(r.id);
      }
      cursor = page.next;
    } while (cursor);
    expect(seen.size).toBe(6);

    expect(await audit.listCrmAuditActors(owner.id)).toHaveLength(2);
  });

  it('el CSV trae la acción escrita y neutraliza fórmulas', async () => {
    const { owner } = await workspace('csv');
    actAs(owner, owner, 'owner');
    await audit.logCrmAudit(session.user as never, 'settings.property_deleted', { entity: 'contacts', target: '=HYPERLINK("x")' });
    const res = await auditRoute.GET(get('http://x/api/crm/audit?format=csv'));
    expect(res.headers.get('content-type')).toContain('text/csv');
    const text = await res.text();
    const [head, line] = text.trim().split('\n');
    expect(head.split(',')).toEqual(['created_at', 'actor', 'actor_id', 'category', 'action', 'description', 'object', 'count', 'target', 'ip']);
    expect(line).toContain('Settings,settings.property_deleted');
    expect(line).toContain(`"Deleted the property =HYPERLINK(""x"")"`);
    expect(line).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

describe('textos', () => {
  const entry = (action: string, over: Partial<import('@/lib/crm-audit').CrmAuditEntry> = {}) =>
    ({ id: 'a', workspace_id: 'w', actor_id: 'p', actor_label: 'P', action, entity: null, count: null, target: '', meta: '{}', ip: null, created_at: '2026-12-16T00:00:00.000Z', ...over }) as import('@/lib/crm-audit').CrmAuditEntry;

  it('cada acción tiene su texto en los tres idiomas', () => {
    for (const messages of [enCrm, esCrm, ptCrm]) {
      const t = createTranslator({ locale: 'en', messages: { crm: messages } as never, namespace: 'crm.audit' as never }) as unknown as (k: string, v?: unknown) => string;
      for (const action of audit.CRM_AUDIT_ACTIONS) {
        const text = describeLib.describeAudit(t, entry(action, { entity: 'contacts', target: 'Ventas', meta: JSON.stringify({ provider: 'hubspot' }) }));
        expect(text).not.toContain('crm.audit');
        expect(text).not.toMatch(/[{}]/);
      }
      for (const c of audit.CRM_AUDIT_CATEGORIES) expect(describeLib.auditCategoryLabel(t, entry(`${c}.x`))).not.toContain('crm.audit');
    }
  });

  it('los detalles: tipo de export, formato, import y ajustes', () => {
    const t = translator('crm.audit') as unknown as (k: string, v?: Record<string, string | number>) => string;
    expect(describeLib.describeAudit(t, entry('export.file', { entity: 'contacts' }))).toBe('Exported contacts');
    expect(describeLib.describeAudit(t, entry('import.api', { meta: '{"provider":"hubspot"}' }))).toBe('Started an import from HubSpot');
    expect(describeLib.describeAudit(t, entry('export.file', { entity: 'object', meta: '{"object":"Vehicles"}' }))).toBe('Exported Vehicles');
    expect(describeLib.auditDetails(t, entry('export.file', { meta: '{"kind":"view","format":"xlsx"}' }))).toEqual(['A view', 'XLSX']);
    expect(describeLib.auditDetails(t, entry('import.file', { meta: '{"created":2,"updated":1,"mode":"update","file":"list.csv"}' }))).toEqual([
      'list.csv',
      'Duplicates updated',
      '2 created, 1 updated',
    ]);
    expect(describeLib.auditDetails(t, entry('settings.general', { meta: '{"keys":"baseCurrency,nope"}' }))).toEqual(['Base currency']);
    expect(describeLib.auditDetails(t, entry('delete.purged', { meta: '{"all":true}' }))).toEqual(['Emptied the bin']);
  });

  it('poda lo que pasó el año', async () => {
    const { owner } = await workspace('prune');
    actAs(owner, owner, 'owner');
    await audit.logCrmAudit(session.user as never, 'import.undone', { count: 1 });
    const future = new Date(Date.now() + (audit.CRM_AUDIT_RETENTION_DAYS + 1) * 86_400_000);
    expect(await audit.pruneCrmAudit(future)).toBeGreaterThanOrEqual(1);
    expect(await audit.listCrmAudit(owner.id)).toEqual([]);
  });
});
