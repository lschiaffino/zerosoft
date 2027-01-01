import { describe, expect, it, vi } from 'vitest';
import { upsertUser } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { toolCtx, type ReadTool, type ToolCtx, type WriteTool } from '@/lib/assistant/registry';
import { runCatalog } from '@/lib/assistant/tools-catalog';
import { trackTools } from '@/lib/assistant/tools-track';
import { ALL_TOOLS } from '@/lib/assistant/tools';
import { getOperation, type Operation } from '@/lib/mcp/catalog';

vi.mock('next-auth', async (orig) => ({ ...(await orig<object>()), getServerSession: async () => null }));
process.env.NEXTAUTH_URL = 'https://zerosoft.test';
process.env.RATE_LIMIT_DISABLED = 'true';

const uid = () => Math.random().toString(36).slice(2, 8);
const read = (name: string) => trackTools.find((t) => t.name === name) as ReadTool;
const write = (name: string) => trackTools.find((t) => t.name === name) as WriteTool;

async function workspace() {
  const id = `at-${uid()}`;
  const u = await upsertUser({ id, email: `${id}@example.com`, name: id, image: null });
  const ctx = toolCtx({ ...u, role: 'owner', apps: '*' } as SessionUser, 'en');
  const call = async (op: string, args: Record<string, unknown>) => ((await runCatalog(ctx, getOperation(op) as Operation, args, {})) as { data?: unknown }).data;
  return { ctx, call };
}

type Listed = { total: number; byStatus: Record<string, number>; issues: Array<{ id: string; title: string; priority: string; status: string }> };

async function seed() {
  const w = await workspace();
  const key = `T${uid().slice(0, 3).toUpperCase()}`;
  const team = (await w.call('v1.track.teams.create', { body: { name: `Team ${key}`, key } })) as { id: string };
  const mk = async (title: string, priority?: string) =>
    (await w.call('v1.track.issues.create', { body: { projectId: team.id, title, ...(priority ? { priority } : {}) } })) as { id: string; identifier: string };
  const a = await mk('Login breaks', 'urgent');
  const b = await mk('Export is slow', 'low');
  const c = await mk('Typo on pricing');
  return { ...w, key, team, issues: [a, b, c] };
}

describe('herramientas de Track del asistente', () => {
  it('están registradas', () => {
    for (const t of trackTools) expect(ALL_TOOLS.some((x) => x.name === t.name)).toBe(true);
  });

  it('track_issues da el total real, por status y con filtros', async () => {
    const s = await seed();
    const all = (await read('track_issues').run(s.ctx, { team: s.key })) as Listed;
    expect(all.total).toBe(3);
    expect(Object.values(all.byStatus).reduce((x, y) => x + y, 0)).toBe(3);
    const urgent = (await read('track_issues').run(s.ctx, { team: s.key, priority: 'urgent' })) as Listed;
    expect(urgent.total).toBe(1);
    expect(urgent.issues[0].title).toBe('Login breaks');
    const q = (await read('track_issues').run(s.ctx, { query: 'export' })) as Listed;
    expect(q.issues.map((i) => i.title)).toContain('Export is slow');
    expect(await read('track_issues').run(s.ctx, { team: 'nope-team' })).toMatchObject({ error: 'team_not_found' });
  });

  it('track_issue trae el detalle por identificador', async () => {
    const s = await seed();
    const one = (await read('track_issue').run(s.ctx, { issue: s.issues[0].identifier })) as { id: string; title: string; team: string };
    expect(one).toMatchObject({ id: s.issues[0].identifier, title: 'Login breaks', team: `Team ${s.key}` });
  });

  it('otro workspace no ve ni toca los issues', async () => {
    const s = await seed();
    const other = await workspace();
    const listed = (await read('track_issues').run(other.ctx, {})) as Listed;
    expect(listed.issues.some((i) => i.id === s.issues[0].identifier)).toBe(false);
    expect(await read('track_issue').run(other.ctx, { issue: s.issues[0].identifier })).toMatchObject({ error: 'not_found' });
    expect(await write('propose_track_update_issue').prepare(other.ctx, { issue: s.issues[0].identifier, priority: 'low' })).toMatchObject({ error: 'not_found' });
    expect(await write('propose_track_comment').prepare(other.ctx, { issue: s.issues[0].identifier, text: 'hi' })).toMatchObject({ error: 'not_found' });
    expect(await write('propose_track_update_issue').execute(other.ctx, { issueId: s.issues[0].id, changes: { priority: 'low' } })).toMatchObject({ ok: false });
  });

  it('propose_track_update_issue cambia solo lo pedido, después de confirmar', async () => {
    const s = await seed();
    const tool = write('propose_track_update_issue');
    const prep = (await tool.prepare(s.ctx, { issue: s.issues[1].identifier, priority: 'high', assignee: 'me', due: '2027-02-01' })) as { input: Record<string, unknown>; details: unknown[] };
    expect(prep.details).toHaveLength(3);
    const before = (await read('track_issue').run(s.ctx, { issue: s.issues[1].identifier })) as { priority: string };
    expect(before.priority).toBe('low');
    expect(await tool.execute(s.ctx, prep.input)).toMatchObject({ ok: true });
    const after = (await read('track_issue').run(s.ctx, { issue: s.issues[1].identifier })) as { priority: string; due: string; assignee: string | null };
    expect(after).toMatchObject({ priority: 'high', due: '2027-02-01' });
    expect(after.assignee).toBeTruthy();
    expect(await tool.prepare(s.ctx, { issue: s.issues[1].identifier, status: 'no such status' })).toMatchObject({ error: 'invalid_status' });
    expect(await tool.prepare(s.ctx, { issue: s.issues[1].identifier })).toMatchObject({ error: 'nothing_to_change' });
  });

  it('propose_track_comment deja el comentario y track_cycles responde', async () => {
    const s = await seed();
    const tool = write('propose_track_comment');
    const prep = (await tool.prepare(s.ctx, { issue: s.issues[2].identifier, text: 'Fixed in the next release.' })) as { input: Record<string, unknown> };
    expect(await tool.execute(s.ctx, prep.input)).toMatchObject({ ok: true });
    const one = (await read('track_issue').run(s.ctx, { issue: s.issues[2].identifier })) as { comments: Array<{ text: string }> };
    expect(one.comments.map((c) => c.text)).toContain('Fixed in the next release.');
    const cycles = (await read('track_cycles').run(s.ctx as ToolCtx, { team: s.key })) as { team: string; cycles: unknown[] };
    expect(cycles.team).toBe(`Team ${s.key}`);
    expect(Array.isArray(cycles.cycles)).toBe(true);
  });
});

describe('modelo de prueba', () => {
  it('"how many issues in X" va a track_issues', async () => {
    const { fakeAssistantStep } = await import('@/lib/assistant/fake');
    const step = (system: string) => fakeAssistantStep({ system, toolResults: [], userTexts: ['how many issues in ENG?'], userFiles: [] });
    expect(step('Apps they can use here: track, crm.')).toEqual({ tool: 'track_issues', input: { team: 'ENG' } });
    expect(step('Apps they can use here: crm.')).toEqual({ text: 'I cannot use Track in this workspace.' });
  });
});
