/**
 * CRM C9: las propiedades de fábrica de contacto de C8 (celular, dirección,
 * provincia, código postal, zona horaria, LinkedIn) como columnas de la tabla
 * de contactos: ocultas por defecto, con el nombre (propio si lo tienen) de la
 * ficha, ordenables (los vacíos al final en los dos sentidos) y filtrables desde
 * el encabezado. Alcance: el orden solo trae lo que la persona ve. Datos
 * inventados.
 */
import { describe, expect, it } from 'vitest';
import en from '@/messages/en/crm.json';
import es from '@/messages/es/crm.json';
import pt from '@/messages/pt/crm.json';
import { createContact, listContacts } from '@/lib/crm';
import { CONTACT_PROP_SORTS } from '@/lib/crm-contact-props';
import { CONTACT_COLUMNS, columnFilterKey } from '@/components/crm/tableColumns';
import { LABEL_PROPERTIES } from '@/lib/crm-property-labels-shared';
import { ownerScopeFor, setMemberVisibility } from '@/lib/crm-visibility';
import { workspaceWithMember } from './access-helpers';

const IDS = ['mobilePhone', 'streetAddress', 'state', 'postalCode', 'timeZone', 'linkedinUrl'] as const;
const get = (o: unknown, key: string) => key.split('.').reduce<unknown>((n, p) => (n && typeof n === 'object' ? (n as Record<string, unknown>)[p] : undefined), o);

describe('columnas de contactos: registro', () => {
  it('cada propiedad es una columna oculta por defecto, con el nombre de la ficha y su filtro', () => {
    for (const id of IDS) {
      const col = CONTACT_COLUMNS.find((c) => c.id === id);
      expect(col, id).toMatchObject({ defaultVisible: false, labelKey: `contacts.form.${id}` });
      // El nombre propio de la propiedad cambia también el de la columna.
      expect(LABEL_PROPERTIES.contacts[id]).toContain(col!.labelKey);
      for (const m of [en, es, pt]) expect(typeof get(m, col!.labelKey), `${id}`).toBe('string');
      expect(columnFilterKey('contacts', id)).toBe(id);
      expect(CONTACT_PROP_SORTS).toEqual(expect.arrayContaining([id, `${id}_desc`]));
    }
  });
});

describe('columnas de contactos: orden', () => {
  it('ordena por provincia en los dos sentidos, con los vacíos al final; un member con "solo los suyos" no ve los de otros', async () => {
    const w = await workspaceWithMember('c9-cols-sort');
    const ws = w.owner.id;
    const tag = Math.random().toString(36).slice(2, 8);
    await createContact(ws, { firstName: `B-${tag}`, state: 'buenos Aires', ownerId: w.member.id });
    await createContact(ws, { firstName: `C-${tag}`, state: 'Córdoba', ownerId: w.friend.id });
    await createContact(ws, { firstName: `E-${tag}` });
    await createContact(ws, { firstName: `A-${tag}`, state: 'Antioquia', ownerId: w.member.id });
    const names = async (sort: string, scope?: Awaited<ReturnType<typeof ownerScopeFor>>) =>
      (await listContacts(ws, { q: tag, sort: sort as never, pageSize: 20, ownerScope: scope })).rows.map((r) => r.first_name.split('-')[0]);
    expect(await names('state')).toEqual(['A', 'B', 'C', 'E']);
    expect(await names('state_desc')).toEqual(['C', 'B', 'A', 'E']);
    await setMemberVisibility(ws, 'mine');
    const memberScope = await ownerScopeFor({ workspaceId: ws, personId: w.member.id, role: 'member' });
    expect(await names('state', memberScope)).toEqual(['A', 'B']);
  });
});
