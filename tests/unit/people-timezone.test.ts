import { beforeAll, describe, expect, it } from 'vitest';
import { upsertUser } from '@/lib/db';
import { addMember } from '@/lib/teams';
import { ensureWorkspace } from '@/lib/workspace';
import { getEmployee, listEmployees, peopleContext, updateEmployee, updateSettings, type PeopleCtx } from '@/lib/people';
import { localTime } from '@/lib/people-local-time';

const uid = () => Math.random().toString(36).slice(2, 10);

describe('hora local', () => {
  const at = new Date('2026-12-05T17:32:00Z');

  it('da la hora y el desfase de la zona, en el idioma pedido', () => {
    expect(localTime('America/Argentina/Buenos_Aires', at, 'es')).toEqual({ time: '14:32', zone: 'GMT-3' });
    expect(localTime('Asia/Kolkata', at, 'pt')).toEqual({ time: '23:02', zone: 'GMT+5:30' });
    expect(localTime('Europe/Madrid', at, 'en')).toMatchObject({ time: expect.stringMatching(/^6:32\s?PM$/), zone: 'GMT+1' });
  });

  it('sin zona o con una inválida, nada', () => {
    expect(localTime('', at)).toBeNull();
    expect(localTime('Mars/Olympus', at)).toBeNull();
  });
});

describe('zona horaria de la ficha', () => {
  let owner: string;
  let hr: PeopleCtx;
  let users: Record<string, string>;
  let ids: Record<string, string>;
  const as = (u: string) => peopleContext(owner, u, 'member');

  beforeAll(async () => {
    const o = await upsertUser({ email: `tz-owner-${uid()}@example.com`, name: 'Olga Owner', image: null });
    owner = o.id;
    const team = await ensureWorkspace(owner);
    users = {};
    for (const name of ['carla', 'dani']) {
      const u = await upsertUser({ email: `tz-${name}-${uid()}@example.com`, name: name[0].toUpperCase() + name.slice(1), image: null });
      await addMember(team.id, u.id, 'member');
      users[name] = u.id;
    }
    hr = await peopleContext(owner, owner, 'owner');
    const all = await listEmployees(hr);
    const byUser = (u: string) => all.find((e) => e.userId === u)!.id;
    ids = { carla: byUser(users.carla), dani: byUser(users.dani) };
  });

  it('la persona carga la suya y el directorio la muestra; vacía hasta entonces', async () => {
    const carla = await as(users.carla);
    expect((await getEmployee(carla, ids.carla, { audit: false }))?.timezone).toBe('');
    const saved = await updateEmployee(carla, ids.carla, { timezone: 'America/Bogota' });
    expect(saved.timezone).toBe('America/Bogota');
    const dani = await as(users.dani);
    expect((await listEmployees(dani)).find((e) => e.id === ids.carla)?.timezone).toBe('America/Bogota');
    // Vaciarla también vale.
    expect((await updateEmployee(carla, ids.carla, { timezone: '' })).timezone).toBe('');
  });

  it('rechaza una zona que no existe y no deja cambiar la de otra persona', async () => {
    const carla = await as(users.carla);
    await expect(updateEmployee(carla, ids.carla, { timezone: 'Mars/Olympus' })).rejects.toMatchObject({ code: 'invalid_timezone' });
    await expect(updateEmployee(carla, ids.dani, { timezone: 'Europe/Madrid' })).rejects.toMatchObject({ code: 'forbidden' });
    expect((await updateEmployee(hr, ids.dani, { timezone: 'Europe/Madrid' })).timezone).toBe('Europe/Madrid');
  });

  it('sigue la visibilidad de la ubicación: si solo la ve HR, el resto no ve la zona', async () => {
    await updateEmployee(hr, ids.dani, { timezone: 'Europe/Madrid' });
    await updateSettings(hr, { visibility: { location: 'hr' } });
    const carla = await as(users.carla);
    expect((await listEmployees(carla)).find((e) => e.id === ids.dani)?.timezone).toBeNull();
    // La propia sigue visible.
    expect((await getEmployee(await as(users.dani), ids.dani, { audit: false }))?.timezone).toBe('Europe/Madrid');
    await updateSettings(hr, { visibility: { location: 'everyone' } });
  });
});
