import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { getDb, upsertUser } from '@/lib/db';
import { ensureWorkspace } from '@/lib/workspace';
import { createJob, duplicateJob, ensureSettings, getJob, setStages, setTeam, updateJob, updateSettings } from '@/lib/hiring/core';
import { applyPublic } from '@/lib/hiring/candidates';
import type { HiringActor } from '@/lib/hiring/types';

process.env.UPLOADS_DIR = path.join(os.tmpdir(), `zs-hiring-dup-uploads-${process.pid}`);
process.env.RATE_LIMIT_DISABLED = 'true';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n', 'latin1');
const uid = () => Math.random().toString(36).slice(2, 10);

async function person(teamId: string, apps = '["hiring"]') {
  const u = await upsertUser({ email: `hr-dup-${uid()}@example.com`, name: `P ${uid()}`, image: null });
  await getDb().prepare('INSERT INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, ?, ?)').run(teamId, u.id, 'member', apps);
  return u.id;
}

/** Workspace con un puesto publicado, formulario, etapas propias, equipo y un candidato. */
async function setup() {
  const o = await upsertUser({ email: `hr-dup-o-${uid()}@example.com`, name: 'Owner', image: null });
  const team = await ensureWorkspace(o.id);
  const owner: HiringActor = { ws: o.id, person: o.id, admin: true };
  const settings = await ensureSettings(o.id);
  await updateSettings(owner, { published: true });
  const manager = await person(team.id);
  const interviewer = await person(team.id);
  const job = await createJob(owner, {
    title: `Designer ${uid()}`,
    department: 'Product',
    location: 'Buenos Aires',
    workplace: 'hybrid',
    salaryMin: 1000,
    salaryMax: 2000,
    salaryCurrency: 'ARS',
    salaryPublic: true,
    confidential: false,
    description: '## Role\n- Draw',
    questions: [{ id: 'portfolio', label: 'Portfolio link', type: 'text', required: true, options: [], knockout: null }],
  });
  const id = job.job.id;
  await setStages(owner, id, [
    { name: 'Applied', kind: 'applied', criteria: [], kit: [] },
    { name: 'Portfolio review', kind: 'review', criteria: [{ id: 'craft', label: 'Craft' }], kit: ['Walk me through a project'] },
    { name: 'Hired', kind: 'hired', criteria: [], kit: [] },
  ]);
  await setTeam(owner, id, [
    { userId: o.id, role: 'recruiter' },
    { userId: manager, role: 'hiring_manager' },
    { userId: interviewer, role: 'interviewer' },
  ]);
  await updateJob(owner, id, { status: 'published' });
  await applyPublic(settings.handle, (await getJob(owner, id))!.job.slug, { name: 'Ana', email: `ana-${uid()}@example.com`, phone: '', linkedin: '', answers: { portfolio: 'x' }, consent: true, keepConsent: false, utm: {}, referrer: '', source: null }, { bytes: PDF, filename: 'cv.pdf' });
  return { owner, teamId: team.id, sourceId: id, manager, interviewer };
}

describe('Hiring: duplicar un puesto', () => {
  it('copia detalles, formulario, etapas y equipo como borrador nuevo, sin candidatos', async () => {
    const s = await setup();
    const src = (await getJob(s.owner, s.sourceId))!;
    const copy = await duplicateJob(s.owner, s.sourceId, { title: 'Designer (copy)' });

    expect(copy.job.id).not.toBe(s.sourceId);
    expect(copy.job.title).toBe('Designer (copy)');
    expect(copy.job.slug).not.toBe(src.job.slug);
    expect(copy.job.status).toBe('draft');
    expect(copy.job.publishedAt).toBeNull();
    expect(copy.job.approvalStatus).toBe('none');
    for (const k of ['department', 'location', 'workplace', 'employmentType', 'salaryMin', 'salaryMax', 'salaryCurrency', 'salaryPeriod', 'salaryPublic', 'confidential', 'description', 'questions'] as const) {
      expect(copy.job[k]).toEqual(src.job[k]);
    }
    expect(copy.stages.map((x) => [x.name, x.kind, x.criteria, x.kit])).toEqual(src.stages.map((x) => [x.name, x.kind, x.criteria, x.kit]));
    expect(new Set(copy.stages.map((x) => x.id)).isDisjointFrom(new Set(src.stages.map((x) => x.id)))).toBe(true);
    expect(copy.team.map((m) => [m.userId, m.role]).sort()).toEqual(src.team.map((m) => [m.userId, m.role]).sort());
    const apps = (await getDb().prepare('SELECT COUNT(*) AS n FROM hiring_applications WHERE job_id = ?').get(copy.job.id)) as { n: number };
    expect(Number(apps.n)).toBe(0);
    // El original no cambia.
    const after = (await getJob(s.owner, s.sourceId))!;
    expect(after.job.status).toBe('published');
    expect(after.stages.map((x) => x.id)).toEqual(src.stages.map((x) => x.id));
  });

  it('sin título usa el del original y el slug no choca', async () => {
    const s = await setup();
    const src = (await getJob(s.owner, s.sourceId))!;
    const a = await duplicateJob(s.owner, s.sourceId);
    const b = await duplicateJob(s.owner, s.sourceId);
    expect(a.job.title).toBe(src.job.title);
    expect(new Set([src.job.slug, a.job.slug, b.job.slug]).size).toBe(3);
  });

  it('quien perdió Hiring no pasa al equipo de la copia; quien duplica queda adentro', async () => {
    const s = await setup();
    await getDb().prepare("UPDATE team_members SET apps = '[]' WHERE team_id = ? AND user_id = ?").run(s.teamId, s.interviewer);
    const copy = await duplicateJob({ ws: s.owner.ws, person: s.manager, admin: false }, s.sourceId).catch((e) => e);
    // Un hiring manager sin permiso para crear puestos no duplica.
    expect(copy).toMatchObject({ code: 'forbidden' });
    await updateSettings(s.owner, { membersCreateJobs: true });
    const ok = await duplicateJob({ ws: s.owner.ws, person: s.manager, admin: false }, s.sourceId);
    const ids = ok.team.map((m) => m.userId);
    expect(ids).toContain(s.manager);
    expect(ids).not.toContain(s.interviewer);
  });

  it('hace falta gestionar el original: un interviewer u otro workspace no puede', async () => {
    const s = await setup();
    await updateSettings(s.owner, { membersCreateJobs: true });
    await expect(duplicateJob({ ws: s.owner.ws, person: s.interviewer, admin: false }, s.sourceId)).rejects.toMatchObject({ code: 'forbidden' });
    const other = await upsertUser({ email: `hr-dup-x-${uid()}@example.com`, name: 'X', image: null });
    await ensureWorkspace(other.id);
    await expect(duplicateJob({ ws: other.id, person: other.id, admin: true }, s.sourceId)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('con aprobadores en Ajustes, la copia arranca sin aprobar y no se publica sin su cadena', async () => {
    const s = await setup();
    await updateSettings(s.owner, { jobApprovers: [s.manager] });
    const copy = await duplicateJob(s.owner, s.sourceId);
    expect(copy.job.approvalStatus).toBe('none');
    await expect(updateJob(s.owner, copy.job.id, { status: 'published' })).rejects.toMatchObject({ code: 'approval_required' });
  });
});
