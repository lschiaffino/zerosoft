/**
 * Más herramientas de Docs y de Crew para el asistente (docs_search y crear
 * una página siguen en tools.ts).
 *
 * Docs: las páginas de un nivel del árbol, los teamspaces, leer una página
 * (en Markdown) con sus comentarios, y, con confirmación, agregar contenido al
 * final de una página o comentar. Crew: las tareas de los agentes con su
 * estado, los repos y lo gastado en el mes.
 *
 * Todo pasa por las operaciones del catálogo (las rutas de Docs y Crew como la
 * persona): una página privada de otro o una tarea de Crew no compartida no
 * existen para el asistente, igual que en la app.
 */
import { z } from 'zod';
import { getOperation, type Operation } from '../mcp/catalog';
import { readTool, writeTool, type AssistantTool, type ToolCtx } from './registry';
import { runCatalog } from './tools-catalog';
import type { InvokeResult } from '../mcp/invoke';

/** Lo que devuelve una operación del catálogo: data solo viene cuando la operación corrió. */
type OpResult = { ok: boolean; status: number; data?: unknown; error?: string; message?: string; truncated?: boolean; page?: InvokeResult['page'] };

async function op(ctx: ToolCtx, id: string, args: Record<string, unknown>, confirm = false): Promise<OpResult> {
  const operation = getOperation(id) as Operation | null;
  if (!operation) return { ok: false as const, status: 500, data: undefined as unknown };
  return runCatalog(ctx, operation, args, confirm ? { confirm: true } : {});
}

type PageRow = { id: string; title?: string; icon?: string | null; parent_id?: string | null; parentId?: string | null; updated_at?: string; updatedAt?: string; has_children?: number | boolean; childCount?: number };
const pageOut = (p: PageRow) => ({ id: p.id, title: p.title || 'Untitled', icon: p.icon ?? null, updatedAt: p.updatedAt ?? p.updated_at ?? null, href: `/app/docs/${p.id}` });

const MAX_MD = 12_000;

/** La página por id, solo si la persona la ve. */
async function pageOf(ctx: ToolCtx, id: string) {
  const r = await op(ctx, 'v1.docs.pages.get', { path: { id } });
  if (!r.ok) return null;
  return (r.data as { data?: { id: string; title: string; markdown?: string; updatedAt?: string; access?: string } }).data ?? null;
}

type CrewTask = { id: string; repo: string; title: string; status: string; agent: string; mine: boolean; ownerName: string; prUrl: string; prNumber: number | null; filesChanged: number; additions: number; deletions: number; error: string; archivedAt: string | null; createdAt: string; finishedAt: string | null };

export const docsCrewTools: AssistantTool[] = [
  readTool({
    name: 'docs_pages',
    app: 'docs',
    description: 'Docs pages I can see at one level of the tree: the top level, or the sub-pages of a page (parent = page id). Use docs_search to find a page by words.',
    input: z.object({ parent: z.string().trim().min(1).max(64).optional(), offset: z.number().int().min(0).max(5000).optional() }),
    run: async (ctx, { parent, offset }) => {
      const r = await op(ctx, 'docs.pages.list', { query: { ...(parent ? { parent } : {}), limit: '50', ...(offset ? { offset: String(offset) } : {}) } });
      if (!r.ok) return { error: r.status === 404 ? 'not_found' : 'error' };
      const d = r.data as { rows?: PageRow[]; nextOffset?: number | null };
      return { pages: (d.rows ?? []).map(pageOut), nextOffset: d.nextOffset ?? null };
    },
  }),
  readTool({
    name: 'docs_teamspaces',
    app: 'docs',
    description: 'Docs teamspaces I belong to or can see.',
    input: z.object({}),
    run: async (ctx) => {
      const r = await op(ctx, 'docs.teamspaces.list', {});
      if (!r.ok) return { error: 'error' };
      const rows = ((r.data as { rows?: Array<Record<string, unknown>> }).rows ?? []).slice(0, 50);
      return { teamspaces: rows.map((t) => ({ id: t.id, name: t.name, icon: t.icon ?? null, members: t.member_count ?? t.members ?? undefined })) };
    },
  }),
  readTool({
    name: 'docs_page',
    app: 'docs',
    description: 'Read one Docs page I can see, by id: its content in Markdown (long pages are cut) and its comments.',
    input: z.object({ id: z.string().trim().min(1).max(64) }),
    run: async (ctx, { id }) => {
      const page = await pageOf(ctx, id);
      if (!page) return { error: 'not_found' };
      const c = await op(ctx, 'docs.pages.comments.list', { path: { id } });
      const rows = c.ok ? (((c.data as { rows?: unknown[]; comments?: unknown[] }).rows ?? (c.data as { comments?: unknown[] }).comments ?? []) as Array<Record<string, unknown>>) : [];
      const md = page.markdown ?? '';
      return {
        id: page.id,
        title: page.title || 'Untitled',
        updatedAt: page.updatedAt ?? null,
        markdown: md.slice(0, MAX_MD),
        ...(md.length > MAX_MD ? { truncated: true } : {}),
        comments: rows.slice(-20).map((x) => ({ by: x.user_name ?? x.author_name ?? null, at: x.created_at ?? null, text: String(x.body ?? '').slice(0, 500), resolved: !!x.resolved_at })),
        href: `/app/docs/${page.id}`,
      };
    },
  }),
  writeTool({
    name: 'propose_docs_append',
    app: 'docs',
    description: 'Prepare adding Markdown content at the end of a Docs page I can edit (by id). Nothing already on the page changes. The person confirms first.',
    input: z.object({ id: z.string().trim().min(1).max(64), markdown: z.string().trim().min(1).max(40_000) }),
    prepare: async (ctx, input) => {
      const page = await pageOf(ctx, input.id);
      if (!page) return { error: 'not_found' };
      return {
        summary: `Add to the end of "${page.title || 'Untitled'}"`,
        details: [{ label: 'Content', after: input.markdown.slice(0, 300) }],
        input: { id: page.id, markdown: input.markdown },
      };
    },
    execute: async (ctx, input) => {
      const r = await op(ctx, 'v1.docs.pages.blocks.create', { path: { id: String(input.id) }, body: { markdown: String(input.markdown) } }, true);
      if (!r.ok) return { ok: false, error: (r as { error?: string }).error ?? `status_${r.status}` };
      return { ok: true, message: 'Content added.', href: `/app/docs/${String(input.id)}` };
    },
  }),
  writeTool({
    name: 'propose_docs_comment',
    app: 'docs',
    description: 'Prepare a comment on a Docs page I can see (by id). The person confirms first.',
    input: z.object({ id: z.string().trim().min(1).max(64), text: z.string().trim().min(1).max(5000) }),
    prepare: async (ctx, input) => {
      const page = await pageOf(ctx, input.id);
      if (!page) return { error: 'not_found' };
      return {
        summary: `Comment on "${page.title || 'Untitled'}"`,
        details: [{ label: 'Comment', after: input.text.slice(0, 300) }],
        input: { id: page.id, text: input.text },
      };
    },
    execute: async (ctx, input) => {
      const r = await op(ctx, 'docs.pages.comments.create', { path: { id: String(input.id) }, body: { body: String(input.text) } }, true);
      if (!r.ok) return { ok: false, error: (r as { error?: string }).error ?? `status_${r.status}` };
      return { ok: true, message: 'Comment added.', href: `/app/docs/${String(input.id)}` };
    },
  }),
  readTool({
    name: 'crew_tasks',
    app: 'crew',
    description:
      'Crew agent tasks I can see (mine and the ones shared in the workspace): exact totals per status (queued, starting, running, done, failed, canceled) and up to 30 tasks with repo, agent, owner, pull request and diff size. Filter by status, repo or only mine. Archived tasks are left out unless includeArchived.',
    input: z.object({
      status: z.enum(['queued', 'starting', 'running', 'done', 'failed', 'canceled', 'active']).optional(),
      repo: z.string().trim().max(141).optional(),
      mine: z.boolean().optional(),
      includeArchived: z.boolean().optional(),
    }),
    run: async (ctx, f) => {
      const r = await op(ctx, 'crew.tasks.list', {});
      if (!r.ok) return { error: r.status === 401 || r.status === 403 || (r as { error?: string }).error === 'coming_soon' ? 'crew_not_available' : 'error' };
      let tasks = ((r.data as { tasks?: CrewTask[] }).tasks ?? []).filter((t) => f.includeArchived || !t.archivedAt);
      if (f.repo) tasks = tasks.filter((t) => t.repo.toLowerCase().includes(f.repo!.toLowerCase()));
      if (f.mine) tasks = tasks.filter((t) => t.mine);
      const byStatus: Record<string, number> = {};
      for (const t of tasks) byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
      if (f.status) tasks = tasks.filter((t) => (f.status === 'active' ? ['queued', 'starting', 'running'].includes(t.status) : t.status === f.status));
      return {
        total: tasks.length,
        byStatus,
        tasks: tasks.slice(0, 30).map((t) => ({
          id: t.id,
          title: t.title,
          repo: t.repo,
          status: t.status,
          agent: t.agent,
          owner: t.mine ? 'me' : t.ownerName,
          pr: t.prUrl ? { number: t.prNumber, url: t.prUrl } : null,
          diff: t.filesChanged ? { files: t.filesChanged, additions: t.additions, deletions: t.deletions } : null,
          error: t.error ? t.error.slice(0, 200) : undefined,
          createdAt: t.createdAt,
          finishedAt: t.finishedAt,
          href: `/app/crew?task=${t.id}`,
        })),
      };
    },
  }),
  readTool({
    name: 'crew_repos',
    app: 'crew',
    description: 'GitHub repos Crew can work on in this workspace.',
    input: z.object({}),
    run: async (ctx) => {
      const r = await op(ctx, 'crew.repos.list', {});
      if (!r.ok) return { error: r.status === 401 || r.status === 403 || (r as { error?: string }).error === 'coming_soon' ? 'crew_not_available' : 'error' };
      const d = r.data as { repos?: Array<Record<string, unknown> | string> };
      return { repos: (d.repos ?? []).slice(0, 100).map((x) => (typeof x === 'string' ? x : (x.fullName ?? x.full_name ?? x.name ?? x.repo))) };
    },
  }),
  readTool({
    name: 'crew_spend',
    app: 'crew',
    description: "What Crew agents spent this month in the workspace (UTC), and the monthly limit if there is one.",
    input: z.object({}),
    run: async (ctx) => {
      const r = await op(ctx, 'crew.spend.list', {});
      if (!r.ok) return { error: r.status === 401 || r.status === 403 || (r as { error?: string }).error === 'coming_soon' ? 'crew_not_available' : 'error' };
      return (r.data as { spend?: unknown }).spend ?? r.data;
    },
  }),
];
