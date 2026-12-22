import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { getDb, upsertUser } from '@/lib/db';
import { ensureWorkspace } from '@/lib/workspace';
import { createJob, ensureSettings, getJob, setStages, setTeam, updateJob, updateSettings } from '@/lib/hiring/core';
import { addNote, applyPublic, mentionablePeople } from '@/lib/hiring/candidates';
import { findMentions } from '@/lib/hiring/mentions';
import type { HiringActor } from '@/lib/hiring/types';

process.env.UPLOADS_DIR = path.join(os.tmpdir(), `zs-hiring-mention-uploads-${process.pid}`);
process.env.RATE_LIMIT_DISABLED = 'true';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n', 'latin1');
const uid = () => Math.random().toString(36).slice(2, 10);

describe('findMentions', () => {
  const people = [
    { userId: 'a', name: 'Ana Perez' },
    { userId: 'b', name: 'Bruno Diaz' },
    { userId: 'c', name: 'Ana Gomez' },
  ];
  it('full name, case-insensitive, once', () => {
    expect(findMentions('hi @ana perez and @Ana Perez', people)).toEqual(['a']);
  });
  it('a first name counts only when it is unique', () => {
    expect(findMentions('@Bruno please look', people)).toEqual(['b']);
    expect(findMentions('@Ana please look', people)).toEqual([]);
  });
  it('ignores emails and partial words', () => {
    expect(findMentions('write to x@Bruno.com', people)).toEqual([]);
    expect(findMentions('@Brunox', people)).toEqual([]);
    expect(findMentions('no mentions here', people)).toEqual([]);
  });
});

async function member(teamId: string, name: string) {
  const u = await upsertUser({ email: `hr-men-${uid()}@example.com`, name, image: null });
  await getDb().prepare('INSERT INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, ?, ?)').run(teamId, u.id, 'member', '["hiring"]');
  return u.id;
}

describe('Hiring: @menciones en notas', () => {
  it('avisa a quien ve la postulación, no a quien no, ni a uno mismo', async () => {
    const o = await upsertUser({ email: `hr-men-o-${uid()}@example.com`, name: 'Olga Owner', image: null });
    const team = await ensureWorkspace(o.id);
    const owner: HiringActor = { ws: o.id, person: o.id, admin: true };
    const settings = await ensureSettings(o.id);
    await updateSettings(owner, { published: true });
    const manager = await member(team.id, `Marta Manager${uid()}`);
    const interviewer = await member(team.id, `Ivan Interviewer${uid()}`);
    const job = await createJob(owner, { title: `Dev ${uid()}`, department: '', location: '', workplace: 'remote', salaryMin: null, salaryMax: null, salaryCurrency: '', salaryPublic: false, confidential: false, description: 'x', questions: [] });
    await setStages(owner, job.job.id, [
      { name: 'Applied', kind: 'applied', criteria: [], kit: [] },
      { name: 'Hired', kind: 'hired', criteria: [], kit: [] },
    ]);
    await setTeam(owner, job.job.id, [
      { userId: o.id, role: 'recruiter' },
      { userId: manager, role: 'hiring_manager' },
      { userId: interviewer, role: 'interviewer' },
    ]);
    await updateJob(owner, job.job.id, { status: 'published' });
    await applyPublic(settings.handle, (await getJob(owner, job.job.id))!.job.slug, { name: 'Ana', email: `ana-${uid()}@example.com`, phone: '', linkedin: '', answers: {}, consent: true, keepConsent: false, utm: {}, referrer: '', source: null }, { bytes: PDF, filename: 'cv.pdf' });
    const app = (await getDb().prepare('SELECT id, job_id FROM hiring_applications WHERE job_id = ?').get(job.job.id)) as { id: string; job_id: string };

    const people = await mentionablePeople(o.id, app);
    expect(people.map((p) => p.userId)).toEqual([manager]);

    const managerName = people[0].name;
    const interviewerName = (await getDb().prepare('SELECT name FROM users WHERE id = ?').get(interviewer) as { name: string }).name;
    const count = async (uidv: string) => Number(((await getDb().prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND source_id = ? AND type = 'hiring_activity'").get(uidv, app.id)) as { n: number }).n);
    const before = { manager: await count(manager), interviewer: await count(interviewer), owner: await count(o.id) };
    await addNote(owner, app.id, `@${managerName} @${interviewerName} @Olga Owner thoughts?`);

    expect(await count(manager)).toBe(before.manager + 1);
    expect(await count(interviewer)).toBe(before.interviewer);
    expect(await count(o.id)).toBe(before.owner);
  });
});
