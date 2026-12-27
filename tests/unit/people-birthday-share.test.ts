import { beforeAll, describe, expect, it } from 'vitest';
import { upsertUser } from '@/lib/db';
import { addMember } from '@/lib/teams';
import { ensureWorkspace } from '@/lib/workspace';
import { getEmployee, listEmployees, peopleContext, setShareBirthday, updateEmployee, type PeopleCtx } from '@/lib/people';
import { celebrations } from '@/lib/people-extras';
import { canSeeBirthday, type PeopleViewer } from '@/lib/people-access';

const uid = () => Math.random().toString(36).slice(2, 10);

describe('canSeeBirthday', () => {
  const viewer = (over: Partial<PeopleViewer> = {}): PeopleViewer => ({ personId: 'u1', employeeId: 'e1', hr: false, reports: new Set(), ...over });

  it('oculto: solo la persona y HR', () => {
    expect(canSeeBirthday(viewer(), 'e2', {}, true)).toBe(false);
    expect(canSeeBirthday(viewer({ reports: new Set(['e2']) }), 'e2', {}, true)).toBe(false);
    expect(canSeeBirthday(viewer({ hr: true }), 'e2', {}, true)).toBe(true);
    expect(canSeeBirthday(viewer(), 'e1', {}, true)).toBe(true);
  });

  it('compartido: manda la visibilidad del workspace', () => {
    expect(canSeeBirthday(viewer(), 'e2', {}, false)).toBe(true);
    expect(canSeeBirthday(viewer(), 'e2', { birthday: 'hr' }, false)).toBe(false);
    expect(canSeeBirthday(viewer({ reports: new Set(['e2']) }), 'e2', { birthday: 'managers' }, false)).toBe(true);
  });
});

describe('compartir el propio cumpleaños', () => {
  let owner: string;
  let hr: PeopleCtx;
  let users: Record<string, string>;
  let ids: Record<string, string>;
  const as = (u: string) => peopleContext(owner, u, 'member');
  const asOf = '2026-03-01';

  beforeAll(async () => {
    const o = await upsertUser({ email: `bday-owner-${uid()}@example.com`, name: 'Olga Owner', image: null });
    owner = o.id;
    const team = await ensureWorkspace(owner);
    users = {};
    for (const name of ['carla', 'dani']) {
      const u = await upsertUser({ email: `bday-${name}-${uid()}@example.com`, name: name[0].toUpperCase() + name.slice(1), image: null });
      await addMember(team.id, u.id, 'member');
      users[name] = u.id;
    }
    hr = await peopleContext(owner, owner, 'owner');
    const all = await listEmployees(hr);
    const byUser = (u: string) => all.find((e) => e.userId === u)!.id;
    ids = { carla: byUser(users.carla), dani: byUser(users.dani) };
    await updateEmployee(hr, ids.carla, { personal: { birthDate: '1990-03-10' } });
  });

  it('por defecto se comparte: el resto lo ve en la ficha y en lo que viene', async () => {
    const dani = await as(users.dani);
    const seen = await getEmployee(dani, ids.carla, { audit: false });
    expect(seen?.birthday).toBe('03-10');
    expect(seen?.shareBirthday).toBeNull();
    expect((await celebrations(dani, 30, asOf)).some((c) => c.kind === 'birthday' && c.employeeId === ids.carla)).toBe(true);
    expect((await getEmployee(await as(users.carla), ids.carla, { audit: false }))?.shareBirthday).toBe(true);
  });

  it('al ocultarlo desaparece para el resto; la persona lo sigue viendo y HR lo ve en la ficha', async () => {
    const carla = await as(users.carla);
    expect(await setShareBirthday(carla, false)).toBe(false);
    const dani = await as(users.dani);
    expect((await getEmployee(dani, ids.carla, { audit: false }))?.birthday).toBeNull();
    expect((await celebrations(dani, 30, asOf)).some((c) => c.kind === 'birthday' && c.employeeId === ids.carla)).toBe(false);

    const own = await getEmployee(carla, ids.carla, { audit: false });
    expect(own?.birthday).toBe('03-10');
    expect(own?.shareBirthday).toBe(false);
    expect((await celebrations(carla, 30, asOf)).some((c) => c.kind === 'birthday' && c.employeeId === ids.carla)).toBe(true);

    const fromHr = await getEmployee(hr, ids.carla, { audit: false });
    expect(fromHr?.birthday).toBe('03-10');
    expect(fromHr?.shareBirthday).toBe(false);
    expect((await celebrations(hr, 30, asOf)).some((c) => c.kind === 'birthday' && c.employeeId === ids.carla)).toBe(false);
  });

  it('solo cambia la propia ficha y se puede volver a compartir', async () => {
    const dani = await as(users.dani);
    await setShareBirthday(dani, false);
    expect((await getEmployee(await as(users.carla), ids.carla, { audit: false }))?.shareBirthday).toBe(false);
    const carla = await as(users.carla);
    expect(await setShareBirthday(carla, true)).toBe(true);
    expect((await getEmployee(dani, ids.carla, { audit: false }))?.birthday).toBe('03-10');
  });
});
