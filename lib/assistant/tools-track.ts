/**
 * Más herramientas de Track para el asistente (las primeras, track_teams,
 * track_projects y crear un issue, siguen en tools.ts). Lectura: issues con
 * filtros y totales reales, un issue con sus sub-issues y comentarios, y los
 * cycles de un team. Escritura (con confirmación): cambiar status, prioridad,
 * responsable, fecha o título de un issue, y comentar.
 *
 * Todo con las mismas funciones y el mismo alcance que la app y la API
 * (/api/track/issues, /api/track/issues/{id}): los teams privados que la
 * persona no integra no existen para el asistente, y el responsable tiene que
 * ser alguien que ve el team.
 */
import { z } from 'zod';
import type { SessionUser } from '../session';
import {
  createIssueComment,
  getAccessibleIssue,
  listAllIssues,
  listCyclesWithProgress,
  listIssueChildren,
  listIssueComments,
  listProjectMembers,
  listProjects,
  listStatuses,
  resolveIssueRef,
  updateIssue,
  type ListAllIssuesOptions,
  type TrackIssueWithStatus,
} from '../track-data';
import { listPlans } from '../track-plans';
import { claimTriage, validateIssueRefs } from '../track-bulk';
import { descriptionText } from '../track-view-export';
import { readTool, writeTool, type AssistantTool, type ToolCtx } from './registry';

const teamOf = (user: SessionUser) => user.team?.id ?? null;
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
function byName<T>(rows: T[], name: string, get: (r: T) => string): T | undefined {
  const n = norm(name);
  return rows.find((r) => norm(get(r)) === n) ?? rows.find((r) => norm(get(r)).includes(n));
}

const PRIORITIES = ['none', 'urgent', 'high', 'medium', 'low'] as const;
const CATEGORIES = ['backlog', 'todo', 'in_progress', 'done', 'cancelled'] as const;

function labelNames(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as Array<{ name?: string }>;
    return Array.isArray(parsed) ? parsed.map((l) => l.name ?? '').filter(Boolean) : [];
  } catch {
    return [];
  }
}

function issueRow(i: TrackIssueWithStatus) {
  return {
    id: i.identifier,
    title: i.title,
    status: i.status_name,
    statusCategory: i.status_category,
    priority: i.priority,
    assignee: i.assignee_name,
    project: i.plan_name ?? null,
    cycle: i.cycle_name,
    due: i.due_date,
    labels: labelNames(i.labels),
    subIssues: i.child_count ? `${i.child_done ?? 0}/${i.child_count}` : undefined,
    updatedAt: i.updated_at,
    href: `/app/track/issue/${i.identifier}`,
  };
}

async function teamsOf(ctx: ToolCtx) {
  return (await listProjects(teamOf(ctx.user), ctx.workspaceId)).rows;
}

/** Un issue por identificador (WEB-12) o id, solo si la persona ve su team. */
async function findIssue(ctx: ToolCtx, ref: string) {
  const id = await resolveIssueRef(ref.trim(), teamOf(ctx.user), ctx.workspaceId);
  if (!id) return null;
  return getAccessibleIssue(id, teamOf(ctx.user), ctx.workspaceId);
}

/** Miembro que ve el team, por nombre o email; "me" es quien pide. */
async function memberFor(ctx: ToolCtx, projectId: string, who: string) {
  const members = await listProjectMembers(projectId, ctx.workspaceId);
  if (/^(me|yo|eu|mí|mi)$/i.test(who.trim())) return members.find((m) => m.id === ctx.personId) ?? null;
  return byName(members, who, (m) => m.name || m.email) ?? members.find((m) => norm(m.email) === norm(who)) ?? null;
}

export const trackTools: AssistantTool[] = [
  readTool({
    name: 'track_issues',
    app: 'track',
    description:
      'Count and list Track issues I can see, with filters: team (name or key), project, assignee ("me" or a name), status name or category (backlog, todo, in_progress, done, cancelled), priority, text, due before/after (YYYY-MM-DD), and mine (assigned, created, subscribed). Returns the exact total, the totals per status and up to 30 issues. Completed and cancelled issues are left out unless you ask for them by status, category or includeCompleted. Use this for any "how many issues…" question: never estimate.',
    input: z.object({
      team: z.string().trim().max(100).optional(),
      project: z.string().trim().max(200).optional(),
      assignee: z.string().trim().max(120).optional(),
      status: z.string().trim().max(60).optional(),
      category: z.enum(CATEGORIES).optional(),
      priority: z.enum(PRIORITIES).optional(),
      query: z.string().trim().max(200).optional(),
      dueBefore: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      dueAfter: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      mine: z.enum(['assigned', 'created', 'subscribed']).optional(),
      includeCompleted: z.boolean().optional(),
      page: z.number().int().min(1).max(50).optional(),
    }),
    run: async (ctx, input) => {
      const teams = await teamsOf(ctx);
      const opts: ListAllIssuesOptions = { pageSize: 30, page: input.page ?? 1, groupBy: 'status', sort: 'updated' };
      let inTeams = teams;
      if (input.team) {
        const team = byName(teams, input.team, (t) => t.name) ?? teams.find((t) => norm(t.slug) === norm(input.team!));
        if (!team) return { error: 'team_not_found', hint: { teams: teams.map((t) => t.name) } };
        opts.projectId = team.id;
        opts.subTeams = true;
        inTeams = [team];
      }
      if (input.project) {
        const plans = await listPlans({ teamId: teamOf(ctx.user), ownerId: ctx.workspaceId }, { q: input.project });
        const plan = byName(plans, input.project, (p) => p.name) ?? (plans.length === 1 ? plans[0] : undefined);
        if (!plan) return { error: 'project_not_found', hint: { projects: plans.slice(0, 10).map((p) => p.name) } };
        opts.planId = plan.id;
      }
      if (input.status || input.category) {
        const statuses = (await Promise.all(inTeams.map((t) => listStatuses(t.id)))).flat();
        const hits = statuses.filter((s) => (input.category ? s.category === input.category : true) && (input.status ? norm(s.name) === norm(input.status) || norm(s.name).includes(norm(input.status)) : true));
        if (!hits.length) return { error: 'status_not_found', hint: { statuses: [...new Set(statuses.map((s) => s.name))] } };
        opts.statusId = hits.map((s) => s.id);
        opts.completed = 'all';
      } else if (!input.includeCompleted) {
        opts.completed = 'none';
      } else {
        opts.completed = 'all';
      }
      if (input.priority) opts.priority = input.priority;
      if (input.query) opts.q = input.query;
      if (input.dueBefore) opts.dueBefore = input.dueBefore;
      if (input.dueAfter) opts.dueAfter = input.dueAfter;
      if (input.mine) opts.mine = { userId: ctx.personId, tab: input.mine };
      if (input.assignee) {
        if (/^(me|yo|eu)$/i.test(input.assignee)) opts.assigneeId = ctx.personId;
        else {
          const all = (await Promise.all(inTeams.map((t) => listProjectMembers(t.id, ctx.workspaceId)))).flat();
          const m = byName(all, input.assignee, (x) => x.name || x.email);
          if (!m) return { error: 'assignee_not_found' };
          opts.assigneeId = m.id;
        }
      }
      const res = await listAllIssues(teamOf(ctx.user), ctx.workspaceId, opts);
      const statusNames = new Map<string, string>();
      for (const r of res.rows) if (r.status_id && r.status_name) statusNames.set(r.status_id, r.status_name);
      if (res.groupCounts && Object.keys(res.groupCounts).some((k) => k && !statusNames.has(k))) {
        for (const s of (await Promise.all(inTeams.map((t) => listStatuses(t.id)))).flat()) statusNames.set(s.id, s.name);
      }
      const byStatus: Record<string, number> = {};
      for (const [k, n] of Object.entries(res.groupCounts ?? {})) {
        const name = statusNames.get(k) ?? (k ? 'Other' : 'No status');
        byStatus[name] = (byStatus[name] ?? 0) + n;
      }
      return {
        total: res.total,
        byStatus,
        page: opts.page,
        hasMore: (opts.page ?? 1) * 30 < res.total,
        issues: res.rows.map(issueRow),
      };
    },
  }),
  readTool({
    name: 'track_issue',
    app: 'track',
    description: 'One Track issue by its id (like WEB-12): status, priority, assignee, team, project, cycle, dates, labels, description, sub-issues and the latest comments.',
    input: z.object({ issue: z.string().trim().min(1).max(40) }),
    run: async (ctx, { issue }) => {
      const found = await findIssue(ctx, issue);
      if (!found) return { error: 'not_found' };
      const { issue: i, project } = found;
      const [children, comments] = await Promise.all([listIssueChildren(i.id), listIssueComments(i.id)]);
      return {
        ...issueRow(i),
        team: project.name,
        start: i.start_date,
        estimate: i.estimate,
        parent: i.parent_identifier ? { id: i.parent_identifier, title: i.parent_title } : null,
        createdAt: i.created_at,
        description: descriptionText(i.description).slice(0, 2000),
        subIssues: children.slice(0, 30).map((c) => ({ id: c.identifier, title: c.title, status: c.status_name, assignee: c.assignee_name })),
        comments: comments.slice(-8).map((c) => ({ by: c.user_name, at: c.created_at, text: String(c.body ?? '').slice(0, 500) })),
      };
    },
  }),
  readTool({
    name: 'track_cycles',
    app: 'track',
    description: 'Cycles (sprints) of a Track team with dates and progress (issues done of total). Team by name or key.',
    input: z.object({ team: z.string().trim().min(1).max(100) }),
    run: async (ctx, { team }) => {
      const teams = await teamsOf(ctx);
      const t = byName(teams, team, (x) => x.name) ?? teams.find((x) => norm(x.slug) === norm(team));
      if (!t) return { error: 'team_not_found', hint: { teams: teams.map((x) => x.name) } };
      const cycles = await listCyclesWithProgress(t.id);
      return {
        team: t.name,
        cycles: cycles.slice(-12).map((c) => ({ name: c.name, startsAt: c.start_at, endsAt: c.end_at, completedAt: c.completed_at ?? null, done: c.done, total: c.total })),
      };
    },
  }),
  writeTool({
    name: 'propose_track_update_issue',
    app: 'track',
    description:
      'Prepare changes to a Track issue I can see (by id like WEB-12): status (by name), priority, assignee ("me", a member name, or "none"), due date (YYYY-MM-DD, or "none"), title. Only what is passed changes. The person confirms first.',
    input: z.object({
      issue: z.string().trim().min(1).max(40),
      status: z.string().trim().max(60).optional(),
      priority: z.enum(PRIORITIES).optional(),
      assignee: z.string().trim().max(120).optional(),
      due: z.string().trim().regex(/^(\d{4}-\d{2}-\d{2}|none)$/).optional(),
      title: z.string().trim().min(1).max(250).optional(),
    }),
    prepare: async (ctx, input) => {
      const found = await findIssue(ctx, input.issue);
      if (!found) return { error: 'not_found' };
      const { issue: i, project } = found;
      const changes: Record<string, unknown> = {};
      const details: Array<{ label: string; before?: string; after: string }> = [];
      if (input.status) {
        const statuses = await listStatuses(project.id);
        const s = byName(statuses, input.status, (x) => x.name);
        if (!s) return { error: 'invalid_status', hint: { statuses: statuses.map((x) => x.name) } };
        changes.statusId = s.id;
        details.push({ label: 'Status', before: i.status_name ?? '—', after: s.name });
      }
      if (input.priority) {
        changes.priority = input.priority;
        details.push({ label: 'Priority', before: i.priority, after: input.priority });
      }
      if (input.assignee) {
        if (/^(none|nadie|unassigned)$/i.test(input.assignee)) {
          changes.assigneeId = null;
          details.push({ label: 'Assignee', before: i.assignee_name ?? '—', after: '—' });
        } else {
          const m = await memberFor(ctx, project.id, input.assignee);
          if (!m) return { error: 'assignee_not_found' };
          changes.assigneeId = m.id;
          details.push({ label: 'Assignee', before: i.assignee_name ?? '—', after: m.name || m.email });
        }
      }
      if (input.due) {
        changes.dueDate = input.due === 'none' ? null : input.due;
        details.push({ label: 'Due', before: i.due_date ?? '—', after: input.due === 'none' ? '—' : input.due });
      }
      if (input.title) {
        changes.title = input.title;
        details.push({ label: 'Title', before: i.title, after: input.title });
      }
      if (!details.length) return { error: 'nothing_to_change' };
      return { summary: `Update ${i.identifier}`, details, input: { issueId: i.id, identifier: i.identifier, changes } };
    },
    execute: async (ctx, input) => {
      const found = await getAccessibleIssue(String(input.issueId), teamOf(ctx.user), ctx.workspaceId);
      if (!found) return { ok: false, error: 'not_found' };
      const changes = (input.changes ?? {}) as Record<string, string | null>;
      const invalid = await validateIssueRefs(found.project, changes, { ownerId: ctx.workspaceId, issueId: found.issue.id });
      if (invalid) return { ok: false, error: invalid };
      if (found.issue.triage && (changes.statusId !== undefined || changes.assigneeId !== undefined)) await claimTriage(found.issue.id);
      const updated = await updateIssue(found.issue.id, changes as Parameters<typeof updateIssue>[1], ctx.personId);
      if (!updated) return { ok: false, error: 'not_found' };
      return { ok: true, message: `${updated.identifier} updated.`, href: `/app/track/issue/${updated.identifier}` };
    },
  }),
  writeTool({
    name: 'propose_track_comment',
    app: 'track',
    description: 'Prepare a comment on a Track issue I can see (by id like WEB-12). The person confirms first.',
    input: z.object({ issue: z.string().trim().min(1).max(40), text: z.string().trim().min(1).max(8000) }),
    prepare: async (ctx, input) => {
      const found = await findIssue(ctx, input.issue);
      if (!found) return { error: 'not_found' };
      return {
        summary: `Comment on ${found.issue.identifier}`,
        details: [
          { label: 'Issue', after: `${found.issue.identifier} ${found.issue.title}` },
          { label: 'Comment', after: input.text.slice(0, 300) },
        ],
        input: { issueId: found.issue.id, text: input.text },
      };
    },
    execute: async (ctx, input) => {
      const found = await getAccessibleIssue(String(input.issueId), teamOf(ctx.user), ctx.workspaceId);
      if (!found) return { ok: false, error: 'not_found' };
      await createIssueComment(found.issue.id, ctx.personId, { body: String(input.text) });
      return { ok: true, message: 'Comment added.', href: `/app/track/issue/${found.issue.identifier}` };
    },
  }),
];
