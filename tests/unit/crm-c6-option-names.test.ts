/**
 * CRM C6: una opción propia no puede llamarse como una de fábrica (su clave o
 * su nombre en en, es o pt, aunque esté renombrada), sin distinguir mayúsculas
 * ni acentos: la IA y el import buscan por nombre y por clave y las confundían.
 * Acceso por la ruta (anónimo, member, owner) y aislamiento entre workspaces.
 * Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { addOption, listOptionSets, OptionError, updateOption } from '@/lib/crm-property-options';
import { builtinOptionNames, normalizeOptionName } from '@/lib/crm-option-names';
import type { SessionUser } from '@/lib/session';
import { makeUser } from './helpers';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const route = await import('@/app/api/crm/property-options/route');

beforeEach(() => {
  session.user = null;
});

const post = (body: unknown) =>
  new NextRequest('http://x/api/crm/property-options', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'ok';
  } catch (e) {
    return e instanceof OptionError ? e.code : String(e);
  }
}

describe('nombres de opciones: puros', () => {
  it('normaliza mayúsculas, acentos y espacios; junta clave y nombres traducidos', () => {
    expect(normalizeOptionName('  Négocio   NOVO ')).toBe('negocio novo');
    expect(builtinOptionNames('lifecycle', 'customer')).toEqual(expect.arrayContaining(['customer', 'cliente']));
    expect(builtinOptionNames('dealType', 'newbusiness')).toEqual(expect.arrayContaining(['newbusiness', 'new business', 'negocio nuevo', 'negocio novo']));
    expect(builtinOptionNames('leadStatus', 'in_progress')).toEqual(expect.arrayContaining(['in progress', 'en curso', 'em andamento']));
  });
});

describe('nombres de opciones: al agregar y renombrar', () => {
  it('una propia no se llama como una de fábrica, en ningún idioma ni con otros acentos', async () => {
    const u = await makeUser('c6-names');
    for (const name of ['customer', 'Customer', 'CLIENTE', 'Clienté', 'Oportunidad', 'oportunidade', 'Evangelist']) {
      expect(await code(addOption(u.id, 'lifecycle', name)), name).toBe('option_duplicate');
    }
    for (const name of ['En curso', 'em andamento', 'In progress', 'in_progress']) {
      expect(await code(addOption(u.id, 'leadStatus', name)), name).toBe('option_duplicate');
    }
    for (const name of ['New business', 'newbusiness', 'Negócio novo', 'negocio existente']) {
      expect(await code(addOption(u.id, 'dealType', name)), name).toBe('option_duplicate');
    }
    // Lo que no choca, sí.
    expect(await code(addOption(u.id, 'lifecycle', 'Partner'))).toBe('ok');
    expect(await code(addOption(u.id, 'dealType', 'Renewal'))).toBe('ok');
    // Y una propia tampoco se repite con otros acentos o mayúsculas.
    expect(await code(addOption(u.id, 'lifecycle', 'PÄRTNER'))).toBe('option_duplicate');
  });

  it('renombrada, una de fábrica sigue reservando su nombre; puede volver a su nombre; otra no lo toma', async () => {
    const u = await makeUser('c6-names-rename');
    await updateOption(u.id, 'lifecycle', 'customer', { label: 'Client' });
    expect(await code(addOption(u.id, 'lifecycle', 'Customer'))).toBe('option_duplicate');
    expect(await code(addOption(u.id, 'lifecycle', 'client'))).toBe('option_duplicate');
    // Volver a su propio nombre traducido: vale.
    expect(await code(updateOption(u.id, 'lifecycle', 'customer', { label: 'Cliente' }))).toBe('ok');
    // Otra de fábrica o una propia no pueden llamarse como ella.
    expect(await code(updateOption(u.id, 'lifecycle', 'lead', { label: 'Customer' }))).toBe('option_duplicate');
    const partner = await addOption(u.id, 'lifecycle', 'Partner');
    expect(await code(updateOption(u.id, 'lifecycle', partner.value, { label: 'Oportunidade' }))).toBe('option_duplicate');
    expect(await code(updateOption(u.id, 'lifecycle', partner.value, { label: 'Reseller' }))).toBe('ok');
    expect((await listOptionSets(u.id)).lifecycle.find((o) => o.value === partner.value)?.label).toBe('Reseller');
  });

  it('archivadas, claves opt_, caracteres invisibles y de ancho completo también cuentan', async () => {
    const u = await makeUser('c6-names-edge');
    const partner = await addOption(u.id, 'lifecycle', 'Partner');
    await updateOption(u.id, 'lifecycle', partner.value, { archived: true });
    expect(await code(addOption(u.id, 'lifecycle', 'partner'))).toBe('option_duplicate');
    expect(await code(addOption(u.id, 'lifecycle', partner.value))).toBe('option_duplicate');
    expect(await code(addOption(u.id, 'lifecycle', 'Clien\u200bte'))).toBe('option_duplicate');
    expect(await code(addOption(u.id, 'lifecycle', '\uff23liente'))).toBe('option_duplicate');
    // Un nombre con un carácter invisible se guarda sin él.
    const vip = await addOption(u.id, 'lifecycle', 'V\u200bIP');
    expect(vip.label).toBe('VIP');
    // Renombrar a sí misma con otras mayúsculas: vale.
    expect(await code(updateOption(u.id, 'lifecycle', vip.value, { label: 'vip' }))).toBe('ok');
  });

  it('el import prefiere una propia con ese nombre antes que el mapeo de otros CRMs', async () => {
    const u = await makeUser('c6-names-import');
    const attempted = await addOption(u.id, 'leadStatus', 'Attempted to contact');
    const { importContacts } = await import('@/lib/crm-import');
    const res = await importContacts(u.id, [{ email: `att-${Math.random().toString(36).slice(2, 8)}@example.test`, firstName: 'Ari', leadStatus: 'Attempted to contact' }], 'skip');
    expect(res.created).toBe(1);
    const { getDb } = await import('@/lib/db');
    const row = (await getDb().prepare("SELECT lead_status FROM crm_contacts WHERE user_id = ? AND first_name = 'Ari'").get(u.id)) as { lead_status: string };
    expect(row.lead_status).toBe(attempted.value);
  });

  it('las propias de otro workspace no reservan nombres', async () => {
    const a = await makeUser('c6-names-a');
    const b = await makeUser('c6-names-b');
    await addOption(b.id, 'lifecycle', 'Partner');
    expect(await code(addOption(a.id, 'lifecycle', 'Partner'))).toBe('ok');
  });
});

describe('nombres de opciones: por la ruta', () => {
  it('anónimo 401, member 403, owner 400 option_duplicate con un nombre de fábrica', async () => {
    const w = await workspaceWithMember('c6-names-route');
    expect((await route.POST(post({ action: 'add', property: 'lifecycle', label: 'Oportunidad' }))).status).toBe(401);
    session.user = asMember(w.owner, w.member);
    expect((await route.POST(post({ action: 'add', property: 'lifecycle', label: 'Oportunidad' }))).status).toBe(403);
    session.user = asOwner(w.owner);
    const res = await route.POST(post({ action: 'add', property: 'lifecycle', label: 'Oportunidad' }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('option_duplicate');
    expect((await route.POST(post({ action: 'add', property: 'lifecycle', label: 'Trial user' }))).status).toBe(200);
  });
});
