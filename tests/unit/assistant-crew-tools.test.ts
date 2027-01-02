import { describe, expect, it, vi } from 'vitest';
import type { ToolCtx } from '@/lib/assistant/registry';

// Las tareas las filtra la ruta de Crew (las propias y las compartidas de un repo que la persona ve); acá solo se
// prueba que la herramienta cuenta y filtra lo que la ruta devuelve, sin agregar nada.
const tasks = [
  { id: 't1', repo: 'acme/web', title: 'Fix login', status: 'running', agent: 'claude-code', mine: true, ownerName: 'Me', prUrl: '', prNumber: null, filesChanged: 0, additions: 0, deletions: 0, error: '', archivedAt: null, createdAt: '2026-12-30', finishedAt: null },
  { id: 't2', repo: 'acme/web', title: 'Add export', status: 'done', agent: 'codex', mine: false, ownerName: 'Teammate', prUrl: 'https://example.com/pr/1', prNumber: 1, filesChanged: 3, additions: 20, deletions: 4, error: '', archivedAt: null, createdAt: '2026-12-29', finishedAt: '2026-12-29' },
  { id: 't3', repo: 'acme/api', title: 'Bump deps', status: 'failed', agent: 'claude-code', mine: true, ownerName: 'Me', prUrl: '', prNumber: null, filesChanged: 0, additions: 0, deletions: 0, error: 'boom', archivedAt: null, createdAt: '2026-12-28', finishedAt: '2026-12-28' },
  { id: 't4', repo: 'acme/api', title: 'Old', status: 'done', agent: 'claude-code', mine: true, ownerName: 'Me', prUrl: '', prNumber: null, filesChanged: 0, additions: 0, deletions: 0, error: '', archivedAt: '2026-12-01', createdAt: '2026-11-28', finishedAt: '2026-11-28' },
];
vi.mock('@/lib/assistant/tools-catalog', () => ({
  runCatalog: async (_ctx: unknown, op: { id: string }) => (op.id === 'crew.tasks.list' ? { ok: true, status: 200, data: { tasks } } : { ok: false, status: 401 }),
}));

describe('crew_tasks', () => {
  const ctx = { workspaceId: 'w', personId: 'p' } as ToolCtx;
  const run = async (input: Record<string, unknown>) => {
    const { docsCrewTools } = await import('@/lib/assistant/tools-docs-crew');
    const tool = docsCrewTools.find((t) => t.name === 'crew_tasks') as { run: (c: ToolCtx, i: unknown) => Promise<unknown> };
    return (await tool.run(ctx, input)) as { total: number; byStatus: Record<string, number>; tasks: Array<{ id: string; owner: string }> };
  };

  it('cuenta por status sin las archivadas', async () => {
    const r = await run({});
    expect(r.total).toBe(3);
    expect(r.byStatus).toEqual({ running: 1, done: 1, failed: 1 });
    expect((await run({ includeArchived: true })).total).toBe(4);
  });

  it('filtra por estado, repo y las mías', async () => {
    expect((await run({ status: 'active' })).tasks.map((t) => t.id)).toEqual(['t1']);
    expect((await run({ repo: 'api' })).tasks.map((t) => t.id)).toEqual(['t3']);
    const mine = await run({ mine: true });
    expect(mine.tasks.every((t) => t.owner === 'me')).toBe(true);
  });

  it('sin Crew responde crew_not_available', async () => {
    const { docsCrewTools } = await import('@/lib/assistant/tools-docs-crew');
    const spend = docsCrewTools.find((t) => t.name === 'crew_spend') as { run: (c: ToolCtx, i: unknown) => Promise<unknown> };
    expect(await spend.run(ctx, {})).toEqual({ error: 'crew_not_available' });
  });
});
