import { describe, expect, it, vi } from 'vitest';
import { upsertUser } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { toolCtx, type ReadTool, type WriteTool } from '@/lib/assistant/registry';
import { runCatalog } from '@/lib/assistant/tools-catalog';
import { docsCrewTools } from '@/lib/assistant/tools-docs-crew';
import { ALL_TOOLS } from '@/lib/assistant/tools';
import { getOperation, type Operation } from '@/lib/mcp/catalog';

vi.mock('next-auth', async (orig) => ({ ...(await orig<object>()), getServerSession: async () => null }));
process.env.NEXTAUTH_URL = 'https://zerosoft.test';
process.env.RATE_LIMIT_DISABLED = 'true';

const uid = () => Math.random().toString(36).slice(2, 8);
const read = (name: string) => docsCrewTools.find((t) => t.name === name) as ReadTool;
const write = (name: string) => docsCrewTools.find((t) => t.name === name) as WriteTool;

async function workspace() {
  const id = `ad-${uid()}`;
  const u = await upsertUser({ id, email: `${id}@example.com`, name: id, image: null });
  const ctx = toolCtx({ ...u, role: 'owner', apps: '*' } as SessionUser, 'en');
  const call = async (op: string, args: Record<string, unknown>) => {
    const r = (await runCatalog(ctx, getOperation(op) as Operation, args, { confirm: true })) as { ok: boolean; data?: unknown };
    if (!r.ok) throw new Error(`${op}: ${JSON.stringify(r)}`);
    return r.data;
  };
  return { ctx, call };
}

describe('herramientas de Docs y Crew del asistente', () => {
  it('están registradas', () => {
    for (const t of docsCrewTools) expect(ALL_TOOLS.some((x) => x.name === t.name)).toBe(true);
  });

  it('lista y lee una página, agrega al final y comenta con confirmación', async () => {
    const w = await workspace();
    const page = ((await w.call('v1.docs.pages.create', { body: { title: 'Roadmap', markdown: 'First line.' } })) as { data: { id: string } }).data;
    const listed = (await read('docs_pages').run(w.ctx, {})) as { pages: Array<{ id: string; title: string }> };
    expect(listed.pages.some((p) => p.id === page.id && p.title === 'Roadmap')).toBe(true);
    const before = (await read('docs_page').run(w.ctx, { id: page.id })) as { title: string; markdown: string };
    expect(before.title).toBe('Roadmap');
    expect(before.markdown).toContain('First line.');

    const add = (await write('propose_docs_append').prepare(w.ctx, { id: page.id, markdown: 'Second line.' })) as { input: Record<string, unknown> };
    expect(((await read('docs_page').run(w.ctx, { id: page.id })) as { markdown: string }).markdown).not.toContain('Second line.');
    expect(await write('propose_docs_append').execute(w.ctx, add.input)).toMatchObject({ ok: true });
    const after = (await read('docs_page').run(w.ctx, { id: page.id })) as { markdown: string };
    expect(after.markdown).toContain('First line.');
    expect(after.markdown).toContain('Second line.');

    const c = (await write('propose_docs_comment').prepare(w.ctx, { id: page.id, text: 'Looks good.' })) as { input: Record<string, unknown> };
    expect(await write('propose_docs_comment').execute(w.ctx, c.input)).toMatchObject({ ok: true });
    const withComment = (await read('docs_page').run(w.ctx, { id: page.id })) as { comments: Array<{ text: string }> };
    expect(withComment.comments.map((x) => x.text)).toContain('Looks good.');
  });

  it('otro workspace no ve ni toca la página', async () => {
    const w = await workspace();
    const page = ((await w.call('v1.docs.pages.create', { body: { title: 'Private plan' } })) as { data: { id: string } }).data;
    const other = await workspace();
    expect(await read('docs_page').run(other.ctx, { id: page.id })).toMatchObject({ error: 'not_found' });
    const listed = (await read('docs_pages').run(other.ctx, {})) as { pages: Array<{ id: string }> };
    expect(listed.pages.some((p) => p.id === page.id)).toBe(false);
    expect(await write('propose_docs_append').prepare(other.ctx, { id: page.id, markdown: 'x' })).toMatchObject({ error: 'not_found' });
    expect(await write('propose_docs_comment').prepare(other.ctx, { id: page.id, text: 'x' })).toMatchObject({ error: 'not_found' });
    expect(await write('propose_docs_append').execute(other.ctx, { id: page.id, markdown: 'x' })).toMatchObject({ ok: false });
  });

  it('crew_tasks sin acceso a Crew lo dice en vez de inventar', async () => {
    const w = await workspace();
    const r = (await read('crew_tasks').run(w.ctx, {})) as { error?: string; total?: number };
    // La persona de prueba no tiene Crew (está en Próximamente): el catálogo responde coming_soon y la herramienta no cuenta nada.
    expect(r).toEqual({ error: 'crew_not_available' });
  });
});
