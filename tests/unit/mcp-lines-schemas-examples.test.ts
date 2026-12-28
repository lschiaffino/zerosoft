/**
 * Lines en el MCP: un cuerpo armado solo con lo que dice el esquema escrito a mano (lib/mcp/hand-schemas.mjs) lo
 * acepta la ruta de verdad. Si un esquema pide un campo con otro nombre, otro tipo u otra forma, el cliente MCP que
 * lo sigue recibe un 400 y este test lo ve antes.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/session';
import { LINES_SCHEMAS } from '@/lib/mcp/hand-schemas.mjs';
import { asOwner } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...(await orig<object>()), getCurrentUser: async () => session.user }));
vi.mock('next-auth', async (orig) => ({ ...(await orig<object>()), getServerSession: async () => null }));

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
});

type Props = Record<string, { enum?: unknown[]; properties?: Props; items?: { properties?: Props } }>;
const schemas = LINES_SCHEMAS as unknown as Record<string, { body: { properties: Props; required?: string[] } }>;

/** Cada campo del cuerpo existe en el esquema (también los anidados de primer nivel) y los obligatorios están. */
function followsSchema(key: string, body: Record<string, unknown>) {
  const s = schemas[key].body;
  for (const r of s.required ?? []) expect(body, `${key} needs ${r}`).toHaveProperty(r);
  for (const [k, v] of Object.entries(body)) {
    const p = s.properties[k];
    expect(p, `${key}: ${k}`).toBeTruthy();
    if (p.enum) expect(p.enum, `${key}: ${k}`).toContain(v);
    if (p.properties && v && typeof v === 'object' && !Array.isArray(v)) for (const kk of Object.keys(v)) expect(p.properties[kk], `${key}: ${k}.${kk}`).toBeTruthy();
  }
}

function req(method: string, url: string, body: Record<string, unknown>) {
  return new Request(`http://localhost${url}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
}

describe('Lines en el MCP: los esquemas sirven para llamar a la ruta', () => {
  it('equipos, reglas, listas, plantillas, etapas, propiedades, grupos de líneas y disponibilidad', async () => {
    const owner = await makeUser('mcp-lines-examples');
    session.user = asOwner(owner);
    const call = async (method: string, url: string, mod: Record<string, unknown>, body: Record<string, unknown>) => {
      followsSchema(`${method} /api${url.replace(/^\/api/, '')}`, body);
      const res = await (mod[method] as (r: Request) => Promise<Response>)(req(method, url, body));
      expect(res.status, `${method} ${url}: ${await res.clone().text()}`).toBeLessThan(300);
      return (await res.json()) as Record<string, unknown>;
    };

    const team = await call('POST', '/api/groups/teams', await import('@/app/api/groups/teams/route'), { name: 'Soporte', memberIds: [owner.id] });
    const teamId = ((team.team ?? team) as { id: string }).id;
    expect(teamId).toBeTruthy();

    await call('POST', '/api/groups/rules', await import('@/app/api/groups/rules/route'), { name: 'Grupos al soporte', enabled: true, kind: 'group', teamId, reassignOffline: false });

    await call('POST', '/api/groups/lists', await import('@/app/api/groups/lists/route'), {
      name: 'Sin responder',
      shared: true,
      filters: { kinds: ['group'], waiting: 'yes', lastMessage: { preset: 'last7' }, props: [{ key: 'plan', op: 'set' }] },
    });

    await call('POST', '/api/groups/templates', await import('@/app/api/groups/templates/route'), {
      name: 'Onboarding',
      groupName: '{{company}} · Soporte',
      description: 'Grupo de {{company}}',
      members: ['5491100000001'],
      admins: ['5491100000001'],
      welcome: 'Hola {{company}}',
      settings: { announce: false, locked: true, ephemeral: 0 },
    });

    await call('POST', '/api/groups/kanban/stages', await import('@/app/api/groups/kanban/stages/route'), { scope: 'me', name: 'Nuevo', color: 'blue' });

    const props = await import('@/app/api/groups/properties/route');
    await call('POST', '/api/groups/properties', props, { label: 'Plan', type: 'select', options: ['Básico', 'Pro'], scope: 'chat' });
    await call('POST', '/api/groups/properties', props, {
      label: 'Motivo',
      type: 'cascade',
      tree: [{ label: 'Facturación', children: [{ label: 'Factura', children: [{ label: 'Duplicada' }] }] }],
      scope: 'ticket',
      required: true,
    });

    await call('POST', '/api/groups/line-groups', await import('@/app/api/groups/line-groups/route'), { name: 'Ventas' });
    await call('PUT', '/api/groups/availability', await import('@/app/api/groups/availability/route'), { status: 'away' });
  });
});
