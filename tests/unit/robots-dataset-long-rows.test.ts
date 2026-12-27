import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { createRobot } from '@/lib/robots';
import { listDataset, mergeDataset, rowData } from '@/lib/robots-dataset';
import { makeUser } from './helpers';

describe('robots: tabla acumulada con filas largas', () => {
  it('rowData deja JSON válido de hasta 20 000 caracteres', () => {
    const row = { link: '1', body: 'x'.repeat(30_000), tags: Array.from({ length: 3000 }, (_, i) => `t${i}`) };
    const s = rowData(row);
    expect(s.length).toBeLessThanOrEqual(20_000);
    const back = JSON.parse(s) as Record<string, unknown>;
    expect(back.link).toBe('1');
    expect(typeof back.body).toBe('string');
    expect((back.body as string).startsWith('xxx')).toBe(true);
    // Una fila corta queda igual.
    expect(rowData({ a: 1, b: 'hola' })).toBe(JSON.stringify({ a: 1, b: 'hola' }));
    // Muchas columnas: entra igual, con las primeras.
    const wide = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`c${i}`, `v${i}`]));
    const w = rowData(wide);
    expect(w.length).toBeLessThanOrEqual(20_000);
    expect((JSON.parse(w) as Record<string, unknown>).c0).toBe('v0');
  });

  it('una fila de más de 20 000 caracteres no rompe la corrida siguiente', async () => {
    const ws = (await makeUser('rlong')).id;
    const r = await createRobot(ws, ws, { name: 'Long' });
    if (!r.ok) throw new Error(r.error);
    const base = { workspaceId: ws, robotId: r.robot.id, variable: 'items', keyFields: ['link'], capturedBy: null, input: '{}' };
    const long = { link: '1', body: 'x'.repeat(25_000) };
    const m1 = await mergeDataset({ ...base, runId: 'r1', rows: [long] });
    expect(m1).toMatchObject({ added: 1, total: 1 });
    const m2 = await mergeDataset({ ...base, runId: 'r2', rows: [long] });
    expect(m2).toMatchObject({ added: 0, changed: 0, total: 1 });
    const m3 = await mergeDataset({ ...base, runId: 'r3', rows: [{ link: '1', body: 'corto' }] });
    expect(m3).toMatchObject({ added: 0, changed: 1, total: 1 });
    const list = await listDataset(ws, r.robot.id, { filter: 'all' });
    expect(list.rows[0].data).toEqual({ link: '1', body: 'corto' });
  });

  it('una fila guardada con JSON roto (de antes del arreglo) se repara sin volver a mandarla', async () => {
    const ws = (await makeUser('rbroken')).id;
    const r = await createRobot(ws, ws, { name: 'Broken' });
    if (!r.ok) throw new Error(r.error);
    const base = { workspaceId: ws, robotId: r.robot.id, variable: 'items', keyFields: ['link'], capturedBy: null, input: '{}' };
    await mergeDataset({ ...base, runId: 'r1', rows: [{ link: '1', body: 'a' }] });
    await getDb().prepare('UPDATE robot_rows SET data = ? WHERE robot_id = ?').run('{"link":"1","body":"xxxx', r.robot.id);
    const m2 = await mergeDataset({ ...base, runId: 'r2', rows: [{ link: '1', body: 'a' }] });
    expect(m2).toMatchObject({ added: 0, changed: 0, total: 1 });
    expect(m2.fresh).toEqual([]);
    const list = await listDataset(ws, r.robot.id, { filter: 'all' });
    expect(list.rows[0].data).toEqual({ link: '1', body: 'a' });
  });
});
