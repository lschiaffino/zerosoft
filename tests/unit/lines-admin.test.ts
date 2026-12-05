import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb, type UserRow } from '@/lib/db';
import { addMember, resolveWorkspace, setMemberApps, setMemberCapabilities } from '@/lib/teams';
import { ensureWorkspace } from '@/lib/workspace';
import { blockedAppsFor, saveWorkspaceAppRule } from '@/lib/workspace-apps';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { listAudit } from '@/lib/workspace-admin';
import { makeUser } from './helpers';

/**
 * Admin de Lines sin ser admin del workspace (`lines.admin`): campos, tickets y
 * SLA y las líneas que ve. Nada de accesos, equipos, reglas, integraciones,
 * webhooks, contactos internos, exportar ni importar; en líneas ajenas no
 * comparte, no ve QR, webhook ni credenciales y no las vuelve a vincular; no
 * cambia los emails extra del SLA ni el agente.
 * Todo lo que hace queda en el registro de Miembros.
 */
const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', async () => {
  const roles = await vi.importActual<typeof import('@/lib/roles')>('@/lib/roles');
  return {
    getCurrentUser: async () => session.user,
    realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
    isWorkspaceAdmin: (u: { role: string }) => roles.can(u, 'workspace.edit'),
  };
});

const settings = await import('@/app/api/groups/settings/route');
const properties = await import('@/app/api/groups/properties/route');
const integrations = await import('@/app/api/groups/integrations/route');
const connect = await import('@/lib/routes/groups/numbers/[id]/connect/route');
const numbers = await import('@/app/api/groups/numbers/route');
const number = await import('@/lib/routes/groups/numbers/[id]/route');
const access = await import('@/app/api/groups/access/route');
const internal = await import('@/app/api/groups/internal/route');
const webhooks = await import('@/app/api/groups/webhooks/route');
const teams = await import('@/app/api/groups/teams/route');
const rules = await import('@/app/api/groups/rules/route');
const hubspot = await import('@/app/api/groups/hubspot/route');
const exporter = await import('@/app/api/groups/export/route');

beforeEach(() => {
  session.user = null;
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});

async function load(id: string): Promise<UserRow> {
  return (await getDb().prepare('SELECT * FROM users WHERE id = ?').get(id)) as UserRow;
}

async function actAs(owner: UserRow, person: UserRow) {
  const workspace = await ensureWorkspace(owner.id);
  if (person.id === owner.id) {
    session.user = { ...(await load(owner.id)), role: 'owner', apps: '*', caps: [], blockedApps: [], team: null, workspace };
    return;
  }
  await getDb().prepare('UPDATE users SET active_team_id = ? WHERE id = ?').run(workspace.id, person.id);
  const real = await load(person.id);
  const r = await resolveWorkspace(real);
  const blockedApps = await blockedAppsFor({ ownerId: r.owner.id, personId: person.id, role: r.role, email: real.email });
  session.user = { ...(await load(r.owner.id)), actingUser: real, role: r.role, apps: r.apps, caps: r.caps, blockedApps, team: null, workspace: r.workspace };
}

const req = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }) as never;
const params = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });
const G = 'http://localhost/api/groups';

async function cast() {
  const owner = await makeUser('own');
  const team = await ensureWorkspace(owner.id);
  const lea = await makeUser('lea');
  const max = await makeUser('max');
  await addMember(team.id, lea.id, 'member', { apps: '*' });
  await addMember(team.id, max.id, 'member', { apps: '*' });
  await setMemberCapabilities(team.id, lea.id, ['lines.admin']);
  return { owner, team, lea, max };
}

async function linesAdminLog(teamId: string) {
  return (await listAudit(teamId, { limit: 50 })).filter((a) => a.action === 'lines.admin');
}

describe('lo que abre lines.admin', () => {
  it('tickets y SLA y campos de Lines; queda en el registro', async () => {
    const c = await cast();
    await actAs(c.owner, c.lea);
    expect((await settings.PATCH(new Request(`${G}/settings`, { method: 'PATCH', body: JSON.stringify({ firstResponseMin: 30, slaEmail: true }) }))).status).toBe(200);
    const created = await properties.POST(new Request(`${G}/properties`, { method: 'POST', body: JSON.stringify({ label: 'Plan', type: 'text' }) }));
    expect(created.status).toBe(201);
    const id = String(((await created.json()) as { id: string }).id);
    expect((await properties.PATCH(new Request(`${G}/properties`, { method: 'PATCH', body: JSON.stringify({ id, label: 'Plan 2' }) }))).status).toBe(200);
    expect((await properties.DELETE(new Request(`${G}/properties?id=${id}`, { method: 'DELETE' }))).status).toBe(200);
    const log = await linesAdminLog(c.team.id);
    expect(log.map((a) => a.after.what).sort()).toEqual(['property.create', 'property.delete', 'property.update', 'settings.update']);
    expect(log.every((a) => a.actorId === c.lea.id && a.after.via === 'capability')).toBe(true);
  });

  it('no cambia los emails extra del SLA ni el agente que contesta', async () => {
    const c = await cast();
    await actAs(c.owner, c.lea);
    expect((await settings.PATCH(new Request(`${G}/settings`, { method: 'PATCH', body: JSON.stringify({ slaEmailExtra: ['afuera@example.com'] }) }))).status).toBe(403);
    expect((await settings.PATCH(new Request(`${G}/settings`, { method: 'PATCH', body: JSON.stringify({ defaultAgentId: 'agent-x' }) }))).status).toBe(403);
    // Mandarlos iguales (la pantalla manda todo) sí.
    expect((await settings.PATCH(new Request(`${G}/settings`, { method: 'PATCH', body: JSON.stringify({ slaEmailExtra: [], defaultAgentId: null, unansweredMin: 45 }) }))).status).toBe(200);
  });

  it('lo que sigue siendo de admins del workspace: 403', async () => {
    const c = await cast();
    await actAs(c.owner, c.lea);
    expect((await access.GET()).status).toBe(403);
    // Integraciones: mandan los chats de todas las líneas afuera, también las que no ve.
    expect((await integrations.GET()).status).toBe(403);
    expect((await integrations.POST(new Request(`${G}/integrations`, { method: 'POST', body: JSON.stringify({ kind: 'slack', config: { webhookUrl: 'https://hooks.slack.com/services/x' } }) }))).status).toBe(403);
    expect((await internal.GET()).status).toBe(403);
    expect((await webhooks.GET()).status).toBe(403);
    expect((await teams.POST(new Request(`${G}/teams`, { method: 'POST', body: JSON.stringify({ name: 'X' }) }))).status).toBe(403);
    expect((await rules.POST(new Request(`${G}/rules`, { method: 'POST', body: JSON.stringify({ name: 'X' }) }))).status).toBe(403);
    expect((await hubspot.POST(new Request(`${G}/hubspot`, { method: 'POST', body: '{}' }))).status).toBe(403);
    expect((await exporter.GET(new Request(`${G}/export`))).status).toBe(403);
  });

  it('sin el permiso, sin Lines o con Lines cortada por el workspace: 403; anónimo 401', async () => {
    const c = await cast();
    const patch = () => settings.PATCH(new Request(`${G}/settings`, { method: 'PATCH', body: JSON.stringify({ unansweredMin: 40 }) }));
    expect((await patch()).status).toBe(401);
    await actAs(c.owner, c.max);
    expect((await patch()).status).toBe(403);
    await setMemberApps(c.team.id, c.lea.id, ['crm']);
    await setMemberCapabilities(c.team.id, c.lea.id, ['lines.admin']);
    await actAs(c.owner, c.lea);
    expect((await patch()).status).toBe(403);
    await setMemberApps(c.team.id, c.lea.id, '*');
    await setMemberCapabilities(c.team.id, c.lea.id, ['lines.admin']);
    await saveWorkspaceAppRule(c.owner.id, 'groups', { mode: 'some', people: [c.max.id], teams: [], denied: [] }, c.owner.id);
    await actAs(c.owner, c.lea);
    expect((await patch()).status).toBe(403);
  });
});

describe('líneas con lines.admin', () => {
  async function create(name: string, body: Record<string, unknown> = {}) {
    const res = await numbers.POST(req(`${G}/numbers`, 'POST', { provider: 'fake', name, ...body }));
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }

  it('administra las que ve; no comparte ajenas; no ve ni toca las restringidas que no le compartieron', async () => {
    const c = await cast();
    await actAs(c.owner, c.owner);
    const open = String((await create(`Abierta ${Math.random()}`)).body.id);
    await getDb().prepare("UPDATE groups_numbers SET visibility = 'all' WHERE id = ?").run(open);
    await actAs(c.owner, c.max);
    await setMemberCapabilities(c.team.id, c.max.id, ['lines.numbers.manage']);
    await actAs(c.owner, c.max);
    const privada = String((await create(`De Max ${Math.random()}`)).body.id);
    await actAs(c.owner, c.lea);
    // Agrega la suya.
    expect((await create('De Lea')).status).toBe(201);
    // La abierta del owner: la renombra, pero no cambia con quién se comparte.
    expect((await number.PATCH(req(`${G}/numbers/${open}`, 'PATCH', { name: 'Ventas' }), params({ id: open }))).status).toBe(200);
    expect((await number.PATCH(req(`${G}/numbers/${open}`, 'PATCH', { visibility: 'restricted' }), params({ id: open }))).status).toBe(403);
    expect((await number.PATCH(req(`${G}/numbers/${open}`, 'PATCH', { personIds: [c.lea.id] }), params({ id: open }))).status).toBe(403);
    expect((await number.PATCH(req(`${G}/numbers/${open}`, 'PATCH', { ownerId: c.lea.id }), params({ id: open }))).status).toBe(403);
    // Ni servidor ni credenciales, ni el webhook con su secreto, ni el QR, ni volver a vincularla o importar.
    expect((await number.PATCH(req(`${G}/numbers/${open}`, 'PATCH', { config: { baseUrl: 'https://otro.example.com' } }), params({ id: open }))).status).toBe(403);
    expect(((await (await number.GET(req(`${G}/numbers/${open}`, 'GET'), params({ id: open }))).json()) as { webhookUrl: string | null }).webhookUrl).toBeNull();
    const state = (await (await connect.GET(req(`${G}/numbers/${open}/connect`, 'GET'), params({ id: open }))).json()) as Record<string, unknown>;
    expect(state.qr).toBeUndefined();
    for (const action of ['connect', 'import']) {
      expect((await connect.POST(req(`${G}/numbers/${open}/connect`, 'POST', { action }), params({ id: open }))).status, action).toBe(403);
    }
    // Traer grupos sí (sin conectar falla en el proveedor falso, pero no es un 403); desconectarla o borrarla, no.
    expect((await connect.POST(req(`${G}/numbers/${open}/connect`, 'POST', { action: 'sync' }), params({ id: open }))).status).not.toBe(403);
    expect((await connect.POST(req(`${G}/numbers/${open}/connect`, 'POST', { action: 'disconnect' }), params({ id: open }))).status).toBe(403);
    // La privada de Max no la ve: 404 y sigue ahí.
    expect((await number.PATCH(req(`${G}/numbers/${privada}`, 'PATCH', { name: 'x' }), params({ id: privada }))).status).toBe(404);
    expect((await number.DELETE(req(`${G}/numbers/${privada}`, 'DELETE'), params({ id: privada }))).status).toBe(404);
    expect((await number.DELETE(req(`${G}/numbers/${open}`, 'DELETE'), params({ id: open }))).status).toBe(403);
    expect((await linesAdminLog(c.team.id)).map((a) => a.after.what)).toEqual(expect.arrayContaining(['number.update', 'number.sync']));
  });

  it('la pantalla sabe qué mostrar: fullControl igual a lo que el servidor deja, para cada quien', async () => {
    const c = await cast();
    await actAs(c.owner, c.owner);
    const open = String((await create(`Abierta ${Math.random()}`)).body.id);
    await getDb().prepare("UPDATE groups_numbers SET visibility = 'all' WHERE id = ?").run(open);
    const flags = async (id: string) => {
      const { numbers: list } = (await (await numbers.GET(req(`${G}/numbers`, 'GET'))).json()) as { numbers: Array<{ id: string; canManage?: boolean; fullControl?: boolean }> };
      const one = (await (await number.GET(req(`${G}/numbers/${id}`, 'GET'), params({ id }))).json()) as { canManage?: boolean; fullControl?: boolean };
      const row = list.find((n) => n.id === id);
      expect(row?.fullControl, 'lista y ficha dicen lo mismo').toBe(one.fullControl);
      return { canManage: row?.canManage, fullControl: row?.fullControl };
    };
    // El owner del workspace: todo.
    expect(await flags(open)).toEqual({ canManage: true, fullControl: true });
    // Una member sin permisos: ni administrar; y sin los datos de conexión de la línea.
    await actAs(c.owner, c.max);
    expect(await flags(open)).toEqual({ canManage: false, fullControl: false });
    expect(((await (await number.GET(req(`${G}/numbers/${open}`, 'GET'), params({ id: open }))).json()) as { settings: object }).settings).toEqual({});
    // Con "conectar números": la suya con todo; la ajena, ni administrarla.
    await setMemberCapabilities(c.team.id, c.max.id, ['lines.numbers.manage']);
    await actAs(c.owner, c.max);
    const maxLine = await create('De Max');
    expect(maxLine.body).toMatchObject({ canManage: true, fullControl: true });
    expect(await flags(open)).toEqual({ canManage: false, fullControl: false });
    // La admin de Lines: administra la ajena sin control completo; la suya, con todo (también lo que devuelve crearla).
    await actAs(c.owner, c.lea);
    expect(await flags(open)).toEqual({ canManage: true, fullControl: false });
    const mine = await create('De Lea');
    expect(mine.body).toMatchObject({ canManage: true, fullControl: true });
    expect(await flags(String(mine.body.id))).toEqual({ canManage: true, fullControl: true });
    // Cambiarle el nombre a la ajena devuelve la línea igual de limitada (la pantalla no muestra de más después).
    const renamed = await number.PATCH(req(`${G}/numbers/${open}`, 'PATCH', { name: 'Norte' }), params({ id: open }));
    expect(renamed.status).toBe(200);
    expect(((await renamed.json()) as { fullControl?: boolean }).fullControl).toBe(false);
  });
});
