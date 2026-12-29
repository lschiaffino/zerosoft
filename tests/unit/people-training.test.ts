import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/session';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

import { getDb, upsertUser } from '@/lib/db';
import { addMember } from '@/lib/teams';
import { ensureWorkspace } from '@/lib/workspace';
import type { PeopleViewer } from '@/lib/people-access';
import { createEmployee, deleteEmployee, listEmployees, peopleContext, updateEmployee, type PeopleCtx } from '@/lib/people';
import {
  addMonths,
  canDeleteTrainingRecord,
  canRecordTraining,
  canSeeTraining,
  createTrainingType,
  deleteTrainingRecord,
  deleteTrainingType,
  employeeTraining,
  listTrainingTypes,
  recordTraining,
  trainingReport,
  trainingState,
  updateTrainingType,
} from '@/lib/people-training';
import * as typesRoute from '@/app/api/people/trainings/route';
import * as employeeRoute from '@/lib/routes/people/employees/[id]/trainings/route';
import * as recordRoute from '@/lib/routes/people/training-records/[id]/route';

const uid = () => Math.random().toString(36).slice(2, 10);
const viewer = (v: Partial<PeopleViewer>): PeopleViewer => ({ personId: 'u_me', employeeId: 'e_me', hr: false, reports: new Set(), ...v });

describe('capacitaciones: fechas y estado', () => {
  it('suma meses sin pasarse de fin de mes', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2026-11-15', 12)).toBe('2027-11-15');
    expect(addMonths('2026-12-01', 3)).toBe('2027-03-01');
  });

  const once = { required: false, renewMonths: null, dueDays: null };
  const required = { required: true, renewMonths: null, dueDays: 30 };
  const yearly = { required: true, renewMonths: 12, dueDays: 14 };

  it('un curso opcional sin registros no corresponde; con uno, queda hecho', () => {
    expect(trainingState(once, [], '2026-01-01', '2026-06-01')).toBeNull();
    expect(trainingState(once, ['2026-03-01'], '2026-01-01', '2026-06-01')).toEqual({ status: 'done', lastCompleted: '2026-03-01', dueOn: null });
  });

  it('obligatorio: vence a los días del ingreso', () => {
    expect(trainingState(required, [], '2026-05-01', '2026-05-20')).toEqual({ status: 'due', lastCompleted: null, dueOn: '2026-05-31' });
    expect(trainingState(required, [], '2026-05-01', '2026-06-01')).toMatchObject({ status: 'overdue', dueOn: '2026-05-31' });
    // El último día todavía está en plazo.
    expect(trainingState(required, [], '2026-05-01', '2026-05-31')).toMatchObject({ status: 'due' });
    // Sin fecha de ingreso: pendiente, sin fecha.
    expect(trainingState(required, [], null, '2026-05-20')).toEqual({ status: 'due', lastCompleted: null, dueOn: null });
    // Sin plazo: vence el primer día.
    expect(trainingState({ ...required, dueDays: null }, [], '2026-05-01', '2026-05-02')).toMatchObject({ status: 'overdue', dueOn: '2026-05-01' });
  });

  it('se renueva: el último registro manda y avisa 30 días antes', () => {
    expect(trainingState(yearly, ['2025-03-10', '2026-02-01'], null, '2026-06-01')).toEqual({ status: 'done', lastCompleted: '2026-02-01', dueOn: '2027-02-01' });
    expect(trainingState(yearly, ['2025-07-01'], null, '2026-06-10')).toMatchObject({ status: 'due', dueOn: '2026-07-01' });
    expect(trainingState(yearly, ['2025-07-01'], null, '2026-07-02')).toMatchObject({ status: 'overdue', dueOn: '2026-07-01' });
  });

  it('quién ve, registra y borra', () => {
    const self = viewer({});
    const mgr = viewer({ employeeId: 'e_mgr', reports: new Set(['e_me']) });
    const hr = viewer({ hr: true, employeeId: 'e_hr' });
    const peer = viewer({ employeeId: 'e_peer' });
    expect([self, mgr, hr].every((v) => canSeeTraining(v, 'e_me'))).toBe(true);
    expect(canSeeTraining(peer, 'e_me')).toBe(false);
    expect(canRecordTraining(hr, 'e_me', { selfComplete: false })).toBe(true);
    expect(canRecordTraining(self, 'e_me', { selfComplete: false })).toBe(false);
    expect(canRecordTraining(self, 'e_me', { selfComplete: true })).toBe(true);
    expect(canRecordTraining(mgr, 'e_me', { selfComplete: true })).toBe(false);
    expect(canDeleteTrainingRecord(self, { employeeId: 'e_me', createdBy: 'u_me' })).toBe(true);
    expect(canDeleteTrainingRecord(self, { employeeId: 'e_me', createdBy: 'u_hr' })).toBe(false);
    expect(canDeleteTrainingRecord(hr, { employeeId: 'e_me', createdBy: 'u_me' })).toBe(true);
  });
});

describe('capacitaciones, con la base', () => {
  let owner: string;
  let hr: PeopleCtx;
  let users: Record<string, string>;
  let ids: Record<string, string>;
  const as = (u: string) => peopleContext(owner, u, 'member');

  beforeAll(async () => {
    const o = await upsertUser({ email: `trn-owner-${uid()}@example.com`, name: 'Olga Owner', image: null });
    owner = o.id;
    const team = await ensureWorkspace(owner);
    users = {};
    for (const name of ['manager', 'carla', 'dani']) {
      const u = await upsertUser({ email: `trn-${name}-${uid()}@example.com`, name: name[0].toUpperCase() + name.slice(1), image: null });
      await addMember(team.id, u.id, 'member');
      users[name] = u.id;
    }
    hr = await peopleContext(owner, owner, 'owner');
    const all = await listEmployees(hr);
    const byUser = (u: string) => all.find((e) => e.userId === u)!.id;
    ids = { owner: byUser(owner), manager: byUser(users.manager), carla: byUser(users.carla), dani: byUser(users.dani) };
    await updateEmployee(hr, ids.manager, { managerId: ids.owner });
    await updateEmployee(hr, ids.carla, { managerId: ids.manager, startDate: '2026-01-05' });
    await updateEmployee(hr, ids.dani, { managerId: ids.owner, startDate: '2026-01-05' });
  }, 60_000);

  it('HR crea, edita y valida cursos; nadie más', async () => {
    const t = await createTrainingType(hr, { name: '  Fire safety ', category: 'Safety', required: true, dueDays: 30, renewMonths: 12, url: 'https://example.com/fire', selfComplete: false });
    expect(t).toMatchObject({ name: 'Fire safety', category: 'Safety', required: true, dueDays: 30, renewMonths: 12, url: 'https://example.com/fire' });
    // Si deja de ser obligatorio, el plazo desde el ingreso se descarta.
    const edited = await updateTrainingType(hr, t.id, { required: false });
    expect(edited).toMatchObject({ required: false, dueDays: null, renewMonths: 12 });
    await updateTrainingType(hr, t.id, { required: true, dueDays: 30 });
    await expect(createTrainingType(hr, { name: ' ' })).rejects.toMatchObject({ code: 'training_name_required' });
    await expect(createTrainingType(hr, { name: 'x', url: 'javascript:alert(1)' })).rejects.toMatchObject({ code: 'invalid_url' });
    await expect(createTrainingType(hr, { name: 'x', renewMonths: 0 })).rejects.toMatchObject({ code: 'invalid_number' });
    await expect(createTrainingType(hr, { name: 'x', renewMonths: 1.5 })).rejects.toMatchObject({ code: 'invalid_number' });
    const carla = await as(users.carla);
    await expect(createTrainingType(carla, { name: 'Nope' })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(updateTrainingType(carla, t.id, { name: 'Nope' })).rejects.toMatchObject({ code: 'forbidden' });
    expect((await listTrainingTypes(hr.ws)).map((x) => x.name)).toContain('Fire safety');
  });

  it('la ficha: estado, registro por HR o por la persona, y el reporte', async () => {
    const fire = (await listTrainingTypes(hr.ws)).find((x) => x.name === 'Fire safety')!;
    const sec = await createTrainingType(hr, { name: 'Security basics', selfComplete: true });
    const asOf = '2026-03-01';

    let carlaView = await employeeTraining(hr, ids.carla, asOf);
    // El opcional sin registros no aparece; el obligatorio está vencido (ingreso 5/1 + 30 días).
    expect(carlaView.trainings.map((s) => [s.type.name, s.status, s.dueOn])).toEqual([['Fire safety', 'overdue', '2026-02-04']]);
    expect(carlaView.recordable.map((r) => r.name).sort()).toEqual(['Fire safety', 'Security basics']);

    const report = await trainingReport(hr, asOf);
    expect(report.rows.filter((r) => r.employeeId === ids.carla || r.employeeId === ids.dani).map((r) => r.status)).toEqual(['overdue', 'overdue']);

    // La persona registra solo lo que el curso le permite.
    const carla = await as(users.carla);
    const mine = await employeeTraining(carla, ids.carla, asOf);
    expect(mine.recordable.map((r) => r.name)).toEqual(['Security basics']);
    await expect(recordTraining(carla, ids.carla, { typeId: fire.id, completedOn: '2026-02-20' }, asOf)).rejects.toMatchObject({ code: 'forbidden' });
    const own = await recordTraining(carla, ids.carla, { typeId: sec.id, completedOn: '2026-02-20', hours: '1.5', notes: ' Online ' }, asOf);
    expect(own).toMatchObject({ completedOn: '2026-02-20', hours: 1.5, notes: 'Online', canDelete: true });

    // HR registra el obligatorio; queda al día hasta la renovación.
    const byHr = await recordTraining(hr, ids.carla, { typeId: fire.id, completedOn: '2026-02-25', instructor: 'Ana' }, asOf);
    carlaView = await employeeTraining(carla, ids.carla, asOf);
    expect(carlaView.trainings.find((s) => s.type.id === fire.id)).toMatchObject({ status: 'done', lastCompleted: '2026-02-25', dueOn: '2027-02-25', canRecord: false });
    expect(carlaView.trainings.find((s) => s.type.id === sec.id)).toMatchObject({ status: 'done', dueOn: null });
    expect(carlaView.records.find((r) => r.id === byHr.id)).toMatchObject({ instructor: 'Ana', createdByName: 'Olga Owner', canDelete: false });
    expect((await trainingReport(hr, asOf)).rows.some((r) => r.employeeId === ids.carla)).toBe(false);

    // Validaciones.
    await expect(recordTraining(hr, ids.carla, { typeId: fire.id, completedOn: '2026-03-03' }, asOf)).rejects.toMatchObject({ code: 'training_future' });
    await expect(recordTraining(hr, ids.carla, { typeId: fire.id, completedOn: '2026-02-30' }, asOf)).rejects.toMatchObject({ code: 'invalid_date' });
    await expect(recordTraining(hr, ids.carla, { typeId: 'trn_nope', completedOn: '2026-02-01' }, asOf)).rejects.toMatchObject({ code: 'invalid_training' });
    await expect(recordTraining(hr, ids.carla, { typeId: fire.id, completedOn: '2026-02-01', hours: -1 }, asOf)).rejects.toMatchObject({ code: 'invalid_number' });

    // El manager ve; un par recibe not_found.
    const mgr = await as(users.manager);
    expect((await employeeTraining(mgr, ids.carla, asOf)).records).toHaveLength(2);
    await expect(recordTraining(mgr, ids.carla, { typeId: sec.id, completedOn: '2026-02-01' }, asOf)).rejects.toMatchObject({ code: 'forbidden' });
    const dani = await as(users.dani);
    await expect(employeeTraining(dani, ids.carla, asOf)).rejects.toMatchObject({ code: 'not_found' });
    await expect(deleteTrainingRecord(dani, own.id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(trainingReport(dani, asOf)).rejects.toMatchObject({ code: 'forbidden' });

    // Borrar: la persona lo suyo, no lo de HR.
    await expect(deleteTrainingRecord(carla, byHr.id)).rejects.toMatchObject({ code: 'forbidden' });
    await deleteTrainingRecord(carla, own.id);
    await deleteTrainingRecord(hr, byHr.id);
    expect((await employeeTraining(hr, ids.carla, asOf)).records).toHaveLength(0);
  });

  it('quien se fue no debe cursos; borrar curso o ficha borra los registros', async () => {
    const temp = await createEmployee(hr, { name: 'Temp Person', startDate: '2025-01-01' });
    const t = await createTrainingType(hr, { name: `Temp course ${uid()}`, required: true });
    expect((await employeeTraining(hr, temp.id)).trainings.some((s) => s.type.id === t.id)).toBe(true);
    await getDb().prepare("UPDATE people_employees SET status = 'terminated' WHERE id = ?").run(temp.id);
    expect((await employeeTraining(hr, temp.id)).trainings.some((s) => s.type.id === t.id)).toBe(false);
    expect((await trainingReport(hr)).rows.some((r) => r.employeeId === temp.id)).toBe(false);

    const r = await recordTraining(hr, temp.id, { typeId: t.id, completedOn: '2025-02-01' });
    expect((await employeeTraining(hr, temp.id)).trainings.find((s) => s.type.id === t.id)).toMatchObject({ status: 'done' });
    await deleteTrainingType(hr, t.id);
    expect(await getDb().prepare('SELECT id FROM people_training_records WHERE id = ?').get(r.id)).toBeUndefined();

    const t2 = await createTrainingType(hr, { name: `Temp course 2 ${uid()}` });
    await recordTraining(hr, temp.id, { typeId: t2.id, completedOn: '2025-02-01' });
    expect(await deleteEmployee(hr, temp.id)).toBe(true);
    const left = (await getDb().prepare('SELECT COUNT(*) AS n FROM people_training_records WHERE employee_id = ?').get(temp.id)) as { n: number };
    expect(Number(left.n)).toBe(0);
  });

  it('otro workspace no ve ni toca nada', async () => {
    const other = await upsertUser({ email: `trn-stranger-${uid()}@example.com`, name: 'Sam', image: null });
    await ensureWorkspace(other.id);
    const stranger = await peopleContext(other.id, other.id, 'owner');
    const t = await createTrainingType(hr, { name: `Private ${uid()}` });
    const rec = await recordTraining(hr, ids.dani, { typeId: t.id, completedOn: '2026-01-10' });
    expect((await listTrainingTypes(stranger.ws)).some((x) => x.id === t.id)).toBe(false);
    await expect(updateTrainingType(stranger, t.id, { name: 'x' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(deleteTrainingType(stranger, t.id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(employeeTraining(stranger, ids.dani)).rejects.toMatchObject({ code: 'not_found' });
    await expect(recordTraining(stranger, ids.dani, { typeId: t.id, completedOn: '2026-01-10' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(deleteTrainingRecord(stranger, rec.id)).rejects.toMatchObject({ code: 'not_found' });
    // Su propio curso no sirve para una ficha ajena, ni uno ajeno para la propia.
    const own = await createTrainingType(stranger, { name: 'Theirs' });
    await expect(recordTraining(hr, ids.dani, { typeId: own.id, completedOn: '2026-01-10' })).rejects.toMatchObject({ code: 'invalid_training' });
  });

  it('las rutas: anónimo 401, un par 404, HR 201 y 200', async () => {
    const params = { params: Promise.resolve({ id: ids.dani }) };
    const req = (method: string, body?: unknown, url = 'http://x/api') => new Request(url, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'content-type': 'application/json' } });
    session.user = null;
    expect((await employeeRoute.GET(req('GET') as never, params)).status).toBe(401);
    expect((await typesRoute.GET(Object.assign(req('GET'), { nextUrl: new URL('http://x/api') }) as never)).status).toBe(401);
    const carlaRow = await getDb().prepare('SELECT * FROM users WHERE id = ?').get(users.carla);
    session.user = { id: owner, email: 'o@example.com', name: 'Olga Owner', actingUser: carlaRow, role: 'member', apps: '*' } as unknown as SessionUser;
    expect((await employeeRoute.GET(req('GET') as never, params)).status).toBe(404);
    expect((await typesRoute.POST(req('POST', { name: 'Nope' }) as never)).status).toBe(403);
    const ownerFull = await getDb().prepare('SELECT * FROM users WHERE id = ?').get(owner);
    session.user = { ...(ownerFull as object), role: 'owner', apps: '*' } as unknown as SessionUser;
    const created = await typesRoute.POST(req('POST', { name: `Route course ${uid()}` }) as never);
    expect(created.status).toBe(201);
    const { type } = (await created.json()) as { type: { id: string } };
    const rec = await employeeRoute.POST(req('POST', { typeId: type.id, completedOn: '2026-01-02' }) as never, params);
    expect(rec.status).toBe(201);
    const { record } = (await rec.json()) as { record: { id: string } };
    const report = await typesRoute.GET(Object.assign(req('GET'), { nextUrl: new URL('http://x/api?report=1') }) as never);
    expect(report.status).toBe(200);
    expect((await report.json()) as object).toHaveProperty('report.rows');
    expect((await recordRoute.DELETE(req('DELETE') as never, { params: Promise.resolve({ id: record.id }) })).status).toBe(200);
    session.user = null;
  });
});
