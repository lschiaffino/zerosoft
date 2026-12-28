/**
 * CRM: "Crear y asociar empresas con los contactos" (como HubSpot). Un
 * contacto con un dominio de trabajo sin empresa crea una con ese dominio y
 * queda asociado, solo con el ajuste prendido; nunca para correo personal,
 * nunca un duplicado de una empresa que quien escribe no ve, y una sola
 * empresa aunque dos altas lleguen a la vez. El ajuste lo cambian solo los
 * admins. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCompany, createContact, updateContact } from '@/lib/crm';
import { getCrmSettings, updateCrmSettings } from '@/lib/crm-currency';
import { companyDomainFromEmailDomain, companyNameFromDomain } from '@/lib/crm-auto-company';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const settingsRoute = await import('@/app/api/crm/settings/route');

beforeEach(() => {
  session.user = null;
});

const uid = () => crypto.randomUUID().slice(0, 8);

async function companiesWith(ws: string, domain: string) {
  return (await getDb()
    .prepare('SELECT id, name, domain, owner_id FROM crm_companies WHERE user_id = ? AND domain = ?')
    .all(ws, domain)) as Array<{ id: string; name: string; domain: string; owner_id: string | null }>;
}

async function primaryCompany(contactId: string) {
  const row = (await getDb()
    .prepare('SELECT company_id FROM crm_contact_companies WHERE contact_id = ? AND is_primary = 1')
    .get(contactId)) as { company_id: string } | undefined;
  return row?.company_id ?? null;
}

describe('nombre y dominio de la empresa', () => {
  it('saca el nombre del label registrable', () => {
    expect(companyNameFromDomain('acme.com')).toBe('Acme');
    expect(companyNameFromDomain('norte-labs.io')).toBe('Norte Labs');
    expect(companyNameFromDomain('acme.com.ar')).toBe('Acme');
    expect(companyNameFromDomain('sales.acme.co.uk')).toBe('Acme');
    expect(companyNameFromDomain('eu.acme.com')).toBe('Acme');
  });

  it('limpia el dominio y descarta lo que no es un dominio', () => {
    expect(companyDomainFromEmailDomain('WWW.Acme.com.')).toBe('acme.com');
    expect(companyDomainFromEmailDomain('localhost')).toBe('');
    expect(companyDomainFromEmailDomain('')).toBe('');
    expect(companyDomainFromEmailDomain('a b.com')).toBe('');
  });
});

describe('alta de contactos con el ajuste', () => {
  it('apagado por defecto: el contacto queda sin empresa', async () => {
    const w = await workspaceWithMember('acc-off');
    expect((await getCrmSettings(w.owner.id)).autoCreateCompany).toBe(false);
    const domain = `off-${uid()}.com`;
    const c = await createContact(w.owner.id, { email: `ana@${domain}` });
    expect(c.company_id).toBeNull();
    expect(await companiesWith(w.owner.id, domain)).toHaveLength(0);
  });

  it('prendido: crea la empresa con el owner del contacto y asocia; la segunda alta la reutiliza', async () => {
    const w = await workspaceWithMember('acc-on');
    await updateCrmSettings(w.owner.id, { autoCreateCompany: true });
    const domain = `norte-labs-${uid()}.com`;
    const first = await createContact(w.owner.id, { email: `ana@${domain}`, ownerId: w.member.id });
    const rows = await companiesWith(w.owner.id, domain);
    expect(rows).toHaveLength(1);
    expect(rows[0].name.startsWith('Norte Labs')).toBe(true);
    expect(rows[0].owner_id).toBe(w.member.id);
    expect(first.company_id).toBe(rows[0].id);
    expect(await primaryCompany(first.id)).toBe(rows[0].id);

    const second = await createContact(w.owner.id, { email: `bruno@${domain.toUpperCase()}` });
    expect(second.company_id).toBe(rows[0].id);
    expect(await companiesWith(w.owner.id, domain)).toHaveLength(1);
  });

  it('correo personal y empresa explícita: no crea nada', async () => {
    const w = await workspaceWithMember('acc-free');
    await updateCrmSettings(w.owner.id, { autoCreateCompany: true });
    const before = Number(((await getDb().prepare('SELECT COUNT(*) AS n FROM crm_companies WHERE user_id = ?').get(w.owner.id)) as { n: number }).n);
    const free = await createContact(w.owner.id, { email: `ana-${uid()}@gmail.com` });
    expect(free.company_id).toBeNull();
    const chosen = await createCompany(w.owner.id, { name: 'Chosen' });
    const explicit = await createContact(w.owner.id, { email: `bruno@explicit-${uid()}.com`, companyId: chosen.id });
    expect(explicit.company_id).toBe(chosen.id);
    const after = Number(((await getDb().prepare('SELECT COUNT(*) AS n FROM crm_companies WHERE user_id = ?').get(w.owner.id)) as { n: number }).n);
    expect(after).toBe(before + 1);
  });

  it('una empresa con ese dominio que quien escribe no ve: ni otra empresa ni vínculo', async () => {
    const w = await workspaceWithMember('acc-hidden');
    await updateCrmSettings(w.owner.id, { autoCreateCompany: true });
    const domain = `hidden-${uid()}.com`;
    await createCompany(w.owner.id, { name: 'Hidden', domain, ownerId: w.owner.id });
    const c = await createContact(w.owner.id, { email: `ana@${domain}`, ownerId: w.member.id }, undefined, { linkScope: [w.member.id] });
    expect(c.company_id).toBeNull();
    expect(await companiesWith(w.owner.id, domain)).toHaveLength(1);
  });

  it('una empresa guardada con www. cuenta como la misma', async () => {
    const w = await workspaceWithMember('acc-www');
    await updateCrmSettings(w.owner.id, { autoCreateCompany: true });
    const domain = `www-${uid()}.com`;
    await createCompany(w.owner.id, { name: 'Www', domain: `www.${domain}` });
    await createContact(w.owner.id, { email: `ana@${domain}` });
    expect(await companiesWith(w.owner.id, domain)).toHaveLength(0);
  });

  it('dos altas a la vez con el mismo dominio crean una sola empresa', async () => {
    const w = await workspaceWithMember('acc-race');
    await updateCrmSettings(w.owner.id, { autoCreateCompany: true });
    const domain = `race-${uid()}.com`;
    const [a, b] = await Promise.all([
      createContact(w.owner.id, { email: `ana@${domain}` }),
      createContact(w.owner.id, { email: `bruno@${domain}` }),
    ]);
    const rows = await companiesWith(w.owner.id, domain);
    expect(rows).toHaveLength(1);
    expect(a.company_id).toBe(rows[0].id);
    expect(b.company_id).toBe(rows[0].id);
  });

  it('un email ya usado no deja una empresa suelta', async () => {
    const w = await workspaceWithMember('acc-taken');
    const domain = `taken-${uid()}.com`;
    await createContact(w.owner.id, { email: `ana@${domain}` });
    await updateCrmSettings(w.owner.id, { autoCreateCompany: true });
    await expect(createContact(w.owner.id, { email: `ana@${domain}` })).rejects.toThrow();
    expect(await companiesWith(w.owner.id, domain)).toHaveLength(0);
  });
});

describe('cambio de email', () => {
  it('crea la empresa cuando el email cambia, no al guardar el mismo', async () => {
    const w = await workspaceWithMember('acc-upd');
    const domain = `upd-${uid()}.com`;
    const c = await createContact(w.owner.id, { email: `ana@${domain}` });
    await updateCrmSettings(w.owner.id, { autoCreateCompany: true });
    const same = await updateContact(w.owner.id, c.id, { email: `ana@${domain}` });
    expect(same?.company_id).toBeNull();
    expect(await companiesWith(w.owner.id, domain)).toHaveLength(0);

    const next = `next-${uid()}.com`;
    const moved = await updateContact(w.owner.id, c.id, { email: `ana@${next}` });
    const rows = await companiesWith(w.owner.id, next);
    expect(rows).toHaveLength(1);
    expect(moved?.company_id).toBe(rows[0].id);
    expect(await primaryCompany(c.id)).toBe(rows[0].id);
  });
});

describe('PATCH /api/crm/settings autoCreateCompany', () => {
  const patch = (body: unknown) =>
    new NextRequest('http://x/api/crm/settings', { method: 'PATCH', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

  it('anónimo 401, miembro 403, otro workspace no toca este, owner y admin lo cambian', async () => {
    const w = await workspaceWithMember('acc-route');
    expect((await settingsRoute.PATCH(patch({ autoCreateCompany: true }))).status).toBe(401);
    session.user = asMember(w.owner, w.member);
    expect((await settingsRoute.PATCH(patch({ autoCreateCompany: true }))).status).toBe(403);
    session.user = asOwner(w.stranger);
    expect((await settingsRoute.PATCH(patch({ autoCreateCompany: true }))).status).toBe(200);
    expect((await getCrmSettings(w.owner.id)).autoCreateCompany).toBe(false);
    session.user = asOwner(w.owner);
    const res = await settingsRoute.PATCH(patch({ autoCreateCompany: true }));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { autoCreateCompany: boolean }).autoCreateCompany).toBe(true);
    session.user = asMember(w.owner, w.friend, 'admin');
    expect((await settingsRoute.PATCH(patch({ autoCreateCompany: false }))).status).toBe(200);
    expect((await getCrmSettings(w.owner.id)).autoCreateCompany).toBe(false);
    // Otros ajustes no lo apagan.
    await updateCrmSettings(w.owner.id, { autoCreateCompany: true });
    await updateCrmSettings(w.owner.id, { lifecycleAuto: false });
    expect((await getCrmSettings(w.owner.id)).autoCreateCompany).toBe(true);
    expect((await settingsRoute.PATCH(patch({ autoCreateCompany: 'yes' }))).status).toBe(400);
  });
});
