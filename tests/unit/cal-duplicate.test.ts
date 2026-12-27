import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createEventType,
  duplicateEventType,
  getEventType,
  listAvailability,
  listEventHosts,
  nextCopySlug,
  setAvailability,
} from '@/lib/calendar';
import { listWorkflowSteps, setWorkflowSteps } from '@/lib/calendar-workflows';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | { id: string; email: string }, admin: true }));
vi.mock('@/lib/session', () => ({ getCurrentUser: async () => session.user, isWorkspaceAdmin: () => session.admin }));
const duplicateRoute = await import('@/lib/routes/calendar/event-types/[id]/duplicate/route');

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (id: string, body?: unknown) =>
  duplicateRoute.POST(
    new Request(`http://x/api/calendar/event-types/${id}/duplicate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }) as never,
    ctx(id),
  );

beforeEach(() => {
  session.user = null;
  session.admin = true;
});

describe('nextCopySlug', () => {
  it('suma -copy, numera las siguientes y no apila -copy-copy', async () => {
    const u = await makeUser('dupslug');
    expect(await nextCopySlug(u.id, 'intro')).toBe('intro-copy');
    await createEventType(u.id, { slug: 'intro-copy', title: 'A', durationMin: 30 });
    expect(await nextCopySlug(u.id, 'intro')).toBe('intro-copy-2');
    expect(await nextCopySlug(u.id, 'intro-copy')).toBe('intro-copy-2');
    expect(await nextCopySlug(u.id, 'intro-copy-7')).toBe('intro-copy-2');
  });
  it('no pasa los 64 caracteres del slug', async () => {
    const u = await makeUser('dupslug64');
    const slug = await nextCopySlug(u.id, 'a'.repeat(64));
    expect(slug.length).toBeLessThanOrEqual(64);
    expect(slug.endsWith('-copy')).toBe(true);
  });
});

describe('duplicateEventType', () => {
  it('copia reglas, preguntas, ubicaciones, precio, disponibilidad propia y workflows', async () => {
    const u = await makeUser('dup');
    const src = await createEventType(u.id, {
      slug: 'consult',
      title: 'Consult',
      durationMin: 45,
      description: 'Bring your questions',
      color: '#123456',
      bookingRules: { minNoticeHours: 4, bufferAfterMin: 10 },
      fields: [{ name: 'company', label: 'Company', type: 'text', required: true }],
      locations: [{ kind: 'phone_invitee', value: '' }],
      hidden: true,
    });
    await setAvailability(src.id, { rules: [{ dayOfWeek: 2, startTime: '10:00', endTime: '12:00' }] });
    await setWorkflowSteps(u.id, src.id, [{ recipient: 'guest', offsetMin: -60, subject: 'Soon', body: 'See you' }]);

    const copy = await duplicateEventType(u.id, src.id, { title: 'Consult (copy)', withWorkflows: true });
    expect(copy).toBeDefined();
    expect(copy!.id).not.toBe(src.id);
    expect(copy!.slug).toBe('consult-copy');
    expect(copy!.title).toBe('Consult (copy)');
    expect(copy!.duration_min).toBe(45);
    expect(copy!.description).toBe('Bring your questions');
    expect(copy!.color).toBe('#123456');
    expect(copy!.hidden).toBe(1);
    expect(copy!.bookingRulesParsed).toEqual(src.bookingRulesParsed);
    expect(copy!.fieldsParsed).toEqual(src.fieldsParsed);
    expect(copy!.locations).toBe(src.locations);
    expect(copy!.schedule_id).toBeNull();
    expect((await listAvailability(copy!.id)).map((r) => [r.day_of_week, r.start_time, r.end_time])).toEqual([[2, '10:00', '12:00']]);
    expect((await listWorkflowSteps(u.id, copy!.id))!.map((s) => [s.subject, s.offsetMin])).toEqual([['Soon', -60]]);
    // El original no cambia.
    expect((await getEventType(u.id, src.id))!.slug).toBe('consult');
  });

  it('mantiene el horario reutilizable, deja libre un link de un solo uso y copia los hosts', async () => {
    const u = await makeUser('dup2');
    const src = await createEventType(u.id, { slug: 'once', title: 'Once', durationMin: 30, singleUse: true, hostIds: [u.id] });
    await getDb().prepare('UPDATE calendar_event_types SET used_at = ? WHERE id = ?').run(new Date().toISOString(), src.id);
    const copy = await duplicateEventType(u.id, src.id, { title: 'Once (copy)', withWorkflows: false });
    expect(copy!.schedule_id).toBe(src.schedule_id);
    expect(copy!.single_use).toBe(1);
    expect(copy!.used_at).toBeNull();
    expect((await listEventHosts(copy!.id)).map((h) => h.user_id)).toEqual([u.id]);
  });

  it('no duplica tipos de otro workspace ni encuestas', async () => {
    const owner = await makeUser('dupown');
    const other = await makeUser('dupother');
    const src = await createEventType(owner.id, { slug: 'mine', title: 'Mine', durationMin: 30 });
    expect(await duplicateEventType(other.id, src.id, { title: 'x', withWorkflows: true })).toBeUndefined();
    const poll = await createEventType(owner.id, { slug: 'poll-x', title: 'Poll', durationMin: 30 }, { kind: 'poll' });
    expect(await duplicateEventType(owner.id, poll.id, { title: 'x', withWorkflows: true })).toBeUndefined();
  });
});

describe('POST /api/calendar/event-types/[id]/duplicate', () => {
  it('pide sesión y responde 404 con un id de otro workspace', async () => {
    const owner = await makeUser('duprt');
    const src = await createEventType(owner.id, { slug: 'rt', title: 'Rt', durationMin: 30 });
    expect((await post(src.id, {})).status).toBe(401);
    const other = await makeUser('duprt2');
    session.user = { id: other.id, email: other.email };
    expect((await post(src.id, {})).status).toBe(404);
  });

  it('crea la copia con el título pedido; sin admin no copia los workflows', async () => {
    const u = await makeUser('duprt3');
    const src = await createEventType(u.id, { slug: 'wf', title: 'Wf', durationMin: 30 });
    await setWorkflowSteps(u.id, src.id, [{ recipient: 'host', offsetMin: -30, subject: 'Heads up', body: 'Soon' }]);
    session.user = { id: u.id, email: u.email };
    session.admin = false;
    const res = await post(src.id, { title: 'Wf (copia)' });
    expect(res.status).toBe(201);
    const copy = (await res.json()) as { id: string; title: string; slug: string };
    expect(copy.title).toBe('Wf (copia)');
    expect(copy.slug).toBe('wf-copy');
    expect(await listWorkflowSteps(u.id, copy.id)).toEqual([]);

    session.admin = true;
    const res2 = await post(src.id);
    expect(res2.status).toBe(201);
    const copy2 = (await res2.json()) as { id: string; title: string; slug: string };
    expect(copy2.title).toBe('Wf (copy)');
    expect(copy2.slug).toBe('wf-copy-2');
    expect((await listWorkflowSteps(u.id, copy2.id))!.length).toBe(1);
  });

  it('rechaza un cuerpo inválido', async () => {
    const u = await makeUser('duprt4');
    const src = await createEventType(u.id, { slug: 'bad', title: 'Bad', durationMin: 30 });
    session.user = { id: u.id, email: u.email };
    expect((await post(src.id, { title: '' })).status).toBe(400);
    expect((await post(src.id, { title: 'ok', slug: 'x' })).status).toBe(400);
  });
});
