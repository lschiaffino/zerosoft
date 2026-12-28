/**
 * Emails adicionales de un contacto (lib/crm-contact-email.ts, como
 * hs_additional_emails de HubSpot): la regla de identidad con el principal,
 * agregar, quitar y pasar a principal, búsqueda y asociaciones, actividad de
 * email, fusión, papelera, import CSV, rutas y aislamiento entre workspaces.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { createContact, deleteContact, getContact, listContacts, mergeContacts, searchAll, updateContact } from '@/lib/crm';
import {
  cleanAdditionalEmails,
  ContactEmailTakenError,
  contactsByEmails,
  findContactByEmail,
  listAdditionalEmails,
  splitAdditionalEmails,
} from '@/lib/crm-contact-email';
import { searchAssociable } from '@/lib/crm-assoc-search';
import { contactsByEmail } from '@/lib/crm-email-sync';
import { importContacts } from '@/lib/crm-import';
import { listTrash, restoreTrash } from '@/lib/crm-trash';
import { sessionScope, setMemberVisibility } from '@/lib/crm-visibility';
import type { SessionUser } from '@/lib/session';
import { createApiKey } from '@/lib/api-auth';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));

const contactRoute = await import('@/lib/routes/crm/contacts/[id]/route');
const v1Contact = await import('@/lib/routes/v1/crm/contacts/[id]/route');

beforeEach(() => {
  session.user = null;
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const patch = (id: string, body: unknown) =>
  contactRoute.PATCH(
    new NextRequest(`http://x/api/crm/contacts/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    ctx(id),
  );

async function taken(p: Promise<unknown>): Promise<ContactEmailTakenError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ContactEmailTakenError);
  return err as ContactEmailTakenError;
}

describe('emails adicionales: funciones puras', () => {
  it('cleanAdditionalEmails saca vacíos, repetidos (sin mayúsculas) y el principal', () => {
    expect(cleanAdditionalEmails([' Dos@x.test ', 'dos@x.test', '', 'UNO@x.test', 'tres@x.test'], 'uno@x.test')).toEqual(['Dos@x.test', 'tres@x.test']);
    expect(cleanAdditionalEmails(['a@x.test'], '')).toEqual(['a@x.test']);
    expect(cleanAdditionalEmails(Array.from({ length: 80 }, (_, i) => `n${i}@x.test`), '')).toHaveLength(50);
  });

  it('splitAdditionalEmails lee el formato de HubSpot (;) y descarta lo que no es email', () => {
    expect(splitAdditionalEmails('a@x.test;b@x.test; c@x.test ;;nada')).toEqual(['a@x.test', 'b@x.test', 'c@x.test']);
    expect(splitAdditionalEmails('')).toEqual([]);
    expect(splitAdditionalEmails(null)).toEqual([]);
  });
});

describe('emails adicionales: la regla de identidad', () => {
  it('se guardan al crear y cuentan como identidad para otro alta, sin importar mayúsculas ni espacios', async () => {
    const ws = (await makeUser('ae-create')).id;
    const c = await createContact(ws, { email: 'prima@uno.test', additionalEmails: ['Otra@Uno.test', 'prima@uno.test', 'otra@uno.test'] });
    expect(await listAdditionalEmails(ws, c.id)).toEqual(['Otra@Uno.test']);
    // Un alta con ese email (como principal o como adicional) choca con el contacto.
    expect((await taken(createContact(ws, { email: '  OTRA@uno.test ' }))).existing.id).toBe(c.id);
    expect((await taken(createContact(ws, { email: 'nuevo@uno.test', additionalEmails: ['PRIMA@uno.test'] }))).existing.id).toBe(c.id);
    // El que falló no dejó nada.
    expect(await findContactByEmail(ws, 'nuevo@uno.test')).toBeNull();
    expect((await findContactByEmail(ws, 'otra@uno.test'))?.id).toBe(c.id);
  });

  it('sin principal, el primer adicional pasa a principal', async () => {
    const ws = (await makeUser('ae-noprimary')).id;
    const c = await createContact(ws, { firstName: 'Sin', additionalEmails: ['uno@sin.test', 'dos@sin.test'] });
    expect(c.email).toBe('uno@sin.test');
    expect(await listAdditionalEmails(ws, c.id)).toEqual(['dos@sin.test']);
  });

  it('editar: agregar uno de otro contacto falla sin tocar nada; el principal tampoco puede ser el adicional de otro', async () => {
    const ws = (await makeUser('ae-edit')).id;
    const a = await createContact(ws, { email: 'a@edit.test', additionalEmails: ['a2@edit.test'] });
    const b = await createContact(ws, { email: 'b@edit.test', firstName: 'Be' });
    expect((await taken(updateContact(ws, b.id, { firstName: 'Cambiado', additionalEmails: ['A2@edit.test'] }))).existing.id).toBe(a.id);
    expect((await taken(updateContact(ws, b.id, { additionalEmails: ['a@edit.test'] }))).existing.id).toBe(a.id);
    expect((await getContact(ws, b.id))!.contact.first_name).toBe('Be');
    expect(await listAdditionalEmails(ws, b.id)).toEqual([]);
    expect((await taken(updateContact(ws, b.id, { email: 'a2@edit.test' }))).existing.id).toBe(a.id);
    expect((await getContact(ws, b.id))!.contact.email).toBe('b@edit.test');
  });

  it('pasar uno a principal: el viejo principal queda como adicional y nada se repite', async () => {
    const ws = (await makeUser('ae-swap')).id;
    const c = await createContact(ws, { email: 'viejo@swap.test', additionalEmails: ['nuevo@swap.test', 'otro@swap.test'] });
    await updateContact(ws, c.id, { email: 'nuevo@swap.test', additionalEmails: ['viejo@swap.test', 'otro@swap.test', 'nuevo@swap.test'] });
    const d = (await getContact(ws, c.id))!;
    expect(d.contact.email).toBe('nuevo@swap.test');
    expect(d.additionalEmails.sort()).toEqual(['otro@swap.test', 'viejo@swap.test']);
    // Cambiar solo el principal a uno adicional propio lo saca de la lista (sin pedir la lista).
    await updateContact(ws, c.id, { email: 'OTRO@swap.test' });
    expect((await getContact(ws, c.id))!.additionalEmails).toEqual(['viejo@swap.test']);
  });

  it('quitar el principal: el primer adicional pasa a principal; sin adicionales queda vacío', async () => {
    const ws = (await makeUser('ae-clear')).id;
    const c = await createContact(ws, { email: 'p@clear.test', additionalEmails: ['s1@clear.test', 's2@clear.test'] });
    await updateContact(ws, c.id, { email: '' });
    let d = (await getContact(ws, c.id))!;
    expect(d.contact.email).toBe('s1@clear.test');
    expect(d.additionalEmails).toEqual(['s2@clear.test']);
    await updateContact(ws, c.id, { additionalEmails: [] });
    await updateContact(ws, c.id, { email: '' });
    d = (await getContact(ws, c.id))!;
    expect(d.contact.email).toBe('');
    expect(d.additionalEmails).toEqual([]);
  });

  it('quitar uno lo libera para otro contacto, y el cambio queda en el historial', async () => {
    const ws = (await makeUser('ae-free')).id;
    const a = await createContact(ws, { email: 'a@free.test', additionalEmails: ['suelto@free.test'] });
    await updateContact(ws, a.id, { additionalEmails: [] }, undefined, 'quien@free.test');
    const b = await createContact(ws, { email: 'suelto@free.test' });
    expect((await findContactByEmail(ws, 'suelto@free.test'))?.id).toBe(b.id);
    const events = (await getDb()
      .prepare("SELECT old_value, new_value FROM crm_property_events WHERE entity_id = ? AND field = 'additional_emails'")
      .all(a.id)) as Array<{ old_value: string; new_value: string }>;
    expect(events).toEqual([{ old_value: 'suelto@free.test', new_value: '' }]);
  });

  it('otro workspace: el mismo email adicional no choca ni se encuentra', async () => {
    const ws1 = (await makeUser('ae-ws1')).id;
    const ws2 = (await makeUser('ae-ws2')).id;
    await createContact(ws1, { email: 'a@ws.test', additionalEmails: ['compartido@ws.test'] });
    const other = await createContact(ws2, { email: 'compartido@ws.test' });
    expect(other.email).toBe('compartido@ws.test');
    expect((await findContactByEmail(ws2, 'compartido@ws.test'))?.id).toBe(other.id);
    expect((await contactsByEmails(ws2, ['compartido@ws.test'])).get('compartido@ws.test')?.id).toBe(other.id);
  });
});

describe('emails adicionales: búsqueda y actividad', () => {
  it('la lista, la búsqueda global y la de asociaciones encuentran por un email adicional; un contacto oculto no sale', async () => {
    const w = await workspaceWithMember('ae-search');
    await setMemberVisibility(w.owner.id, 'mine');
    const mine = await createContact(w.owner.id, { email: 'mia@busca.test', firstName: 'Mia', ownerId: w.member.id, additionalEmails: ['alterno-mia@busca.test'] });
    const hidden = await createContact(w.owner.id, { email: 'oculta@busca.test', firstName: 'Oculta', ownerId: w.friend.id, additionalEmails: ['alterno-oculta@busca.test'] });
    const memberScope = await sessionScope(asMember(w.owner, w.member));
    const ownerScope = await sessionScope(asOwner(w.owner));

    expect((await listContacts(w.owner.id, { q: 'alterno-mia', ownerScope: memberScope })).rows.map((r) => r.id)).toEqual([mine.id]);
    expect((await listContacts(w.owner.id, { q: 'alterno-oculta', ownerScope: memberScope })).rows).toEqual([]);
    expect((await listContacts(w.owner.id, { q: 'alterno-oculta', ownerScope })).rows.map((r) => r.id)).toEqual([hidden.id]);

    expect((await searchAll(w.owner.id, 'alterno', memberScope)).contacts.map((c) => c.id)).toEqual([mine.id]);
    expect((await searchAssociable(w.owner.id, 'contact', 'alterno', memberScope)).map((h) => h.id)).toEqual([mine.id]);
    // Otro workspace no encuentra nada.
    expect((await searchAll(w.stranger.id, 'alterno')).contacts).toEqual([]);
  });

  it('los correos sincronizados se asocian por cualquier email del contacto (y gana el principal)', async () => {
    const ws = (await makeUser('ae-sync')).id;
    const c = await createContact(ws, { email: 'trabajo@mail.test', additionalEmails: ['personal@mail.test'] });
    const map = await contactsByEmail(ws, ['personal@mail.test', 'trabajo@mail.test', 'nadie@mail.test']);
    expect(map.get('personal@mail.test')).toBe(c.id);
    expect(map.get('trabajo@mail.test')).toBe(c.id);
    expect(map.has('nadie@mail.test')).toBe(false);
  });
});

describe('emails adicionales: fusión, papelera e import', () => {
  it('fusionar: el email del descartado y sus adicionales quedan como adicionales del que queda', async () => {
    const ws = (await makeUser('ae-merge')).id;
    const keep = await createContact(ws, { email: 'queda@merge.test', additionalEmails: ['queda2@merge.test'] });
    const drop = await createContact(ws, { email: 'sale@merge.test', additionalEmails: ['sale2@merge.test'] });
    await mergeContacts(ws, keep.id, drop.id);
    const d = (await getContact(ws, keep.id))!;
    expect(d.contact.email).toBe('queda@merge.test');
    expect(d.additionalEmails.sort()).toEqual(['queda2@merge.test', 'sale2@merge.test', 'sale@merge.test']);
    expect((await findContactByEmail(ws, 'sale@merge.test'))?.id).toBe(keep.id);
  });

  it('fusionar un par con el mismo principal no lo repite como adicional', async () => {
    const ws = (await makeUser('ae-merge2')).id;
    const keep = await createContact(ws, { firstName: 'Queda' });
    await getDb().prepare('UPDATE crm_contacts SET email = ? WHERE id = ?').run('igual@merge.test', keep.id);
    const drop = await createContact(ws, { firstName: 'Sale' });
    await getDb().prepare('UPDATE crm_contacts SET email = ? WHERE id = ?').run('IGUAL@merge.test', drop.id);
    await mergeContacts(ws, keep.id, drop.id);
    expect((await getContact(ws, keep.id))!.additionalEmails).toEqual([]);
  });

  it('papelera: borrar libera los adicionales y restaurar los devuelve; uno tomado mientras tanto no vuelve', async () => {
    const ws = (await makeUser('ae-trash')).id;
    const c = await createContact(ws, { email: 'p@trash.test', additionalEmails: ['vuelve@trash.test', 'tomado@trash.test'] });
    await deleteContact(ws, c.id);
    expect(await findContactByEmail(ws, 'vuelve@trash.test')).toBeNull();
    const other = await createContact(ws, { email: 'tomado@trash.test' });
    const [entry] = await listTrash(ws);
    expect(await restoreTrash(ws, entry.id)).toMatchObject({ ok: true, recordId: c.id });
    expect(await listAdditionalEmails(ws, c.id)).toEqual(['vuelve@trash.test']);
    expect((await findContactByEmail(ws, 'tomado@trash.test'))?.id).toBe(other.id);
  });

  it('import CSV: una fila con un email adicional actualiza ese contacto sin cambiarle el principal', async () => {
    const ws = (await makeUser('ae-csv')).id;
    const c = await createContact(ws, { email: 'principal@csv.test', firstName: 'Ana', additionalEmails: ['otro@csv.test'] });
    expect(await importContacts(ws, [{ email: 'OTRO@csv.test', firstName: 'Pisada' }], 'skip')).toMatchObject({ created: 0, skipped: 1 });
    expect(await importContacts(ws, [{ email: 'otro@csv.test', firstName: 'Ana María' }], 'update')).toMatchObject({ created: 0, updated: 1 });
    const d = (await getContact(ws, c.id))!;
    expect(d.contact).toMatchObject({ email: 'principal@csv.test', first_name: 'Ana María' });
    expect(d.additionalEmails).toEqual(['otro@csv.test']);
  });
});

describe('emails adicionales: rutas', () => {
  it('PATCH de la ficha: guarda la lista, 409 sin nombrar a un contacto que no se ve, y nada para otro workspace', async () => {
    const w = await workspaceWithMember('ae-route');
    await setMemberVisibility(w.owner.id, 'mine');
    const hidden = await createContact(w.owner.id, { email: 'ajena@ruta.test', firstName: 'Ajena', ownerId: w.friend.id, additionalEmails: ['ajena2@ruta.test'] });
    const mine = await createContact(w.owner.id, { email: 'mia@ruta.test', firstName: 'Mia', ownerId: w.member.id });

    session.user = asMember(w.owner, w.member);
    expect((await patch(mine.id, { additionalEmails: ['Extra@ruta.test'] })).status).toBe(200);
    expect(await listAdditionalEmails(w.owner.id, mine.id)).toEqual(['Extra@ruta.test']);
    const res = await patch(mine.id, { additionalEmails: ['Extra@ruta.test', 'AJENA2@ruta.test'] });
    expect(res.status).toBe(409);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: 'contact_email_taken', existing: null });
    expect(text).not.toContain(hidden.id);
    expect((await patch(mine.id, { additionalEmails: ['no-es-email'] })).status).toBe(400);
    // El contacto oculto no se puede tocar.
    expect((await patch(hidden.id, { additionalEmails: [] })).status).toBe(404);
    expect(await listAdditionalEmails(w.owner.id, hidden.id)).toEqual(['ajena2@ruta.test']);

    // La ficha los devuelve.
    const got = await contactRoute.GET(new NextRequest(`http://x/api/crm/contacts/${mine.id}`), ctx(mine.id));
    expect(((await got.json()) as { additionalEmails: string[] }).additionalEmails).toEqual(['Extra@ruta.test']);

    session.user = asOwner(w.stranger);
    expect((await patch(mine.id, { additionalEmails: [] })).status).toBe(404);
    expect(await listAdditionalEmails(w.owner.id, mine.id)).toEqual(['Extra@ruta.test']);
  });

  it('API v1: el GET trae additional_emails y el PATCH los reemplaza', async () => {
    const w = await workspaceWithMember('ae-v1');
    const key = (await createApiKey(w.owner.id, 'owner', w.owner.id)).key;
    const strangerKey = (await createApiKey(w.stranger.id, 'stranger', w.stranger.id)).key;
    const c = await createContact(w.owner.id, { email: 'api@v1.test', additionalEmails: ['api2@v1.test'] });
    const req = (method: string, k: string, body?: unknown) =>
      new NextRequest(`http://x/api/v1/crm/contacts/${c.id}`, {
        method,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${k}` },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    const got = (await (await v1Contact.GET(req('GET', key), ctx(c.id))).json()) as { email: string; additional_emails: string[] };
    expect(got).toMatchObject({ email: 'api@v1.test', additional_emails: ['api2@v1.test'] });
    expect((await v1Contact.PATCH(req('PATCH', key, { additionalEmails: ['api3@v1.test'] }), ctx(c.id))).status).toBe(200);
    expect(await listAdditionalEmails(w.owner.id, c.id)).toEqual(['api3@v1.test']);
    expect((await v1Contact.GET(req('GET', strangerKey), ctx(c.id))).status).toBe(404);
  });
});
