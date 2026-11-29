/**
 * CRM C8: propiedades de fábrica de contacto que HubSpot trae de serie
 * (celular, dirección, provincia o estado, código postal, zona horaria y
 * LinkedIn). Alta, cambio y vaciado; la zona horaria con su nombre canónico y
 * una que no existe rechazada; acceso a las rutas (anónimo, otro workspace,
 * member sin acceso al contacto, owner); import CSV (alias y una zona mala que
 * no frena la fila), la zona de HubSpot, merge, formularios y lo que lee la IA.
 * Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createContact, mergeContacts, updateContact } from '@/lib/crm';
import { buildRecordContext } from '@/lib/crm-ai';
import { coerceFieldValue } from '@/lib/crm-ai-assistant';
import { CrmRefError } from '@/lib/crm-refs';
import { cleanSourceTimeZone, cleanTimeZone, timeZoneOptions } from '@/lib/crm-contact-props';
import { importContacts } from '@/lib/crm-import';
import { createForm, submitForm } from '@/lib/crm-forms';
import type { FormField } from '@/lib/crm-forms-schema';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { guessMapping } from '@/components/crm/csv';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const list = await import('@/app/api/crm/contacts/route');
const one = await import('@/lib/routes/crm/contacts/[id]/route');

beforeEach(() => {
  session.user = null;
});

const uid = () => Math.random().toString(36).slice(2, 8);
const json = (url: string, method: string, body: unknown) =>
  new NextRequest(url, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const patch = (id: string, body: unknown) => one.PATCH(json(`http://x/api/crm/contacts/${id}`, 'PATCH', body), { params: Promise.resolve({ id }) });

const PROPS = { mobilePhone: '+54 9 11 5555 0101', streetAddress: 'Av. Siempreviva 742', state: 'Buenos Aires', postalCode: 'C1000', timeZone: 'america/new_york', linkedinUrl: 'https://www.linkedin.com/in/example' };

describe('propiedades de contacto: zona horaria (puro)', () => {
  it('nombre canónico, vacía vale, una que no existe no; la de HubSpot con _slash_', () => {
    expect(cleanTimeZone('america/new_york')).toBe('America/New_York');
    expect(cleanTimeZone('  ')).toBe('');
    expect(cleanTimeZone('Mars/Base')).toBeNull();
    expect(cleanSourceTimeZone('america_slash_new_york')).toBe('America/New_York');
    expect(cleanSourceTimeZone('nowhere_slash_land')).toBeNull();
    // Como la muestra el selector, sin desfases sueltos; UTC está en la lista.
    expect(cleanTimeZone('America/New York')).toBe('America/New_York');
    expect(cleanTimeZone('+03:00')).toBeNull();
    expect(cleanTimeZone('america_slash_new_york')).toBe('America/New_York');
    expect(timeZoneOptions('').some((o) => o.value === 'UTC')).toBe(true);
    // El asistente de IA solo propone una zona que existe.
    expect(coerceFieldValue('contact', 'timeZone', 'america/new_york')).toBe('America/New_York');
    expect(coerceFieldValue('contact', 'timeZone', 'Eastern Time')).toBeNull();
    const opts = timeZoneOptions('Custom/Zone');
    expect(opts[0]).toEqual({ value: '', label: '—' });
    expect(opts.some((o) => o.value === 'Custom/Zone')).toBe(true);
  });
});

describe('propiedades de contacto: guardar', () => {
  it('alta, cambio y vaciado; una zona que no existe no se guarda', async () => {
    const w = await workspaceWithMember('c8-props');
    const ws = w.owner.id;
    const c = await createContact(ws, { firstName: 'Ana', email: `ana-${uid()}@example.test`, ...PROPS });
    expect(c).toMatchObject({
      mobile_phone: PROPS.mobilePhone,
      street_address: PROPS.streetAddress,
      state: 'Buenos Aires',
      postal_code: 'C1000',
      time_zone: 'America/New_York',
      linkedin_url: PROPS.linkedinUrl,
    });
    expect(await updateContact(ws, c.id, { state: 'Córdoba', timeZone: '' })).toMatchObject({ state: 'Córdoba', time_zone: '', postal_code: 'C1000' });
    await expect(updateContact(ws, c.id, { timeZone: 'Mars/Base' })).rejects.toBeInstanceOf(CrmRefError);
    await expect(createContact(ws, { firstName: 'Bad', timeZone: 'Mars/Base' })).rejects.toBeInstanceOf(CrmRefError);
  });

  it('rutas: anónimo 401; owner crea y cambia; zona mala 400; otro workspace y member sin acceso 404', async () => {
    const w = await workspaceWithMember('c8-props-route');
    const ws = w.owner.id;
    expect((await list.POST(json('http://x/api/crm/contacts', 'POST', { firstName: 'Anon', ...PROPS }))).status).toBe(401);

    session.user = asOwner(w.owner);
    const res = await list.POST(json('http://x/api/crm/contacts', 'POST', { firstName: 'Route', email: `route-${uid()}@example.test`, ...PROPS }));
    expect(res.status).toBe(201);
    const created = (await res.json()) as { id: string; time_zone: string; mobile_phone: string };
    expect(created.time_zone).toBe('America/New_York');
    expect((await patch(created.id, { postalCode: 'X5000', linkedinUrl: '' })).status).toBe(200);
    expect((await patch(created.id, { timeZone: 'Mars/Base' })).status).toBe(400);
    const row = (await getDb().prepare('SELECT postal_code, linkedin_url FROM crm_contacts WHERE id = ?').get(created.id)) as { postal_code: string; linkedin_url: string };
    expect(row).toEqual({ postal_code: 'X5000', linkedin_url: '' });

    session.user = asOwner(w.stranger);
    expect((await patch(created.id, { state: 'Elsewhere' })).status).toBe(404);

    // Member con visibilidad "solo los suyos": el contacto de otro no lo ve ni lo cambia.
    await setMemberVisibility(ws, 'mine');
    session.user = asMember(w.owner, w.member);
    expect((await patch(created.id, { state: 'Mine' })).status).toBe(404);
    expect(((await getDb().prepare('SELECT state FROM crm_contacts WHERE id = ?').get(created.id)) as { state: string }).state).toBe('Buenos Aires');
  });
});

describe('propiedades de contacto: import, merge, formularios e IA', () => {
  it('import CSV: los encabezados se mapean solos; una zona mala queda afuera con aviso y la fila entra', async () => {
    expect(guessMapping(['Mobile', 'Street Address', 'State/Region', 'Zip', 'Time zone', 'LinkedIn'], 'contacts')).toEqual([
      'mobilePhone',
      'streetAddress',
      'state',
      'postalCode',
      'timeZone',
      'linkedinUrl',
    ]);
    const w = await workspaceWithMember('c8-props-import');
    const ws = w.owner.id;
    const email = `imp-${uid()}@example.test`;
    const res = await importContacts(ws, [{ email, firstName: 'Imp', ...PROPS, timeZone: 'Mars/Base' }], 'skip');
    expect(res.created).toBe(1);
    expect(res.errors.some((e) => e.includes('time zone') && e.includes('Mars/Base'))).toBe(true);
    const row = (await getDb().prepare('SELECT mobile_phone, state, time_zone FROM crm_contacts WHERE user_id = ? AND email = ?').get(ws, email)) as Record<string, string>;
    expect(row).toEqual({ mobile_phone: PROPS.mobilePhone, state: 'Buenos Aires', time_zone: '' });

    // Solo celular: también va al teléfono (llamadas y match de Inbox y Lines); con teléfono, no se pisa.
    const onlyMobile = `mob-${uid()}@example.test`;
    const both = `both-${uid()}@example.test`;
    await importContacts(ws, [{ email: onlyMobile, mobilePhone: '+54 11 3333 0000' }, { email: both, phone: '+54 11 2222 0000', mobilePhone: '+54 11 3333 1111' }], 'skip');
    const phones = (await getDb().prepare('SELECT email, phone, mobile_phone FROM crm_contacts WHERE user_id = ? AND email IN (?, ?)').all(ws, onlyMobile, both)) as Array<Record<string, string>>;
    expect(phones.find((p) => p.email === onlyMobile)).toMatchObject({ phone: '+54 11 3333 0000', mobile_phone: '+54 11 3333 0000' });
    expect(phones.find((p) => p.email === both)).toMatchObject({ phone: '+54 11 2222 0000', mobile_phone: '+54 11 3333 1111' });
  });

  it('import CSV: si el workspace ya tiene una propiedad propia con ese nombre, la columna sigue yendo a esa', () => {
    expect(guessMapping(['LinkedIn', 'Zip', 'Mobile'], 'contacts', [{ name: 'linkedin', label: 'LinkedIn' }])).toEqual(['custom.linkedin', 'postalCode', 'mobilePhone']);
  });

  it('merge: el que queda completa lo que le falta con el otro', async () => {
    const w = await workspaceWithMember('c8-props-merge');
    const ws = w.owner.id;
    const keep = await createContact(ws, { firstName: 'Keep', email: `keep-${uid()}@example.test`, state: 'Mendoza' });
    const drop = await createContact(ws, { firstName: 'Drop', email: `drop-${uid()}@example.test`, ...PROPS });
    const merged = await mergeContacts(ws, keep.id, drop.id);
    expect(merged).toMatchObject({ state: 'Mendoza', mobile_phone: PROPS.mobilePhone, postal_code: 'C1000', time_zone: 'America/New_York' });
  });

  it('formulario: un campo mapeado al celular y a la dirección los completa en el contacto nuevo', async () => {
    const w = await workspaceWithMember('c8-props-form');
    const ws = w.owner.id;
    const fields: FormField[] = [
      { id: 'email', type: 'email', label: 'Email', property: 'email', required: true },
      { id: 'cel', type: 'text', label: 'Cel', property: 'mobilePhone', required: false },
      { id: 'dir', type: 'text', label: 'Dir', property: 'streetAddress', required: false },
    ];
    const form = await createForm(ws, { name: 'Alta', fields, settings: { minSubmitSeconds: 0, updateExisting: false } });
    const email = `form-${uid()}@form.test`;
    expect(await submitForm(form.token, { values: { email, cel: '+54 11 4444 0000', dir: 'Calle Falsa 123' }, elapsedMs: 9000 })).toMatchObject({ ok: true, created: true });
    const row = (await getDb().prepare('SELECT mobile_phone, street_address FROM crm_contacts WHERE user_id = ? AND email = ?').get(ws, email)) as Record<string, string>;
    expect(row).toEqual({ mobile_phone: '+54 11 4444 0000', street_address: 'Calle Falsa 123' });
  });

  it('la ficha que lee la IA nombra celular, provincia, zona y LinkedIn, pero no la dirección ni el código postal', async () => {
    const w = await workspaceWithMember('c8-props-ai');
    const ws = w.owner.id;
    const c = await createContact(ws, { firstName: 'Ai', email: `ai-${uid()}@example.test`, city: 'La Plata', ...PROPS });
    const ctx = await buildRecordContext(ws, 'contact', c.id, null);
    const props = ctx!.lines.find((l) => l.startsWith('Properties:'))!;
    expect(props).toContain(`mobile ${PROPS.mobilePhone}`);
    expect(props).toContain('La Plata, Buenos Aires');
    expect(props).toContain('time zone America/New_York');
    expect(props).toContain('LinkedIn https://www.linkedin.com/in/example');
    expect(props).not.toContain('Siempreviva');
    expect(props).not.toContain('C1000');
  });
});
