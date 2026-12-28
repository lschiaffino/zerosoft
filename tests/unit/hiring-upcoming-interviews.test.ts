import { describe, expect, it } from 'vitest';
import { getDb, upsertUser } from '@/lib/db';
import { ensureWorkspace } from '@/lib/workspace';
import { createJob, getJob, newId, setTeam, updateSettings } from '@/lib/hiring/core';
import { addCandidateManually, manualAddSchema } from '@/lib/hiring/candidates';
import { setEvaluators } from '@/lib/hiring/evaluation';
import { safeMeetingUrl, upcomingInterviews } from '@/lib/hiring/interviews';
import type { HiringActor } from '@/lib/hiring/types';

process.env.RATE_LIMIT_DISABLED = 'true';

// Hora congelada: todo se mide contra NOW, nunca contra el reloj.
const NOW = new Date('2026-06-01T12:00:00.000Z');
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(NOW.getTime() + ms).toISOString();
const uid = () => Math.random().toString(36).slice(2, 10);

async function person(teamId: string) {
  const u = await upsertUser({ email: `hr-up-${uid()}@example.com`, name: `Host ${uid()}`, image: null });
  await getDb().prepare('INSERT INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, ?, ?)').run(teamId, u.id, 'member', '["hiring"]');
  return u.id;
}

async function setup() {
  const o = await upsertUser({ email: `hr-up-o-${uid()}@example.com`, name: 'Owner', image: null });
  const team = await ensureWorkspace(o.id);
  const owner: HiringActor = { ws: o.id, person: o.id, admin: true };
  await updateSettings(owner, { published: true });
  const manager = await person(team.id);
  const interviewer = await person(team.id);
  const job = await createJob(owner, { title: `Backend ${uid()}`, description: 'x' });
  await setTeam(owner, job.job.id, [
    { userId: o.id, role: 'recruiter' },
    { userId: manager, role: 'hiring_manager' },
    { userId: interviewer, role: 'interviewer' },
  ]);
  const detail = (await getJob(owner, job.job.id))!;
  const stage = detail.stages.find((s) => s.kind === 'interview') ?? detail.stages[1];
  return { owner, ws: o.id, manager, interviewer, jobId: job.job.id, stageId: stage.id, stageName: stage.name };
}

type S = Awaited<ReturnType<typeof setup>>;

async function candidate(s: S, name = `Cand ${uid()}`) {
  const email = `cand-${uid()}@example.com`;
  const res = await addCandidateManually(s.owner, manualAddSchema.parse({ jobId: s.jobId, name, email }), null);
  return { applicationId: res.applicationId, candidateId: res.candidateId, name, email };
}

/** Tipo de evento de Cal de la entrevista (kind 'hiring') y, si se pide, la reserva del candidato. */
async function interview(s: S, appId: string, opts: { status?: 'invited' | 'scheduled' | 'cancelled'; startsInMs?: number; booking?: { email: string; startsInMs: number; meetingUrl?: string | null; host?: string | null; status?: string } } = {}) {
  const db = getDb();
  const etId = newId('evt');
  await db
    .prepare("INSERT INTO calendar_event_types (id, user_id, slug, title, duration_min, kind) VALUES (?, ?, ?, 'Interview', 45, 'hiring')")
    .run(etId, s.ws, `hiv-${uid()}`);
  let bookingId: string | null = null;
  if (opts.booking) {
    bookingId = newId('bk');
    const b = opts.booking;
    await db
      .prepare('INSERT INTO calendar_bookings (id, event_type_id, invitee_email, invitee_name, starts_at, ends_at, status, host_user_id, meeting_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(bookingId, etId, b.email, 'Cand', iso(b.startsInMs), iso(b.startsInMs + 45 * 60_000), b.status ?? 'confirmed', b.host ?? null, b.meetingUrl ?? null);
  }
  const id = newId('hiv');
  const status = opts.status ?? 'scheduled';
  const linked = status === 'scheduled' ? bookingId : null;
  const starts = status === 'scheduled' ? iso(opts.startsInMs ?? opts.booking?.startsInMs ?? HOUR) : null;
  const ends = starts ? new Date(new Date(starts).getTime() + 45 * 60_000).toISOString() : null;
  await db
    .prepare('INSERT INTO hiring_interviews (id, application_id, stage_id, event_type_id, booking_id, starts_at, ends_at, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, appId, s.stageId, etId, linked, starts, ends, status, iso(-HOUR));
  return id;
}

describe('Hiring: próximas entrevistas', () => {
  it('lista las reservadas que vienen, en orden, con candidato, puesto, etapa, anfitrión y link', async () => {
    const s = await setup();
    const a = await candidate(s, 'Alba');
    const b = await candidate(s, 'Bruno');
    const c = await candidate(s, 'Ceci');
    const later = await interview(s, a.applicationId, { booking: { email: a.email, startsInMs: 48 * HOUR, host: s.manager, meetingUrl: 'https://meet.example.com/abc' } });
    const sooner = await interview(s, b.applicationId, { booking: { email: b.email, startsInMs: 2 * HOUR } });
    await interview(s, c.applicationId, { booking: { email: c.email, startsInMs: -5 * HOUR } }); // ya pasó
    await interview(s, c.applicationId, { status: 'cancelled' });

    const list = await upcomingInterviews(s.owner, { now: NOW });
    const mine = list.filter((i) => [a.applicationId, b.applicationId, c.applicationId].includes(i.applicationId));
    expect(mine.map((i) => i.id)).toEqual([sooner, later]);
    expect(mine[1]).toMatchObject({ candidateName: 'Alba', candidateId: a.candidateId, jobId: s.jobId, stageName: s.stageName, meetingUrl: 'https://meet.example.com/abc' });
    expect(mine[1].hostName).toMatch(/^Host /);
    expect(mine[0].meetingUrl).toBeNull();
  });

  it('una entrevista en curso sigue en la lista hasta que termina', async () => {
    const s = await setup();
    const a = await candidate(s);
    const id = await interview(s, a.applicationId, { booking: { email: a.email, startsInMs: -10 * 60_000 } });
    expect((await upcomingInterviews(s.owner, { now: NOW })).map((i) => i.id)).toContain(id);
    expect((await upcomingInterviews(s.owner, { now: new Date(NOW.getTime() + HOUR) })).map((i) => i.id)).not.toContain(id);
  });

  it('toma las reservas nuevas de Cal de las invitaciones abiertas', async () => {
    const s = await setup();
    const a = await candidate(s);
    const id = await interview(s, a.applicationId, { status: 'invited', booking: { email: a.email, startsInMs: 24 * HOUR } });
    const list = await upcomingInterviews(s.owner, { now: NOW });
    expect(list.find((i) => i.id === id)?.startsAt).toBe(iso(24 * HOUR));
  });

  it('solo lo que la persona ve: un interviewer, las que le asignaron; otro workspace, nada', async () => {
    const s = await setup();
    const a = await candidate(s);
    const b = await candidate(s);
    const ia = await interview(s, a.applicationId, { booking: { email: a.email, startsInMs: 3 * HOUR } });
    const ib = await interview(s, b.applicationId, { booking: { email: b.email, startsInMs: 4 * HOUR } });
    await setEvaluators(s.owner, a.applicationId, { stageId: s.stageId, userIds: [s.interviewer] });

    const forInterviewer = (await upcomingInterviews({ ws: s.ws, person: s.interviewer, admin: false }, { now: NOW })).map((i) => i.id);
    expect(forInterviewer).toContain(ia);
    expect(forInterviewer).not.toContain(ib);
    const forManager = (await upcomingInterviews({ ws: s.ws, person: s.manager, admin: false }, { now: NOW })).map((i) => i.id);
    expect(forManager).toEqual(expect.arrayContaining([ia, ib]));

    const other = await upsertUser({ email: `hr-up-x-${uid()}@example.com`, name: 'X', image: null });
    await ensureWorkspace(other.id);
    expect(await upcomingInterviews({ ws: other.id, person: other.id, admin: true }, { now: NOW })).toEqual([]);
  });

  it('una postulación rechazada no muestra su entrevista', async () => {
    const s = await setup();
    const a = await candidate(s);
    const id = await interview(s, a.applicationId, { booking: { email: a.email, startsInMs: 3 * HOUR } });
    await getDb().prepare("UPDATE hiring_applications SET status = 'rejected' WHERE id = ?").run(a.applicationId);
    expect((await upcomingInterviews(s.owner, { now: NOW })).map((i) => i.id)).not.toContain(id);
  });

  it('el link de la llamada solo es http o https', () => {
    expect(safeMeetingUrl('https://meet.example.com/x')).toBe('https://meet.example.com/x');
    expect(safeMeetingUrl('javascript:alert(1)')).toBeNull();
    expect(safeMeetingUrl('not a url')).toBeNull();
    expect(safeMeetingUrl(null)).toBeNull();
  });
});
