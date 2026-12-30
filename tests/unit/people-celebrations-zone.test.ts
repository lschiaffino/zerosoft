import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getDb, upsertUser } from '@/lib/db';
import { addMember } from '@/lib/teams';
import { ensureWorkspace } from '@/lib/workspace';
import { listEmployees, peopleContext, updateEmployee } from '@/lib/people';
import { celebrations } from '@/lib/people-extras';

const uid = () => Math.random().toString(36).slice(2, 10);

// "Lo que viene" cuenta desde el día de quien mira (su zona de Cal), no desde el día en UTC.
describe('cumpleaños y aniversarios en la zona de quien mira', () => {
  let owner: string;
  let viewer: string;
  let carla: string;

  beforeAll(async () => {
    const o = await upsertUser({ email: `celeb-owner-${uid()}@example.com`, name: 'Olga Owner', image: null });
    owner = o.id;
    const team = await ensureWorkspace(owner);
    const c = await upsertUser({ email: `celeb-carla-${uid()}@example.com`, name: 'Carla', image: null });
    const v = await upsertUser({ email: `celeb-viewer-${uid()}@example.com`, name: 'Vera', image: null });
    await addMember(team.id, c.id, 'member');
    await addMember(team.id, v.id, 'member');
    viewer = v.id;
    const hr = await peopleContext(owner, owner, 'owner');
    const all = await listEmployees(hr);
    carla = all.find((e) => e.userId === c.id)!.id;
    await updateEmployee(hr, carla, { personal: { birthDate: '1990-03-09' }, startDate: '2024-03-09' });
    await getDb().prepare('INSERT INTO calendar_users (id, user_id, timezone) VALUES (?, ?, ?)').run(`cu_${uid()}`, viewer, 'America/Argentina/Buenos_Aires');
  });

  afterEach(() => vi.useRealTimers());

  it('a las 22:30 en Buenos Aires (ya es mañana en UTC) el cumpleaños de hoy sigue en la lista', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-10T01:30:00Z'));
    const list = await celebrations(await peopleContext(owner, viewer, 'member'));
    const mine = list.filter((x) => x.employeeId === carla);
    expect(mine.find((x) => x.kind === 'birthday')?.date).toBe('2026-03-09');
    expect(mine.find((x) => x.kind === 'anniversary')).toMatchObject({ date: '2026-03-09', years: 2 });
  });

  it('una fecha explícita manda sobre la zona', async () => {
    const list = await celebrations(await peopleContext(owner, viewer, 'member'), 30, '2026-03-10');
    expect(list.some((x) => x.employeeId === carla && x.date === '2026-03-09')).toBe(false);
  });
});
