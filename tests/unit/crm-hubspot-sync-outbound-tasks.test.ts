import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { createActivity, deleteActivity, updateActivity } from '@/lib/crm';
import { addMember, createTeam } from '@/lib/teams';
import { resetFakeHubspotPortal, seedSyncPortal, type FakeHubspotPortal } from '@/lib/hubspot/fake-portal';
import { connectSync } from '@/lib/crm-hubspot-sync/connection';
import { getInbound, runInboundStep, setInboundObjects, startInbound } from '@/lib/crm-hubspot-sync/inbound';
import { getOutbound, previewOutbound, runOutboundStep, setOutboundMode } from '@/lib/crm-hubspot-sync/outbound';
import { UNKNOWN_REMOTE } from '@/lib/crm-hubspot-sync/outbound-map';
import { comparableBody, localTaskValues, remoteTaskValues, shadowTaskValues, taskBodyHtml, taskShadowPatch, taskToHubspot } from '@/lib/crm-hubspot-sync/outbound-tasks-map';
import { makeUser } from './helpers';

/**
 * Escritura de tareas en HubSpot (objeto `tasks`: título, notas, vencimiento,
 * estado y responsable) contra la cuenta falsa de lib/hubspot/fake-portal.ts.
 * Cada test arranca con la entrada al día. Nunca se llama a un HubSpot real.
 */

const KEY = 'pat-na1-outbound-tasks';
let portal: FakeHubspotPortal;

beforeEach(() => {
  vi.stubEnv('CRM_IMPORT_FAKE', '1');
  portal = resetFakeHubspotPortal('crm', seedSyncPortal);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const db = () => getDb();
const one = <T>(q: string, ...a: Array<string | number | null>) => db().prepare(q).get(...a) as Promise<T | undefined>;
const count = async (table: string, where: string, ...a: string[]) => Number((await one<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, ...a))!.n);

/** Escrituras que llegaron a HubSpot (no lecturas). */
const writes = () => portal.calls.filter((c) => c.method !== 'GET' && !c.path.endsWith('/search') && !c.path.endsWith('/batch/read'));
const taskWrites = () => writes().filter((c) => c.path.startsWith('/crm/v3/objects/tasks'));

async function inboundPass(ws: string) {
  await db().prepare('UPDATE crm_hubspot_inbound SET next_run_at = NULL, locked_until = NULL WHERE user_id = ?').run(ws);
  for (let i = 0; i < 100; i++) {
    const r = await runInboundStep(ws, { budgetMs: 30_000 });
    if (r === 'idle') return;
    expect(r).toBe('progress');
  }
  throw new Error('inbound pass did not finish');
}

async function outboundPass(ws: string) {
  await db().prepare('UPDATE crm_hubspot_outbound SET next_run_at = NULL, locked_until = NULL WHERE user_id = ?').run(ws);
  for (let i = 0; i < 20; i++) {
    const r = await runOutboundStep(ws, { budgetMs: 30_000 });
    if (r !== 'progress') return r;
  }
  throw new Error('outbound pass did not finish');
}

/** Workspace con la entrada al día y la escritura prendida. Ines (81) es el owner y Teo (82) una persona del equipo. */
async function writing(label: string, before?: () => void) {
  const w = await makeUser(label);
  const mate = await makeUser(`${label}-mate`);
  const team = await createTeam(w.id, 'Sales');
  await addMember(team.id, mate.id, 'member');
  portal.owners.get('81')!.email = w.email;
  portal.owners.get('82')!.email = mate.email;
  before?.();
  expect((await connectSync(w.id, w.id, KEY)).ok).toBe(true);
  expect((await startInbound(w.id, w.id)).ok).toBe(true);
  await inboundPass(w.id);
  expect((await getInbound(w.id)).state).toBe('live');
  expect((await previewOutbound(w.id)).ok).toBe(true);
  expect((await setOutboundMode(w.id, w.id, true)).ok).toBe(true);
  portal.calls.length = 0;
  return { w, mate };
}

const contactOf = async (ws: string, hubspotId: string) =>
  (await one<{ record_id: string }>(`SELECT record_id FROM crm_hubspot_links WHERE user_id = ? AND object = 'contact' AND hubspot_id = ?`, ws, hubspotId))!.record_id;
const taskLink = (ws: string, recordId: string) =>
  one<{ hubspot_id: string; shadow: string; state: string }>(`SELECT hubspot_id, shadow, state FROM crm_hubspot_links WHERE user_id = ? AND object = 'activity' AND record_id = ?`, ws, recordId);
const localTask = async (ws: string) => (await one<{ id: string }>(`SELECT id FROM crm_activities WHERE user_id = ? AND type = 'task'`, ws))!;

/** Una tarea de HubSpot asociada a Mara (4001), que trae la entrada. */
const seedTask = () => {
  const id = portal.add('tasks', { hs_task_subject: 'Send the renewal quote', hs_task_status: 'NOT_STARTED', hs_timestamp: '2027-01-02T10:00:00.000Z', hubspot_owner_id: '81' });
  portal.associate('tasks', id, 'contacts', '4001');
  return id;
};

describe('tareas vinculadas', () => {
  it('el estado cambiado acá sale como hs_task_status, el shadow queda al día y la entrada no lo ve como conflicto', async () => {
    let hsId = '';
    const { w } = await writing('hsout-task-status', () => {
      hsId = seedTask();
    });
    const task = await localTask(w.id);
    expect((await taskLink(w.id, task.id))!.hubspot_id).toBe(`tasks:${hsId}`);

    await updateActivity(w.id, task.id, { status: 'in_progress' });
    expect(await count('crm_hubspot_outbox', `user_id = ? AND object = 'task'`, w.id)).toBe(1);
    expect(await outboundPass(w.id)).toBe('idle');
    const patch = taskWrites().find((c) => c.method === 'PATCH');
    expect(patch?.path).toBe(`/crm/v3/objects/tasks/${hsId}`);
    expect((patch!.body as { properties: Record<string, string> }).properties).toEqual({ hs_task_status: 'IN_PROGRESS' });
    expect(portal.objects.tasks.get(hsId)!.properties.hs_task_status).toBe('IN_PROGRESS');
    expect(JSON.parse((await taskLink(w.id, task.id))!.shadow)).toMatchObject({ done: '0', task_status: 'in_progress' });
    expect((await getOutbound(w.id)).counts.tasks).toMatchObject({ updated: 1, conflicts: 0, failed: 0 });

    // Hecha: sale COMPLETED.
    portal.calls.length = 0;
    await updateActivity(w.id, task.id, { done: true });
    await outboundPass(w.id);
    expect(portal.objects.tasks.get(hsId)!.properties.hs_task_status).toBe('COMPLETED');

    // La entrada relee lo que escribimos: sin conflicto y sin tocar la tarea; y nada vuelve a salir.
    const before = await one('SELECT done, task_status, updated_at FROM crm_activities WHERE id = ?', task.id);
    await inboundPass(w.id);
    expect(await count('crm_hubspot_sync_conflicts', 'user_id = ?', w.id)).toBe(0);
    expect(await one('SELECT done, task_status, updated_at FROM crm_activities WHERE id = ?', task.id)).toEqual(before);
    portal.calls.length = 0;
    await outboundPass(w.id);
    expect(taskWrites()).toEqual([]);
  });

  it('título, notas, vencimiento y responsable salen; lo que trae la entrada no vuelve a HubSpot', async () => {
    let hsId = '';
    const { w, mate } = await writing('hsout-task-fields', () => {
      hsId = seedTask();
    });
    const task = await localTask(w.id);
    await updateActivity(w.id, task.id, { subject: 'Send the signed quote', body: 'Line one\nA & B < C', dueAt: '2027-01-05 15:30:00', ownerId: mate.id });
    await outboundPass(w.id);
    const props = portal.objects.tasks.get(hsId)!.properties;
    expect(props).toMatchObject({
      hs_task_subject: 'Send the signed quote',
      hs_task_body: 'Line one<br>A &amp; B &lt; C',
      hs_timestamp: '2027-01-05T15:30:00.000Z',
      hubspot_owner_id: '82',
    });
    // La entrada lee las notas como texto: vuelven iguales y no hay conflicto.
    await inboundPass(w.id);
    expect(await count('crm_hubspot_sync_conflicts', 'user_id = ?', w.id)).toBe(0);
    expect(await one('SELECT subject, body FROM crm_activities WHERE id = ?', task.id)).toEqual({ subject: 'Send the signed quote', body: 'Line one\nA & B < C' });

    // Un cambio hecho en HubSpot entra y no sale de vuelta (ni una lectura de la tarea).
    portal.edit('tasks', hsId, { hs_task_status: 'WAITING' });
    await inboundPass(w.id);
    expect(await one('SELECT task_status FROM crm_activities WHERE id = ?', task.id)).toEqual({ task_status: 'waiting' });
    portal.calls.length = 0;
    await outboundPass(w.id);
    expect(portal.calls.filter((c) => c.path.startsWith('/crm/v3/objects/tasks'))).toEqual([]);
  });

  it('un estado cambiado de los dos lados no se manda y queda como conflicto, solo con el nombre del campo', async () => {
    let hsId = '';
    const { w } = await writing('hsout-task-conflict', () => {
      hsId = seedTask();
    });
    const task = await localTask(w.id);
    portal.edit('tasks', hsId, { hs_task_status: 'DEFERRED' });
    await updateActivity(w.id, task.id, { status: 'waiting' });
    await outboundPass(w.id);
    expect(taskWrites()).toEqual([]);
    expect(portal.objects.tasks.get(hsId)!.properties.hs_task_status).toBe('DEFERRED');
    const conflict = await one<{ object: string; fields: string }>('SELECT object, fields FROM crm_hubspot_sync_conflicts WHERE user_id = ? AND record_id = ?', w.id, task.id);
    expect(conflict).toEqual({ object: 'activity', fields: 'task_status' });
    expect((await getOutbound(w.id)).counts.tasks).toMatchObject({ conflicts: 1, updated: 0 });
  });
});

describe('tareas nuevas', () => {
  it('una tarea nueva de un contacto vinculado se crea en HubSpot con su asociación, sin duplicarse al volver por la entrada', async () => {
    const { w } = await writing('hsout-task-create');
    const mara = await contactOf(w.id, '4001');
    const created = await createActivity(w.id, { type: 'task', subject: 'Call about onboarding', dueAt: '2027-02-01 12:00:00', contactId: mara, ownerId: w.id, status: 'in_progress' });
    await outboundPass(w.id);
    const post = taskWrites().find((c) => c.method === 'POST' && c.path === '/crm/v3/objects/tasks');
    expect(post).toBeTruthy();
    const body = post!.body as { properties: Record<string, string>; associations: Array<{ to: { id: string }; types: Array<{ associationTypeId: number }> }> };
    expect(body.properties).toEqual({
      hs_task_subject: 'Call about onboarding',
      hs_task_body: '',
      hs_timestamp: '2027-02-01T12:00:00.000Z',
      hs_task_status: 'IN_PROGRESS',
      hubspot_owner_id: '81',
    });
    expect(body.associations).toEqual([{ to: { id: '4001' }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 204 }] }]);
    const link = (await taskLink(w.id, created.id))!;
    expect(link.state).toBe('linked');
    const hsId = link.hubspot_id.replace('tasks:', '');
    expect(portal.objects.tasks.get(hsId)!.properties.hs_task_subject).toBe('Call about onboarding');
    expect((await getOutbound(w.id)).counts.tasks).toMatchObject({ created: 1, failed: 0 });

    // La entrada la ve vinculada: no crea otra ni anota conflictos.
    await inboundPass(w.id);
    expect(await count('crm_activities', `user_id = ? AND type = 'task'`, w.id)).toBe(1);
    expect(await count('crm_hubspot_sync_conflicts', 'user_id = ?', w.id)).toBe(0);
    expect(await one('SELECT due_at, created_at FROM crm_activities WHERE id = ?', created.id)).toEqual({ due_at: '2027-02-01 12:00:00', created_at: created.created_at });

    // Completarla después sale como una edición.
    portal.calls.length = 0;
    await updateActivity(w.id, created.id, { status: 'completed' });
    await outboundPass(w.id);
    expect(taskWrites().map((c) => `${c.method} ${c.path}`)).toEqual([`PATCH /crm/v3/objects/tasks/${hsId}`]);
    expect(portal.objects.tasks.get(hsId)!.properties.hs_task_status).toBe('COMPLETED');
  });

  it('una tarea sin contacto, empresa ni deal (personal o de otra app) no sale', async () => {
    const { w } = await writing('hsout-task-personal');
    await createActivity(w.id, { type: 'task', subject: 'Personal errand', dueAt: '2027-02-01 12:00:00' });
    expect(await count('crm_hubspot_outbox', `user_id = ? AND object = 'task'`, w.id)).toBe(1);
    await outboundPass(w.id);
    expect(taskWrites()).toEqual([]);
    expect(await count('crm_hubspot_outbox', `user_id = ? AND object = 'task'`, w.id)).toBe(0);
    expect(await count('crm_hubspot_links', `user_id = ? AND object = 'activity'`, w.id)).toBe(0);
  });

  it('una nota no entra a la cola; borrar una tarea acá la saca de la cola y no borra nada allá', async () => {
    const { w } = await writing('hsout-task-delete');
    const mara = await contactOf(w.id, '4001');
    await createActivity(w.id, { type: 'note', body: 'Only a note', contactId: mara });
    expect(await count('crm_hubspot_outbox', `user_id = ? AND object = 'task'`, w.id)).toBe(0);
    const t = await createActivity(w.id, { type: 'task', subject: 'Gone soon', contactId: mara });
    expect(await count('crm_hubspot_outbox', `user_id = ? AND object = 'task'`, w.id)).toBe(1);
    await deleteActivity(w.id, t.id);
    expect(await count('crm_hubspot_outbox', `user_id = ? AND object = 'task'`, w.id)).toBe(0);
    await outboundPass(w.id);
    expect(taskWrites()).toEqual([]);
  });

  it('con las tareas apagadas en la entrada, tampoco se escriben', async () => {
    const { w } = await writing('hsout-task-off');
    expect((await setInboundObjects(w.id, { tasks: false })).ok).toBe(true);
    expect((await getOutbound(w.id)).objects.tasks).toBe(false);
    const mara = await contactOf(w.id, '4001');
    await createActivity(w.id, { type: 'task', subject: 'Not going out', contactId: mara });
    await outboundPass(w.id);
    expect(taskWrites()).toEqual([]);
    expect(await count('crm_hubspot_outbox', `user_id = ? AND object = 'task'`, w.id)).toBe(0);
  });

  it('un alta que pudo haberse hecho sin vínculo se busca por título y fecha y se vincula en vez de duplicarse', async () => {
    const { w } = await writing('hsout-task-uncertain');
    const mara = await contactOf(w.id, '4001');
    const t = await createActivity(w.id, { type: 'task', subject: 'Maybe created', dueAt: '2027-03-01 09:00:00', contactId: mara });
    // La vuelta anterior llegó a crearla allá pero no a guardar el vínculo.
    const hsId = portal.add('tasks', { hs_task_subject: 'Maybe created', hs_timestamp: '2027-03-01T09:00:00.000Z', hs_task_status: 'NOT_STARTED' });
    await db().prepare(`UPDATE crm_hubspot_outbox SET creating_at = ? WHERE user_id = ? AND object = 'task' AND record_id = ?`).run(new Date().toISOString(), w.id, t.id);
    await outboundPass(w.id);
    expect(taskWrites().filter((c) => c.method === 'POST')).toEqual([]);
    expect((await taskLink(w.id, t.id))!.hubspot_id).toBe(`tasks:${hsId}`);
    expect(portal.objects.tasks.size).toBe(1);
  });
});

describe('vista previa y prender', () => {
  it('la vista previa cuenta las tareas vinculadas cambiadas acá (campos, sin valores) y prender las encola', async () => {
    let hsId = '';
    const w = await makeUser('hsout-task-preview');
    portal.owners.get('81')!.email = w.email;
    hsId = seedTask();
    expect((await connectSync(w.id, w.id, KEY)).ok).toBe(true);
    expect((await startInbound(w.id, w.id)).ok).toBe(true);
    await inboundPass(w.id);
    const task = await localTask(w.id);
    await updateActivity(w.id, task.id, { status: 'deferred', subject: 'Quote, second try' });
    const res = await previewOutbound(w.id);
    expect(res.ok).toBe(true);
    const preview = res.ok ? res.outbound.preview! : null;
    expect(preview!.objects.tasks).toMatchObject({ records: 1, fields: { status: 1, subject: 1 }, create: 0 });
    expect(JSON.stringify(preview)).not.toContain('second try');
    expect((await setOutboundMode(w.id, w.id, true)).ok).toBe(true);
    expect(await count('crm_hubspot_outbox', `user_id = ? AND object = 'task'`, w.id)).toBe(1);
    await outboundPass(w.id);
    expect(portal.objects.tasks.get(hsId)!.properties).toMatchObject({ hs_task_status: 'DEFERRED', hs_task_subject: 'Quote, second try' });
  });
});

describe('mapeo (sin base ni red)', () => {
  const owners = new Map([['person-1', '81']]);

  it('cada campo va a su propiedad de HubSpot', () => {
    expect(taskToHubspot('status', 'waiting', owners)).toEqual({ ok: true, props: { hs_task_status: 'WAITING' } });
    expect(taskToHubspot('status', 'completed', owners)).toEqual({ ok: true, props: { hs_task_status: 'COMPLETED' } });
    expect(taskToHubspot('status', 'nope', owners)).toEqual({ ok: false, code: 'value_not_accepted' });
    expect(taskToHubspot('due_at', '2027-01-02 03:04:05', owners)).toEqual({ ok: true, props: { hs_timestamp: '2027-01-02T03:04:05.000Z' } });
    expect(taskToHubspot('due_at', '', owners)).toEqual({ ok: false, code: 'value_not_accepted' });
    expect(taskToHubspot('owner_id', 'person-1', owners)).toEqual({ ok: true, props: { hubspot_owner_id: '81' } });
    expect(taskToHubspot('owner_id', 'someone-else', owners)).toEqual({ ok: false, code: 'owner_unmapped' });
    expect(taskToHubspot('owner_id', '', owners)).toEqual({ ok: true, props: { hubspot_owner_id: '' } });
    expect(taskToHubspot('subject', 'Hi', owners)).toEqual({ ok: true, props: { hs_task_subject: 'Hi' } });
  });

  it('las notas se mandan escapadas y vuelven iguales por la conversión de la entrada', () => {
    expect(taskBodyHtml('a\nb <i> & c')).toBe('a<br>b &lt;i&gt; &amp; c');
    for (const s of ['plain', 'two\nlines', 'x < y & z > w', '  padded  ', 'a\n\n\n\nb']) {
      const c = comparableBody(s);
      expect(comparableBody(c)).toBe(c);
    }
  });

  it('valores comparables: vencimiento o fecha de alta, estado desde done y task_status, dueño desconocido', () => {
    const local = localTaskValues({ subject: ' Title ', body: '', due_at: null, created_at: '2026-12-01 10:00:00', done: 0, task_status: 'waiting', owner_id: 'p' });
    expect(local).toEqual({ subject: 'Title', body: '', due_at: '2026-12-01 10:00:00', status: 'waiting', owner_id: 'p' });
    expect(shadowTaskValues({ done: '1', task_status: '', subject: 'x' })).toEqual({ subject: 'x', status: 'completed' });
    expect(shadowTaskValues({ subject: 'x' })).toEqual({ subject: 'x' });
    expect(remoteTaskValues({ values: { subject: 's', body: '', due_at: 'd', done: '0', task_status: 'deferred', owner_id: '' }, skip: new Set(['owner_id']) })).toEqual({
      subject: 's',
      body: '',
      due_at: 'd',
      status: 'deferred',
      owner_id: UNKNOWN_REMOTE,
    });
    expect(taskShadowPatch({ status: 'in_progress', due_at: '2027-01-01 00:00:00' })).toEqual({ done: '0', task_status: 'in_progress', due_at: '2027-01-01 00:00:00', at: '2027-01-01 00:00:00' });
    expect(taskShadowPatch({ status: 'completed' })).toEqual({ done: '1', task_status: '' });
    expect(taskShadowPatch({ status: 'not_started' })).toEqual({ done: '0', task_status: '' });
  });
});
