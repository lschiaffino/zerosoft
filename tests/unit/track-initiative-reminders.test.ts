import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { createInitiative, getInitiative, updateInitiative } from '@/lib/track-initiatives';
import { createInitiativeUpdate, runInitiativeUpdateReminders } from '@/lib/track-initiative-updates';
import { notificationTitle } from '@/lib/notification-text';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: () => {},
}));

const initiativeRoute = await import('@/lib/routes/track/initiatives/[id]/route');

const json = (method: string, body?: unknown) =>
  new NextRequest('http://x', {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as never;
const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function remindersOf(initiativeId: string) {
  return (await getDb()
    .prepare("SELECT user_id, href, meta FROM notifications WHERE source_type = 'track_initiative' AND source_id = ? AND type = 'track_reminder'")
    .all(initiativeId)) as Array<{ user_id: string; href: string; meta: string }>;
}

const due = (id: string, at = '2026-01-01T00:00:00.000Z') =>
  getDb().prepare('UPDATE track_initiatives SET next_reminder_at = ? WHERE id = ?').run(at, id);

describe('recordatorios de update en initiatives', () => {
  it('las nuevas arrancan semanales y solo se programan activas y con responsable', async () => {
    const u = await makeUser('ini-rem');
    const scope = { teamId: null, ownerId: u.id };
    const planned = await createInitiative(scope, u.id, { name: 'Planned', leadId: u.id });
    expect(planned.update_cadence).toBe('weekly');
    expect(planned.update_day).toBe(5);
    expect(planned.next_reminder_at).toBeNull();

    const active = await updateInitiative(planned, scope, { status: 'active' });
    expect(active.next_reminder_at).not.toBeNull();
    // Viernes a las 9 de la hora del responsable (UTC sin preferencia).
    const at = new Date(active.next_reminder_at!);
    expect(at.getUTCDay()).toBe(5);
    expect(at.getUTCHours()).toBe(9);

    const noOwner = await updateInitiative(active, scope, { leadId: null });
    expect(noOwner.next_reminder_at).toBeNull();
    const back = await updateInitiative(noOwner, scope, { leadId: u.id, updateDay: 1 });
    expect(new Date(back.next_reminder_at!).getUTCDay()).toBe(1);
    const off = await updateInitiative(back, scope, { updateCadence: 'off' });
    expect(off.next_reminder_at).toBeNull();
  });

  it('el tick avisa al responsable una sola vez (claim) y no avisa si hubo un update en el período', async () => {
    const owner = await makeUser('ini-rem-owner');
    const scope = { teamId: null, ownerId: owner.id };
    const ini = await createInitiative(scope, owner.id, { name: 'Expansion', status: 'active', leadId: owner.id });
    await due(ini.id);
    const now = new Date('2026-01-02T00:00:00Z');
    const [a, b] = await Promise.all([runInitiativeUpdateReminders({ now }), runInitiativeUpdateReminders({ now })]);
    expect(a + b).toBeGreaterThanOrEqual(1);
    const sent = await remindersOf(ini.id);
    expect(sent).toHaveLength(1);
    expect(sent[0].user_id).toBe(owner.id);
    expect(sent[0].href).toBe(`/app/track/initiatives/${ini.id}#updates`);
    expect(JSON.parse(sent[0].meta)).toMatchObject({ initiativeName: 'Expansion', kind: 'reminder' });
    // Reprogramado al turno siguiente.
    expect(((await getInitiative(ini.id))!.next_reminder_at ?? '') > '2026-01-02').toBe(true);

    // Publicar un update reprograma y, si igual vence, no avisa. Con el reloj fijo: con el de verdad, las
    // initiatives activas de otros tests (programadas para el viernes 9:00 UTC) vencían si la corrida cruzaba esa hora.
    const later = new Date('2026-01-05T12:00:00Z');
    await createInitiativeUpdate(ini, owner.id, { health: 'on_track', body: '' }, { now: later });
    expect((await getInitiative(ini.id))!.next_reminder_at).toBe('2026-01-09T09:00:00.000Z');
    await due(ini.id, new Date(later.getTime() - 1000).toISOString());
    await runInitiativeUpdateReminders({ now: later });
    expect(await remindersOf(ini.id)).toHaveLength(1);
    // Reclamada igual: queda para el turno siguiente.
    expect((await getInitiative(ini.id))!.next_reminder_at).toBe('2026-01-09T09:00:00.000Z');
  });

  it('no avisa a initiatives que dejaron de estar activas o están en off', async () => {
    const owner = await makeUser('ini-rem-off');
    const scope = { teamId: null, ownerId: owner.id };
    const done = await createInitiative(scope, owner.id, { name: 'Done', status: 'active', leadId: owner.id });
    const off = await createInitiative(scope, owner.id, { name: 'Quiet', status: 'active', leadId: owner.id, updateCadence: 'off' });
    expect(off.next_reminder_at).toBeNull();
    await getDb().prepare("UPDATE track_initiatives SET status = 'completed' WHERE id = ?").run(done.id);
    await due(done.id);
    await due(off.id);
    await runInitiativeUpdateReminders({ now: new Date('2026-01-02T00:00:00Z') });
    expect(await remindersOf(done.id)).toHaveLength(0);
    expect(await remindersOf(off.id)).toHaveLength(0);
    // El claim recalcula: ya no queda programado.
    expect((await getInitiative(done.id))!.next_reminder_at).toBeNull();
  });

  it('PATCH valida la frecuencia y el día y devuelve la initiative con el recordatorio', async () => {
    const owner = await makeUser('ini-rem-api');
    const scope = { teamId: null, ownerId: owner.id };
    const ini = await createInitiative(scope, owner.id, { name: 'API', status: 'active', leadId: owner.id });
    session.user = { ...owner, role: 'owner', team: null };
    try {
      expect((await initiativeRoute.PATCH(json('PATCH', { updateCadence: 'daily' }), params(ini.id))).status).toBe(400);
      expect((await initiativeRoute.PATCH(json('PATCH', { updateDay: 8 }), params(ini.id))).status).toBe(400);
      const res = await initiativeRoute.PATCH(json('PATCH', { updateCadence: 'biweekly', updateDay: 3 }), params(ini.id));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toMatchObject({ update_cadence: 'biweekly', update_day: 3 });
      expect(new Date(body.next_reminder_at).getUTCDay()).toBe(3);
    } finally {
      session.user = null;
    }
  });

  it('el título del aviso sale en el idioma de quien lo lee', () => {
    const labels = { planReminder: 'Toca publicar el update de {plan}', planUpdate: '{actor} publicó un update en {plan}' } as never;
    const reminder = { type: 'track_reminder', title: 'Time to post an update on X', source_type: 'track_initiative', meta: { initiativeName: 'X', kind: 'reminder' } };
    expect(notificationTitle(reminder, { someone: 'Alguien', ...(labels as object) } as never)).toBe('Toca publicar el update de X');
    // Los comentarios de la initiative quedan con su título guardado.
    const comment = { type: 'comment', title: 'Ana commented on X', source_type: 'track_initiative', meta: { initiativeName: 'X', kind: 'comment' } };
    expect(notificationTitle(comment, { someone: 'Alguien', ...(labels as object) } as never)).toBe('Ana commented on X');
  });
});
