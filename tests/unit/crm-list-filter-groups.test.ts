/**
 * CRM: grupos de filtros anidados en las listas dinámicas (como los grupos de
 * los segmentos de HubSpot): reglas sueltas y grupos unidos con Y u O, y cada
 * grupo con su propio Y u O ("A y (B o C)"). Contactos, empresas y deals; los
 * grupos pasan por la validación, el parseo, los campos ocultos y la API.
 * Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { createCompany, createContact, createList, getList, listFilterRules, listLists, parseListFilter, updateList } from '@/lib/crm';
import { filterUsesHiddenField, withoutHiddenRules } from '@/lib/crm-list-access';
import { listCreateSchema } from '@/lib/crm-schema';
import { makeUser } from './helpers';

describe('grupos anidados: validación y parseo', () => {
  it('el esquema acepta grupos con reglas y Y/O, y rechaza grupos vacíos o de más', () => {
    const group = { filters: [{ f: 'city', o: 'equals', v: 'Rosario' }], match: 'any' };
    expect(listCreateSchema.safeParse({ name: 'L', kind: 'dynamic', filter: { groups: [group] } }).success).toBe(true);
    expect(listCreateSchema.safeParse({ name: 'L', kind: 'dynamic', filter: { groups: [{ filters: [] }] } }).success).toBe(false);
    expect(listCreateSchema.safeParse({ name: 'L', kind: 'dynamic', filter: { groups: Array.from({ length: 11 }, () => group) } }).success).toBe(false);
  });

  it('parseListFilter descarta grupos sin reglas válidas y deja Y por defecto', () => {
    const parsed = parseListFilter(
      JSON.stringify({
        filters: [{ f: 'city', o: 'equals', v: 'A' }],
        match: 'any',
        groups: [{ filters: [{ f: 'country', o: 'equals', v: 'B' }], match: 'any' }, { filters: [] }, 'x', { filters: [{ f: 'jobTitle', o: 'contains', v: 'c' }], match: 'raro' }],
      }),
    );
    expect(parsed.groups).toEqual([
      { filters: [{ f: 'country', o: 'equals', v: 'B' }], match: 'any' },
      { filters: [{ f: 'jobTitle', o: 'contains', v: 'c' }] },
    ]);
    expect(listFilterRules(parsed).map((r) => r.f)).toEqual(['city', 'country', 'jobTitle']);
  });

  it('un campo oculto dentro de un grupo restringe la lista; al guardar se saca y el grupo vacío se va', () => {
    const hidden = new Set(['salary']);
    const filter = {
      filters: [{ f: 'city', o: 'equals', v: 'A' }],
      groups: [{ filters: [{ f: 'custom:salary', o: 'gt', v: '1' }] }, { filters: [{ f: 'custom:salary', o: 'gt', v: '1' }, { f: 'country', o: 'equals', v: 'B' }] }],
    };
    expect(filterUsesHiddenField(filter, hidden)).toBe(true);
    expect(filterUsesHiddenField(filter, new Set())).toBe(false);
    expect(withoutHiddenRules(filter, hidden)).toEqual({ filters: [{ f: 'city', o: 'equals', v: 'A' }], groups: [{ filters: [{ f: 'country', o: 'equals', v: 'B' }] }] });
  });
});

describe('grupos anidados: miembros', () => {
  it('contactos: ciudad Y (cargo O país), y con O arriba suma los del grupo', async () => {
    const u = await makeUser('lg-contacts');
    await createContact(u.id, { email: 'a@lg.test', city: 'Rosario', jobTitle: 'CEO', country: 'Perú' });
    await createContact(u.id, { email: 'b@lg.test', city: 'Rosario', jobTitle: 'Dev', country: 'Chile' });
    await createContact(u.id, { email: 'c@lg.test', city: 'Rosario', jobTitle: 'Dev', country: 'Perú' });
    await createContact(u.id, { email: 'd@lg.test', city: 'Lima', jobTitle: 'CEO', country: 'Chile' });
    const filter = {
      filters: [{ f: 'city', o: 'equals', v: 'Rosario' }],
      groups: [
        {
          filters: [
            { f: 'jobTitle', o: 'contains', v: 'CEO' },
            { f: 'country', o: 'equals', v: 'Chile' },
          ],
          match: 'any' as const,
        },
      ],
    };
    const list = await createList(u.id, { name: 'Rosario y (CEO o Chile)', kind: 'dynamic', filter });
    const emails = async (id: string) => (await getList(u.id, id))!.members.map((m) => m.email).sort();
    expect(await emails(list.id)).toEqual(['a@lg.test', 'b@lg.test']);
    expect((await listLists(u.id)).find((l) => l.id === list.id)?.memberCount).toBe(2);

    // Rosario O (CEO Y Chile).
    await updateList(u.id, list.id, { filter: { ...filter, match: 'any', groups: [{ ...filter.groups[0], match: 'all' }] } });
    expect(await emails(list.id)).toEqual(['a@lg.test', 'b@lg.test', 'c@lg.test', 'd@lg.test']);
    await updateList(u.id, list.id, { filter: { filters: [{ f: 'city', o: 'equals', v: 'Lima' }], match: 'any', groups: [{ filters: filter.groups[0].filters }] } });
    expect(await emails(list.id)).toEqual(['d@lg.test']);
  });

  it('empresas: solo grupos (dos grupos unidos con O)', async () => {
    const u = await makeUser('lg-companies');
    await createCompany(u.id, { name: 'Grande Chile', employees: 500, country: 'Chile' });
    await createCompany(u.id, { name: 'Chica Chile', employees: 5, country: 'Chile' });
    await createCompany(u.id, { name: 'Grande Perú', employees: 800, country: 'Perú' });
    const list = await createList(u.id, {
      name: 'G',
      entity: 'companies',
      kind: 'dynamic',
      filter: {
        match: 'any',
        groups: [
          { filters: [{ f: 'employees', o: 'gt', v: '100' }, { f: 'country', o: 'equals', v: 'Perú' }] },
          { filters: [{ f: 'employees', o: 'lt', v: '10' }] },
        ],
      },
    });
    expect((await getList(u.id, list.id))!.companies.map((c) => c.name).sort()).toEqual(['Chica Chile', 'Grande Perú']);
  });
});
