/**
 * "Ordenar por X y después por Y" en las tablas de contactos y empresas (el de
 * deals está en crm-deals-then-by), y en "Exportar la vista" / "todos los que
 * coinciden" de las tres: el mismo orden que la tabla. El score que desempata
 * es el que ve quien pide (sin reglas sobre campos ocultos). Datos inventados.
 */
import { describe, expect, it, vi } from 'vitest';
import { createCompany, createContact, createCustomField, createDeal, createPipeline, createStage, listCompanies, listCompanyIds, listContactIds, listContacts } from '@/lib/crm';
import { MEMBER_SUBJECT, setFieldPermissions } from '@/lib/crm-field-perms';
import { createScoreRule, recalcContactScore } from '@/lib/crm-scoring';
import { orderWithThenBy, thenBySort } from '@/lib/crm-list-sort';
import { resolveMatching } from '@/lib/crm-list-matching';
import { VIEW_STATE_KEYS } from '@/lib/crm-views-shared';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const uid = () => Math.random().toString(36).slice(2, 8);

describe('thenBySort', () => {
  const any = () => true;
  it('lo deja solo si desempata algo', () => {
    expect(thenBySort('name', 'email', any)).toBe('email');
    expect(thenBySort('name', 'name_desc', any)).toBe('');
    expect(thenBySort('newest', 'email', any)).toBe('');
    expect(thenBySort('oldest', 'email', any)).toBe('');
    expect(thenBySort('name', 'oldest', any)).toBe('');
    expect(thenBySort('name', '', any)).toBe('');
    expect(thenBySort('name', undefined, any)).toBe('');
    expect(thenBySort('cf:tier', 'cf:tier:desc', any)).toBe('');
    expect(thenBySort('name', 'cf:nope', (s) => s !== 'cf:nope')).toBe('');
  });

  it('orderWithThenBy usa el de siempre si el primero no existe', () => {
    const orders: Record<string, string> = { newest: 'x.created_at DESC, x.rowid DESC', name: 'x.name ASC, x.id', email: 'x.email ASC, x.id' };
    const of = (s: string) => (Object.hasOwn(orders, s) ? orders[s] : null);
    expect(orderWithThenBy('name', 'email', of, orders.newest)).toBe('x.name ASC, x.email ASC, x.id');
    expect(orderWithThenBy('constructor', 'email', of, orders.newest)).toBe(orders.newest);
    expect(orderWithThenBy('name', 'constructor', of, orders.newest)).toBe(orders.name);
  });

  it('las vistas guardadas de contactos y empresas lo guardan', () => {
    expect(VIEW_STATE_KEYS.contacts).toContain('sort2');
    expect(VIEW_STATE_KEYS.companies).toContain('sort2');
  });
});

describe('contactos con sort2', () => {
  it('desempata el nombre por email, en las dos direcciones, en páginas y en ids', async () => {
    const u = await makeUser('then-by-ct');
    const tag = uid();
    for (const e of ['b', 'c', 'a']) await createContact(u.id, { firstName: 'Same', lastName: tag, email: `${e}-${tag}@client.test` });
    await createContact(u.id, { firstName: 'Zed', lastName: tag, email: `0-${tag}@client.test` });
    const emails = async (sort2: string) =>
      (await listContacts(u.id, { q: tag, sort: 'name', sort2, pageSize: 100 })).rows.map((r) => r.email?.slice(0, 1));
    expect(await emails('email')).toEqual(['a', 'b', 'c', '0']);
    expect(await emails('email_desc')).toEqual(['c', 'b', 'a', '0']);
    const p1 = await listContacts(u.id, { q: tag, sort: 'name', sort2: 'email', page: 1, pageSize: 2 });
    const p2 = await listContacts(u.id, { q: tag, sort: 'name', sort2: 'email', page: 2, pageSize: 2 });
    const all = await listContacts(u.id, { q: tag, sort: 'name', sort2: 'email', pageSize: 100 });
    expect([...p1.rows, ...p2.rows].map((r) => r.id)).toEqual(all.rows.map((r) => r.id));
    expect((await listContactIds(u.id, { q: tag, sort: 'name', sort2: 'email' }, 10)).ids).toEqual(all.rows.map((r) => r.id));
  });

  it('ignora un sort2 de la misma columna, de fecha de creación o inventado', async () => {
    const u = await makeUser('then-by-ct2');
    const tag = uid();
    for (const e of ['b', 'c', 'a']) await createContact(u.id, { firstName: 'Same', lastName: tag, email: `${e}-${tag}@client.test` });
    const base = (await listContacts(u.id, { q: tag, sort: 'name', pageSize: 100 })).rows.map((r) => r.id);
    for (const sort2 of ['name_desc', 'newest', 'oldest', 'constructor', 'cf:nope', 'email; DROP TABLE crm_contacts']) {
      expect((await listContacts(u.id, { q: tag, sort: 'name', sort2, pageSize: 100 })).rows.map((r) => r.id)).toEqual(base);
    }
  });

  it('el score que desempata es el que ve quien pide; otro workspace no ve nada', async () => {
    const w = await workspaceWithMember('then-by-score');
    const ws = w.owner.id;
    const f = await createCustomField(ws, { entity: 'contacts', name: 'secret', label: 'Secret', type: 'text' });
    await setFieldPermissions(ws, f.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
    await createScoreRule(ws, { kind: 'property', name: 'Hidden flag', config: { field: 'custom.secret', op: 'is_set', value: '' }, points: 50 });
    await createScoreRule(ws, { kind: 'property', name: 'Title', config: { field: 'jobTitle', op: 'equals', value: 'CEO' }, points: 10 });
    const tag = uid();
    // Mismo nombre: hot tiene 50 guardados (0 para el miembro), warm 10.
    const hot = await createContact(ws, { firstName: 'Same', lastName: tag, custom: { secret: 'x' } });
    const warm = await createContact(ws, { firstName: 'Same', lastName: tag, jobTitle: 'CEO' });
    await recalcContactScore(ws, hot.id);
    await recalcContactScore(ws, warm.id);
    const query = `q=${tag}&sort=name&sort2=score`;

    const owner = await resolveMatching(asOwner(w.owner), 'contacts', query, 100);
    expect('ids' in owner && owner.ids).toEqual([hot.id, warm.id]);
    // El miembro: si desempatara por el guardado, hot primero diría que cumple la regla oculta.
    const member = await resolveMatching(asMember(w.owner, w.member), 'contacts', query, 100);
    expect('ids' in member && member.ids).toEqual([warm.id, hot.id]);
    const stranger = await resolveMatching(asOwner(w.stranger), 'contacts', query, 100);
    expect('ids' in stranger && stranger.ids).toEqual([]);
  });
});

describe('empresas con sort2', () => {
  it('desempata un custom field por nombre, también en los ids', async () => {
    const u = await makeUser('then-by-co');
    await createCustomField(u.id, { entity: 'companies', name: 'tier', label: 'Tier', type: 'text' });
    const customTypes = { tier: 'text' as const };
    const tag = uid();
    for (const [n, tier] of [['b', 'gold'], ['a', 'gold'], ['c', 'gold'], ['d', 'basic']]) {
      await createCompany(u.id, { name: `${n} ${tag}`, custom: { tier } });
    }
    const names = async (sort2?: string) =>
      (await listCompanies(u.id, { q: tag, sort: 'cf:tier', sort2, customTypes, pageSize: 100 })).rows.map((r) => r.name.slice(0, 1));
    expect(await names('name')).toEqual(['d', 'a', 'b', 'c']);
    expect(await names('name_desc')).toEqual(['d', 'c', 'b', 'a']);
    const all = await listCompanies(u.id, { q: tag, sort: 'cf:tier', sort2: 'name_desc', customTypes, pageSize: 100 });
    expect((await listCompanyIds(u.id, { q: tag, sort: 'cf:tier', sort2: 'name_desc', customTypes }, 10)).ids).toEqual(all.rows.map((r) => r.id));
    // Inventado o de la misma columna: el orden de siempre.
    const base = await names();
    expect(await names('cf:tier:desc')).toEqual(base);
    expect(await names('constructor')).toEqual(base);
  });

  it('exportar la vista sale en el mismo orden que la tabla', async () => {
    const w = await workspaceWithMember('then-by-co-x');
    const ws = w.owner.id;
    await createCustomField(ws, { entity: 'companies', name: 'tier', label: 'Tier', type: 'text' });
    const tag = uid();
    const ids: Record<string, string> = {};
    for (const n of ['b', 'a', 'c']) ids[n] = (await createCompany(ws, { name: `${n} ${tag}`, custom: { tier: 'gold' } })).id;
    const res = await resolveMatching(asOwner(w.owner), 'companies', `q=${tag}&sort=cf:tier&sort2=name_desc`, 100);
    expect('ids' in res && res.ids).toEqual([ids.c, ids.b, ids.a]);
    const stranger = await resolveMatching(asOwner(w.stranger), 'companies', `q=${tag}&sort=cf:tier&sort2=name_desc`, 100);
    expect('ids' in stranger && stranger.ids).toEqual([]);
  });
});

describe('deals: exportar la vista respeta sort2', () => {
  it('los ids salen desempatados como en la tabla', async () => {
    const w = await workspaceWithMember('then-by-dx');
    const ws = w.owner.id;
    const p = await createPipeline(ws, 'Sales');
    const s = (await createStage(ws, p.id, { name: 'Open' })) as { id: string };
    const tag = uid();
    const ids: Record<string, string> = {};
    for (const [n, closeDate] of [['b', '2027-03-01'], ['c', '2027-01-15'], ['d', '2027-02-10']]) {
      const r = await createDeal(ws, { name: `${n} ${tag}`, amount: 500, closeDate, pipelineId: p.id, stageId: s.id });
      if (!r.ok) throw new Error(r.reason);
      ids[n] = r.deal.id;
    }
    const res = await resolveMatching(asOwner(w.owner), 'deals', `pipeline=${p.id}&q=${tag}&sort=amount&sort2=close_date`, 100);
    expect('ids' in res && res.ids).toEqual([ids.c, ids.d, ids.b]);
    const desc = await resolveMatching(asOwner(w.owner), 'deals', `pipeline=${p.id}&q=${tag}&sort=amount&sort2=close_date_desc`, 100);
    expect('ids' in desc && desc.ids).toEqual([ids.b, ids.d, ids.c]);
    const stranger = await resolveMatching(asOwner(w.stranger), 'deals', `pipeline=${p.id}&q=${tag}&sort=amount&sort2=close_date`, 100);
    expect('ids' in stranger && stranger.ids).toEqual([]);
  });
});
