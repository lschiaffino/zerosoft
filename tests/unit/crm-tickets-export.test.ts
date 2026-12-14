/** Export de tickets: permiso de exportar, la vista (filtros y columnas), visibilidad de registros y permisos por campo. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { UserRow } from '@/lib/db';
import { createContact, createCustomField } from '@/lib/crm';
import { addMember, createTeam } from '@/lib/teams';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { setFieldPermissions } from '@/lib/crm-field-perms';
import { createTicket, ensureTicketStages } from '@/lib/crm-tickets';
import enCrm from '@/messages/en/crm.json';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role: string }) => u.role === 'owner' || u.role === 'admin',
}));

/** Un `t` como el de next-intl sobre los mensajes reales en inglés (getTranslations no corre en vitest). */
function enT() {
  const lookup = (key: string): unknown => key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), enCrm);
  return Object.assign((key: string) => {
    const v = lookup(key);
    return typeof v === 'string' ? v : key;
  }, { has: (key: string) => typeof lookup(key) === 'string' });
}
vi.mock('next-intl/server', () => ({ getTranslations: async () => enT() }));

const exportRoute = await import('@/app/api/crm/tickets/export/route');

beforeEach(() => {
  session.user = null;
});

function actAs(owner: UserRow, person: UserRow, role: 'owner' | 'member', caps: string[] = []) {
  session.user =
    person.id === owner.id
      ? { ...owner, role: 'owner', apps: '*', caps: [], team: null }
      : { ...owner, actingUser: person, role, apps: '*', caps, team: null };
}

const get = (url: string) => new NextRequest(url, { headers: { 'accept-language': 'en' } }) as never;

/** El CSV como filas de celdas (sin BOM; las celdas de los tests no llevan comas ni comillas). */
async function csv(res: Response): Promise<string[][]> {
  const text = (await res.text()).replace(/^﻿/, '');
  return text.trim().split(/\r\n/).map((l) => l.split(','));
}

async function workspace() {
  const owner = await makeUser('tkx-own');
  const m1 = await makeUser('tkx-m1');
  const m2 = await makeUser('tkx-m2');
  const team = await createTeam(owner.id, 'Support');
  await addMember(team.id, m1.id, 'member');
  await addMember(team.id, m2.id, 'member');
  await ensureTicketStages(owner.id);
  return { owner, m1, m2 };
}

describe('export de tickets', () => {
  it('sin el permiso de exportar, un member no baja nada; el owner baja todo en CSV y Excel', async () => {
    const { owner, m1 } = await workspace();
    await createTicket(owner.id, { name: 'Login broken', priority: 'high', source: 'email' });
    actAs(owner, m1, 'member');
    expect((await exportRoute.GET(get('http://x/api/crm/tickets/export'))).status).toBe(403);
    session.user = null;
    expect((await exportRoute.GET(get('http://x/api/crm/tickets/export'))).status).toBe(401);
    actAs(owner, owner, 'owner');
    const res = await exportRoute.GET(get('http://x/api/crm/tickets/export?format=csv'));
    expect(res.status).toBe(200);
    const [header, row] = await csv(res);
    expect(header.slice(0, 3)).toEqual(['Ticket ID', 'Ticket name', 'Description']);
    expect(row[header.indexOf('Priority')]).toBe('High');
    expect(row[header.indexOf('Source')]).toBe('Email');
    const xlsx = await exportRoute.GET(get('http://x/api/crm/tickets/export?format=xlsx'));
    expect(xlsx.headers.get('content-type')).toContain('spreadsheetml');
    expect((await exportRoute.GET(get('http://x/api/crm/tickets/export?format=json'))).status).toBe(400);
  });

  it('"Exportar la vista": los filtros de la vista y las columnas de la tabla, en su orden', async () => {
    const { owner } = await workspace();
    await createTicket(owner.id, { name: 'Urgent one', priority: 'urgent', source: 'chat' });
    await createTicket(owner.id, { name: 'Calm one', priority: 'low' });
    actAs(owner, owner, 'owner');
    const list = encodeURIComponent('sv=all&m=1&priority=urgent');
    const res = await exportRoute.GET(get(`http://x/api/crm/tickets/export?list=${list}&columns=name,source,priority`));
    expect(res.headers.get('x-export-total')).toBe('1');
    const rows = await csv(res);
    expect(rows[0]).toEqual(['Ticket ID', 'Ticket name', 'Description', 'Source', 'Priority']);
    expect(rows).toHaveLength(2);
    expect(rows[1].slice(1)).toEqual(['Urgent one', '', 'Chat', 'Urgent']);
  });

  it('un member con el permiso solo exporta lo que ve: sin tickets ajenos, asociados privados y campos ocultos', async () => {
    const { owner, m1, m2 } = await workspace();
    await setMemberVisibility(owner.id, 'mine');
    const secret = await createCustomField(owner.id, { entity: 'tickets', name: 'refund', label: 'Refund', type: 'text' });
    await createCustomField(owner.id, { entity: 'tickets', name: 'tier', label: 'Tier', type: 'text' });
    await setFieldPermissions(owner.id, secret.id, [{ subject: 'role:member', access: 'hidden' }]);
    // Un contacto de otra persona: el ticket de m1 lo tiene asociado pero m1 no lo ve.
    const hidden = await createContact(owner.id, { firstName: 'Hidden', lastName: 'Person', email: 'hidden@x.test', ownerId: m2.id });
    await createTicket(owner.id, { name: 'Mine', ownerId: m1.id, contactId: hidden.id, custom: { refund: '50', tier: 'gold' } });
    await createTicket(owner.id, { name: 'Not mine', ownerId: m2.id });
    actAs(owner, m1, 'member', ['crm.export']);
    const res = await exportRoute.GET(get('http://x/api/crm/tickets/export'));
    expect(res.status).toBe(200);
    const rows = await csv(res);
    const header = rows[0];
    expect(header).toContain('Tier');
    expect(header).not.toContain('Refund');
    expect(rows).toHaveLength(2);
    const row = rows[1];
    expect(row[header.indexOf('Ticket name')]).toBe('Mine');
    expect(row[header.indexOf('Contact')]).toBe('Private record');
    expect(row[header.indexOf('Contact email')]).toBe('');
    expect(row[header.indexOf('Tier')]).toBe('gold');
    expect(rows.flat().join(' ')).not.toContain('hidden@x.test');
  });
});
