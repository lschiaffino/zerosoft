/**
 * Equipos anidados del CRM (como HubSpot): quien está en un equipo ve lo de
 * sus subequipos, nunca lo del padre ni lo de equipos hermanos. Cada regla se
 * prueba del lado de lo que NO se tiene que ver: listas, búsqueda, export,
 * reportes, timeline, rutas de sesión (las mismas que usa el MCP), API v1,
 * permisos por campo y dashboards.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb, type UserRow } from '@/lib/db';
import {
  createActivity,
  createCompany,
  createContact,
  createCustomField,
  createDeal,
  createPipeline,
  createStage,
  exportRows,
  getCrmReports,
  listContacts,
  listDeals,
  listTimeline,
  searchAll,
} from '@/lib/crm';
import { addMember, createTeam, type TeamRole } from '@/lib/teams';
import {
  createSalesTeam,
  deleteSalesTeam,
  listSalesTeams,
  ownerScopeFor,
  SalesTeamError,
  setMemberVisibility,
  updateSalesTeam,
  visibleIds,
} from '@/lib/crm-visibility';
import { depthOf, treeOrder, withAncestors, withDescendants, wouldCycle } from '@/lib/crm-team-tree-shared';
import { governingSalesTeamIds, visibleSalesTeamIds } from '@/lib/crm-team-tree';
import { createGroup, deleteGroup, getGroup, MAX_DEPTH, updateGroup, WorkspaceGroupError } from '@/lib/workspace-groups';
import { fieldAccessFor, setFieldPermissions } from '@/lib/crm-field-perms';
import { reportKpis, reportRange } from '@/lib/crm-reports';
import { createApiKey } from '@/lib/api-auth';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role: string }) => u.role === 'owner' || u.role === 'admin',
}));

const contactsRoute = await import('@/app/api/crm/contacts/route');
const contactRoute = await import('@/lib/routes/crm/contacts/[id]/route');
const searchRoute = await import('@/app/api/search/route');
const salesTeamsRoute = await import('@/app/api/crm/sales-teams/route');
const salesTeamRoute = await import('@/lib/routes/crm/sales-teams/[id]/route');
const v1Contacts = await import('@/app/api/v1/crm/contacts/route');
const v1Contact = await import('@/lib/routes/v1/crm/contacts/[id]/route');
const v1Deals = await import('@/app/api/v1/crm/deals/route');

beforeEach(() => {
  session.user = null;
});

function actAs(owner: UserRow, person: UserRow, role: TeamRole) {
  session.user = person.id === owner.id ? { ...owner, role: 'owner', team: null } : { ...owner, actingUser: person, role, team: null };
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const get = (url: string, key?: string) => new Request(url, { headers: key ? { authorization: `Bearer ${key}` } : {} }) as never;
const nextReq = (url: string, key?: string) => new NextRequest(url, { headers: key ? { authorization: `Bearer ${key}` } : {} }) as never;
const send = (url: string, method: string, body: unknown) =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never;
const sorted = (xs: string[]) => [...xs].sort();

/**
 * Ventas (boss) › Norte (north) › Norte Pymes (smb); Ventas › Sur (south).
 * loner no está en ningún equipo. Cada uno es owner de un contacto, una
 * empresa y un deal.
 */
async function org() {
  const owner = await makeUser('own');
  const people = {
    boss: await makeUser('boss'),
    north: await makeUser('north'),
    smb: await makeUser('smb'),
    south: await makeUser('south'),
    loner: await makeUser('loner'),
  };
  const team = await createTeam(owner.id, 'Acme');
  for (const p of Object.values(people)) await addMember(team.id, p.id, 'member');
  const sales = await createSalesTeam(owner.id, { name: 'Ventas', members: [people.boss.id] });
  const north = await createSalesTeam(owner.id, { name: 'Norte', members: [people.north.id], parentId: sales.id });
  const smb = await createSalesTeam(owner.id, { name: 'Norte Pymes', members: [people.smb.id], parentId: north.id });
  const south = await createSalesTeam(owner.id, { name: 'Sur', members: [people.south.id], parentId: sales.id });
  const pipeline = await createPipeline(owner.id, 'Sales');
  const stage = (await createStage(owner.id, pipeline.id, { name: 'New' }))!;
  const rec: Record<string, { contact: string; company: string; deal: string }> = {};
  for (const [k, p] of Object.entries(people)) {
    const c = await createContact(owner.id, { firstName: `Hier ${k}`, email: `${k}@hier.io`, ownerId: p.id, lifecycleStage: 'lead' });
    const co = await createCompany(owner.id, { name: `Hier ${k} Co`, ownerId: p.id });
    const d = await createDeal(owner.id, { name: `Hier deal ${k}`, pipelineId: pipeline.id, stageId: stage.id, ownerId: p.id, amount: 10 });
    if (!d.ok) throw new Error('deal');
    await createActivity(owner.id, { type: 'note', subject: `hier note ${k}`, contactId: c.id });
    rec[k] = { contact: c.id, company: co.id, deal: d.deal.id };
  }
  await setMemberVisibility(owner.id, 'team');
  return { owner, people, teams: { sales, north, smb, south }, pipeline, stage, rec };
}

type Org = Awaited<ReturnType<typeof org>>;
type Who = keyof Org['people'];
const scopeOf = (o: Org, who: Who) => ownerScopeFor({ workspaceId: o.owner.id, personId: o.people[who].id, role: 'member' });
const ids = (o: Org, who: Who[]) => sorted(who.map((w) => o.people[w].id));
const contactsOf = (o: Org, who: Who[]) => sorted(who.map((w) => o.rec[w].contact));
const dealsOf = (o: Org, who: Who[]) => sorted(who.map((w) => o.rec[w].deal));

describe('árbol de equipos (funciones puras)', () => {
  const parents = new Map<string, string | null>([
    ['a', null],
    ['b', 'a'],
    ['c', 'b'],
    ['d', 'a'],
    ['x', null],
  ]);

  it('descendientes y ancestros, sin cruzar a hermanos ni subir', () => {
    expect(sorted([...withDescendants(['a'], parents)])).toEqual(['a', 'b', 'c', 'd']);
    expect(sorted([...withDescendants(['b'], parents)])).toEqual(['b', 'c']);
    expect([...withDescendants(['c'], parents)]).toEqual(['c']);
    expect(sorted([...withAncestors(['c'], parents)])).toEqual(['a', 'b', 'c']);
    expect([...withAncestors(['x'], parents)]).toEqual(['x']);
    expect([...withDescendants(['nope'], parents)]).toEqual([]);
    expect(depthOf('c', parents)).toBe(3);
  });

  it('tolera ciclos y padres que no existen', () => {
    const loop = new Map<string, string | null>([
      ['a', 'b'],
      ['b', 'a'],
      ['c', 'ghost'],
    ]);
    expect(sorted([...withDescendants(['a'], loop)])).toEqual(['a', 'b']);
    expect(sorted([...withAncestors(['a'], loop)])).toEqual(['a', 'b']);
    expect([...withDescendants(['c'], loop)]).toEqual(['c']);
    expect(treeOrder([...loop].map(([id, parentId]) => ({ id, name: id, parentId }))).map((t) => t.id).sort()).toEqual(['a', 'b', 'c']);
  });

  it('wouldCycle: un equipo no va dentro de sí mismo ni de un descendiente', () => {
    expect(wouldCycle('a', 'a', parents)).toBe(true);
    expect(wouldCycle('a', 'c', parents)).toBe(true);
    expect(wouldCycle('b', 'd', parents)).toBe(false);
    expect(wouldCycle('c', 'a', parents)).toBe(false);
  });

  it('treeOrder: cada padre seguido de sus hijos, con profundidad', () => {
    const list = [...parents].map(([id, parentId]) => ({ id, name: id.toUpperCase(), parentId }));
    expect(treeOrder(list).map((t) => `${t.depth}:${t.id}`)).toEqual(['0:a', '1:b', '2:c', '1:d', '0:x']);
  });
});

describe('visibilidad "del equipo" con equipos anidados', () => {
  it('el equipo padre ve a sus subequipos (a cualquier profundidad); los de abajo no ven al padre ni a los hermanos', async () => {
    const o = await org();
    expect(sorted((await scopeOf(o, 'boss'))!)).toEqual(ids(o, ['boss', 'north', 'smb', 'south']));
    expect(sorted((await scopeOf(o, 'north'))!)).toEqual(ids(o, ['north', 'smb']));
    expect(sorted((await scopeOf(o, 'smb'))!)).toEqual(ids(o, ['smb']));
    expect(sorted((await scopeOf(o, 'south'))!)).toEqual(ids(o, ['south']));
    expect(await scopeOf(o, 'loner')).toEqual([o.people.loner.id]);
    // Los registros sin owner son del dueño del workspace: ningún member los ve por jerarquía.
    expect((await scopeOf(o, 'boss'))!).not.toContain(o.owner.id);
    // Owner y admins siguen viendo todo.
    expect(await ownerScopeFor({ workspaceId: o.owner.id, personId: o.owner.id, role: 'owner' })).toBeNull();
    expect(sorted(await visibleSalesTeamIds(o.owner.id, o.people.north.id))).toEqual(sorted([o.teams.north.id, o.teams.smb.id]));
  });

  it('listas, búsqueda, export, reportes, timeline y lotes: nada de arriba ni de al lado se filtra', async () => {
    const o = await org();
    const north = await scopeOf(o, 'north');
    const notVisible = [o.rec.boss, o.rec.south, o.rec.loner];

    expect(sorted((await listContacts(o.owner.id, { ownerScope: north })).rows.map((r) => r.id))).toEqual(contactsOf(o, ['north', 'smb']));
    expect(sorted((await listDeals(o.owner.id, { pipelineId: o.pipeline.id, ownerScope: north })).rows.map((r) => r.id))).toEqual(
      dealsOf(o, ['north', 'smb']),
    );
    const found = await searchAll(o.owner.id, 'hier', north);
    const foundIds = [...found.contacts, ...found.companies, ...found.deals].map((r) => r.id);
    for (const r of notVisible) for (const id of Object.values(r)) expect(foundIds).not.toContain(id);
    expect(sorted(found.contacts.map((c) => c.id))).toEqual(contactsOf(o, ['north', 'smb']));

    for (const entity of ['contacts', 'companies', 'deals'] as const) {
      const exported = (await exportRows(o.owner.id, entity, north)).map((r) => r.id);
      for (const r of notVisible) expect(exported).not.toContain(r[entity === 'contacts' ? 'contact' : entity === 'companies' ? 'company' : 'deal']);
      expect(exported).toHaveLength(2);
    }
    const acts = JSON.stringify(await exportRows(o.owner.id, 'activities', north));
    for (const r of notVisible) expect(acts).not.toContain(r.contact);

    const timeline = (await listTimeline(o.owner.id, { ownerScope: north })).map((a) => a.subject);
    expect(sorted(timeline)).toEqual(['hier note north', 'hier note smb']);

    const reports = await getCrmReports(o.owner.id, north);
    expect(reports.contactsByLifecycle).toEqual([{ lifecycle: 'lead', count: 2 }]);
    expect(reports.dealsBySource.reduce((s, r) => s + r.amount, 0)).toBe(20);
    expect((await reportKpis(o.owner.id, reportRange('30d'), { ownerIds: north! })).newContacts).toBe(2);

    const all = Object.values(o.rec).map((r) => r.contact);
    expect(sorted(await visibleIds(o.owner.id, 'crm_contacts', all, north))).toEqual(contactsOf(o, ['north', 'smb']));

    // El de arriba de todo ve a todos sus subequipos, pero no al que no está en ninguno.
    const boss = await scopeOf(o, 'boss');
    expect(sorted((await listContacts(o.owner.id, { ownerScope: boss })).rows.map((r) => r.id))).toEqual(
      contactsOf(o, ['boss', 'north', 'smb', 'south']),
    );
  });

  it('rutas de sesión (las que usa el MCP) y API v1: 404 para lo de arriba y lo de al lado', async () => {
    const o = await org();
    actAs(o.owner, o.people.north, 'member');
    const list = (await (await contactsRoute.GET(nextReq('http://x/api/crm/contacts'))).json()) as { rows: Array<{ id: string }> };
    expect(sorted(list.rows.map((r) => r.id))).toEqual(contactsOf(o, ['north', 'smb']));
    expect((await contactRoute.GET(get('http://x'), ctx(o.rec.smb.contact))).status).toBe(200);
    expect((await contactRoute.GET(get('http://x'), ctx(o.rec.boss.contact))).status).toBe(404);
    expect((await contactRoute.GET(get('http://x'), ctx(o.rec.south.contact))).status).toBe(404);
    expect((await contactRoute.PATCH(send('http://x', 'PATCH', { firstName: 'Changed' }), ctx(o.rec.boss.contact))).status).toBe(404);
    const k = (await (await searchRoute.GET(nextReq('http://x/api/search?q=hier'))).json()) as { items: Array<{ id: string }> };
    const kIds = k.items.map((i) => i.id);
    for (const w of ['boss', 'south', 'loner'] as const) for (const id of Object.values(o.rec[w])) expect(kIds).not.toContain(id);

    // El gerente del equipo padre abre la ficha de alguien de un sub-subequipo.
    actAs(o.owner, o.people.boss, 'member');
    expect((await contactRoute.GET(get('http://x'), ctx(o.rec.smb.contact))).status).toBe(200);
    expect((await contactRoute.GET(get('http://x'), ctx(o.rec.loner.contact))).status).toBe(404);

    const key = (await createApiKey(o.owner.id, 'south', o.people.south.id)).key;
    const v1 = (await (await v1Contacts.GET(nextReq('http://x/api/v1/crm/contacts', key))).json()) as { contacts: Array<{ id: string }> };
    expect(v1.contacts.map((c) => c.id)).toEqual([o.rec.south.contact]);
    expect((await v1Contact.GET(get('http://x', key), ctx(o.rec.boss.contact))).status).toBe(404);
    expect((await v1Contact.GET(get('http://x', key), ctx(o.rec.north.contact))).status).toBe(404);
    const deals = (await (await v1Deals.GET(nextReq(`http://x/api/v1/crm/deals?pipelineId=${o.pipeline.id}`, key))).json()) as {
      deals: Array<{ id: string }>;
    };
    expect(deals.deals.map((d) => d.id)).toEqual([o.rec.south.deal]);
  });

  it('sacar un subequipo de debajo o borrar el padre corta la visibilidad al instante', async () => {
    const o = await org();
    await updateSalesTeam(o.owner.id, o.teams.north.id, { parentId: null });
    expect(sorted((await scopeOf(o, 'boss'))!)).toEqual(ids(o, ['boss', 'south']));
    // Norte sigue viendo a Norte Pymes (su propio subequipo).
    expect(sorted((await scopeOf(o, 'north'))!)).toEqual(ids(o, ['north', 'smb']));
    // Borrar Norte: Norte Pymes queda de primer nivel, nadie gana nada.
    expect(await deleteSalesTeam(o.owner.id, o.teams.north.id)).toBe(true);
    const teams = await listSalesTeams(o.owner.id);
    expect(teams.find((t) => t.id === o.teams.smb.id)?.parentId).toBeNull();
    expect(sorted((await scopeOf(o, 'boss'))!)).toEqual(ids(o, ['boss', 'south']));
    expect(await scopeOf(o, 'north')).toEqual([o.people.north.id]);
  });

  it('un equipo del directorio que no se usa en el CRM corta la cadena', async () => {
    const o = await org();
    // Norte deja de usarse en el CRM: Ventas ya no llega a Norte Pymes a través de él.
    await updateGroup(o.owner.id, o.teams.north.id, { apps: [] });
    expect(sorted((await scopeOf(o, 'boss'))!)).toEqual(ids(o, ['boss', 'south']));
    expect(await scopeOf(o, 'smb')).toEqual([o.people.smb.id]);
    // Un equipo creado en Ajustes sin el CRM, como padre, tampoco abre nada.
    const outside = await createGroup(o.owner.id, { name: 'Dirección', memberIds: [o.people.loner.id] });
    await updateGroup(o.owner.id, o.teams.sales.id, { parentId: outside.id });
    expect(await scopeOf(o, 'loner')).toEqual([o.people.loner.id]);
  });

  it("'mine' y 'all' no cambian con la jerarquía", async () => {
    const o = await org();
    await setMemberVisibility(o.owner.id, 'mine');
    expect(await scopeOf(o, 'boss')).toEqual([o.people.boss.id]);
    await setMemberVisibility(o.owner.id, 'all');
    expect(await scopeOf(o, 'boss')).toBeNull();
  });

  it('un pipeline limitado a un subequipo lo ven sus equipos padre; nunca baja ni cruza a hermanos', async () => {
    const o = await org();
    const limited = await createPipeline(o.owner.id, 'Norte only');
    await getDb()
      .prepare('UPDATE crm_pipelines SET access_rule = ? WHERE id = ?')
      .run(JSON.stringify({ people: [], teams: [o.teams.north.id] }), limited.id);
    const hidden = async (who: Who) => ((await scopeOf(o, who)) as { hiddenPipelines?: readonly string[] } | null)?.hiddenPipelines ?? [];
    // Ventas (padre de Norte) y Norte lo ven, como en HubSpot.
    expect(await hidden('boss')).not.toContain(limited.id);
    expect(await hidden('north')).not.toContain(limited.id);
    // Norte Pymes (debajo de Norte), Sur (hermano) y quien no tiene equipo, no.
    expect(await hidden('smb')).toContain(limited.id);
    expect(await hidden('south')).toContain(limited.id);
    expect(await hidden('loner')).toContain(limited.id);
    // Sus deals siguen el mismo camino: el padre los ve en el listado.
    const deal = await createDeal(o.owner.id, { name: 'Norte only deal', pipelineId: limited.id, stageId: (await createStage(o.owner.id, limited.id, { name: 'A' }))!.id, ownerId: o.people.north.id });
    if (!deal.ok) throw new Error('deal');
    const seen = async (who: Who) =>
      (await listDeals(o.owner.id, { pipelineId: limited.id, ownerScope: (await scopeOf(o, who)) ?? undefined })).rows.map((r) => r.id);
    expect(await seen('boss')).toEqual([deal.deal.id]);
    expect(await seen('south')).toEqual([]);
  });
});

describe('permisos por campo con equipos anidados', () => {
  it('una restricción para el equipo padre alcanza a los subequipos; la de un subequipo no sube ni cruza', async () => {
    const o = await org();
    const parentHidden = await createCustomField(o.owner.id, { entity: 'contacts', name: 'margin', label: 'Margin', type: 'number' });
    const childHidden = await createCustomField(o.owner.id, { entity: 'contacts', name: 'quota_note', label: 'Quota note', type: 'text' });
    expect(await setFieldPermissions(o.owner.id, parentHidden.id, [{ subject: `team:${o.teams.sales.id}`, access: 'hidden' }])).toBe(true);
    expect(await setFieldPermissions(o.owner.id, childHidden.id, [{ subject: `team:${o.teams.north.id}`, access: 'read' }])).toBe(true);
    const access = async (who: Who) => {
      const res = await fieldAccessFor({ workspaceId: o.owner.id, personId: o.people[who].id, role: 'member' }, 'contacts');
      return Object.fromEntries(res.all.map((f) => [f.name, f.access]));
    };
    expect(await access('boss')).toEqual({ margin: 'hidden', quota_note: 'edit' });
    expect(await access('north')).toEqual({ margin: 'hidden', quota_note: 'read' });
    expect(await access('smb')).toEqual({ margin: 'hidden', quota_note: 'read' });
    expect(await access('south')).toEqual({ margin: 'hidden', quota_note: 'edit' });
    expect(await access('loner')).toEqual({ margin: 'edit', quota_note: 'edit' });
    expect(sorted(await governingSalesTeamIds(o.owner.id, o.people.smb.id))).toEqual(
      sorted([o.teams.smb.id, o.teams.north.id, o.teams.sales.id]),
    );
    // Valores ocultos fuera del JSON que lee un subequipo.
    await getDb().prepare("UPDATE crm_contacts SET custom = json_set(custom, '$.margin', 40) WHERE id = ?").run(o.rec.smb.contact);
    actAs(o.owner, o.people.smb, 'member');
    const detail = await (await contactRoute.GET(get('http://x'), ctx(o.rec.smb.contact))).text();
    expect(detail).not.toContain('"margin"');
  });
});

describe('escrituras de la jerarquía', () => {
  it('rechaza ciclos, padres de otro workspace y más niveles que el tope', async () => {
    const o = await org();
    await expect(updateSalesTeam(o.owner.id, o.teams.sales.id, { parentId: o.teams.smb.id })).rejects.toBeInstanceOf(SalesTeamError);
    await expect(updateSalesTeam(o.owner.id, o.teams.north.id, { parentId: o.teams.north.id })).rejects.toBeInstanceOf(SalesTeamError);
    // Nada cambió.
    expect((await listSalesTeams(o.owner.id)).find((t) => t.id === o.teams.sales.id)?.parentId).toBeNull();

    const other = await makeUser('oth');
    const foreign = await createSalesTeam(other.id, { name: 'Foreign' });
    await expect(updateSalesTeam(o.owner.id, o.teams.north.id, { parentId: foreign.id })).rejects.toBeInstanceOf(SalesTeamError);
    await expect(createSalesTeam(o.owner.id, { name: 'Bad', parentId: foreign.id })).rejects.toBeInstanceOf(SalesTeamError);
    expect((await listSalesTeams(o.owner.id)).some((t) => t.name === 'Bad')).toBe(false);
    await expect(updateGroup(o.owner.id, o.teams.north.id, { parentId: foreign.id })).rejects.toBeInstanceOf(WorkspaceGroupError);
    // Y un equipo ajeno no puede colgarse de uno nuestro para ver nada.
    await expect(updateGroup(other.id, foreign.id, { parentId: o.teams.sales.id })).rejects.toBeInstanceOf(WorkspaceGroupError);

    // Tope de niveles: Ventas › Norte › Norte Pymes ya son 3.
    let parent = o.teams.smb.id;
    const byDepth = new Map<number, string>([[3, parent]]);
    for (let depth = 4; depth <= MAX_DEPTH; depth++) {
      parent = (await createSalesTeam(o.owner.id, { name: `L${depth}`, parentId: parent })).id;
      byDepth.set(depth, parent);
    }
    await expect(createSalesTeam(o.owner.id, { name: 'Too deep', parentId: parent })).rejects.toBeInstanceOf(SalesTeamError);
    // Sur con un hijo (dos niveles) entra bajo el nivel 3 pero no bajo el 4: el subárbol baja entero.
    await createSalesTeam(o.owner.id, { name: 'Sur hijo', parentId: o.teams.south.id });
    await expect(updateSalesTeam(o.owner.id, o.teams.south.id, { parentId: byDepth.get(4)! })).rejects.toBeInstanceOf(SalesTeamError);
    expect((await updateSalesTeam(o.owner.id, o.teams.south.id, { parentId: byDepth.get(3)! }))?.parentId).toBe(byDepth.get(3));
  });

  it('rutas: solo admins cambian el padre; errores con código', async () => {
    const o = await org();
    actAs(o.owner, o.people.boss, 'member');
    expect((await salesTeamRoute.PATCH(send('http://x', 'PATCH', { parentId: null }), ctx(o.teams.north.id))).status).toBe(403);
    expect((await salesTeamsRoute.POST(send('http://x', 'POST', { name: 'Mine', parentId: o.teams.sales.id }))).status).toBe(403);
    expect((await listSalesTeams(o.owner.id)).find((t) => t.id === o.teams.north.id)?.parentId).toBe(o.teams.sales.id);

    actAs(o.owner, o.owner, 'owner');
    const cyc = await salesTeamRoute.PATCH(send('http://x', 'PATCH', { parentId: o.teams.smb.id }), ctx(o.teams.sales.id));
    expect(cyc.status).toBe(400);
    expect(((await cyc.json()) as { error: string }).error).toBe('invalid_parent');
    const ok = await salesTeamRoute.PATCH(send('http://x', 'PATCH', { parentId: o.teams.south.id }), ctx(o.teams.smb.id));
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { parentId: string }).parentId).toBe(o.teams.south.id);
    const created = await salesTeamsRoute.POST(send('http://x', 'POST', { name: 'Sur Enterprise', parentId: o.teams.south.id }));
    expect(created.status).toBe(201);
    expect(((await created.json()) as { parentId: string }).parentId).toBe(o.teams.south.id);
  });

  it('el directorio (Ajustes › Equipos) guarda el padre y borrar uno deja a sus hijos de primer nivel', async () => {
    const owner = await makeUser('dir');
    const a = await createGroup(owner.id, { name: 'Ventas' });
    const b = await createGroup(owner.id, { name: 'Norte', parentId: a.id });
    expect(b.parent_id).toBe(a.id);
    await expect(createGroup(owner.id, { name: 'X', parentId: 'nope' })).rejects.toBeInstanceOf(WorkspaceGroupError);
    await expect(updateGroup(owner.id, a.id, { parentId: b.id })).rejects.toBeInstanceOf(WorkspaceGroupError);
    expect(await deleteGroup(owner.id, a.id)).toBe(true);
    expect((await getGroup(owner.id, b.id))?.parent_id).toBeNull();
  });
});
