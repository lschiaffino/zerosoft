/**
 * Track — import de un workspace entero de Linear por su API GraphQL, con la
 * API key personal que pega quien importa (cifrada en el job con
 * lib/secret-box y borrada al terminar de leer; nunca se loguea).
 *
 * Lee por fases, cada una paginada sobre las conexiones raíz del schema
 * público de Linear (los campos están revisados contra su schema.graphql en
 * tests/unit/track-linear-import.test.ts):
 *
 *   viewer → users → teams (con sus workflow states) → labels → plantillas de
 *   issue con sus sub-issues (lib/track-linear-templates) → projects
 *   (con milestones y updates) → dependencias entre projects → cycles → issues → comments → attachments →
 *   issueRelations → customViews (vistas guardadas, lib/track-linear-views)
 *
 * Cada fase deja items normalizados en import_job_items; el writer
 * (lib/track-import.ts) los procesa en ese orden, así cuando llega un issue
 * ya existen su team, estados, project y cycle, y cuando llegan comentarios,
 * adjuntos y relaciones ya existen todos los issues.
 *
 * Ids externos: el team por su nombre y el issue por su identificador
 * (ENG-12), igual que el CSV de Linear, así CSV y API no se duplican; además
 * el uuid del issue, para seguirlo si cambió de team entre dos corridas.
 */
import { ImportError, ImportRetryError, sourceBase } from './import-jobs';
import {
  clip,
  finishIssue,
  linearStateCategory,
  normalizeDate,
  normalizeDay,
  normalizeEstimate,
  normalizePriority,
  safeImportColor,
  type ImportStatusCategory,
  type NormalizedIssue,
} from './track-import-map';
import type { FetchStepResult } from './track-import-sources';
import { fakeLinearGraphql, fakeLinearUpload, isLinearFakeToken, linearFakeAllowed } from './track-linear-fake';
import { MAX_UPLOAD_SIZE } from './uploads';
import { linearCustomViewToItem } from './track-linear-views';
import { linearTemplateToItem } from './track-linear-templates';

// ---------- Queries (solo campos del schema público de Linear) ----------

const PAGE = 'pageInfo { hasNextPage endCursor }';
const PERSON = '{ email name displayName }';

export const LINEAR_QUERIES = {
  viewer: `query Viewer { viewer { id email name } organization { name urlKey } }`,
  users: `query Users($after: String) {
  users(first: 100, after: $after, includeDisabled: true) { ${PAGE} nodes { id name displayName email active guest } }
}`,
  teams: `query Teams($after: String) {
  teams(first: 25, after: $after) {
    ${PAGE}
    nodes {
      id key name description color private triageEnabled
      states(first: 100) { nodes { id name type color position } }
      members(first: 100) { nodes { email } }
    }
  }
}`,
  projects: `query Projects($after: String) {
  projects(first: 20, after: $after, includeArchived: false) {
    ${PAGE}
    nodes {
      id name description content icon color priority startDate targetDate createdAt updatedAt
      status { type name }
      lead ${PERSON}
      members(first: 50) { nodes ${PERSON} }
      teams(first: 20) { nodes { key name } }
      projectMilestones(first: 50) { nodes { id name description targetDate sortOrder } }
      projectUpdates(first: 50) { nodes { id body health createdAt user ${PERSON} } }
    }
  }
}`,
  projectRelations: `query ProjectRelations($after: String) {
  projectRelations(first: 100, after: $after) {
    ${PAGE}
    nodes { id type anchorType relatedAnchorType createdAt project { id } relatedProject { id } projectMilestone { id } relatedProjectMilestone { id } }
  }
}`,
  initiatives: `query Initiatives($after: String) {
  initiatives(first: 50, after: $after) {
    ${PAGE}
    nodes { id name description content icon status targetDate updatedAt owner ${PERSON} projects(first: 50) { nodes { id } } }
  }
}`,
  documents: `query Documents($after: String) {
  documents(first: 50, after: $after) { ${PAGE} nodes { id title content icon createdAt updatedAt project { id } initiative { id } } }
}`,
  cycles: `query Cycles($after: String) {
  cycles(first: 100, after: $after, includeArchived: true) { ${PAGE} nodes { id number name startsAt endsAt team { key name } } }
}`,
  issues: `query Issues($after: String) {
  issues(first: 50, after: $after, includeArchived: true, orderBy: createdAt) {
    ${PAGE}
    nodes {
      id identifier title description priority estimate createdAt updatedAt dueDate archivedAt
      state { id name type color position }
      team { key name }
      project { id name }
      projectMilestone { id name }
      cycle { id number name startsAt endsAt }
      assignee ${PERSON}
      creator ${PERSON}
      parent { id identifier }
      labels(first: 20) { nodes { name color } }
    }
  }
}`,
  comments: `query Comments($after: String) {
  comments(first: 100, after: $after, includeArchived: true, orderBy: createdAt) {
    ${PAGE}
    nodes { id body createdAt updatedAt user ${PERSON} externalUser { name } issue { id identifier } parent { id } }
  }
}`,
  attachments: `query Attachments($after: String) {
  attachments(first: 100, after: $after) { ${PAGE} nodes { id title subtitle url sourceType createdAt issue { id identifier } } }
}`,
  relations: `query Relations($after: String) {
  issueRelations(first: 100, after: $after) { ${PAGE} nodes { id type issue { id identifier } relatedIssue { id identifier } } }
}`,
  labels: `query Labels($after: String) {
  issueLabels(first: 100, after: $after) { ${PAGE} nodes { id name color isGroup team { key name } } }
}`,
  // Plantillas: Query.templates es una lista (sin paginar); solo se importan las de issue.
  templates: `query Templates { templates { id name type description templateData updatedAt team { key name } } }`,
  views: `query Views($after: String) {
  customViews(first: 50, after: $after) {
    ${PAGE}
    nodes {
      id name modelName shared filterData updatedAt
      team { key name }
      owner ${PERSON}
      viewPreferencesValues { layout issueGrouping issueSubGrouping viewOrdering showSubIssues showCompletedIssues }
    }
  }
}`,
} as const;

export type LinearPhase = keyof typeof LINEAR_QUERIES;
export const LINEAR_PHASES: LinearPhase[] = ['viewer', 'users', 'teams', 'labels', 'templates', 'projects', 'projectRelations', 'initiatives', 'documents', 'cycles', 'issues', 'comments', 'attachments', 'relations', 'views'];
const ROOT_FIELD: Record<Exclude<LinearPhase, 'viewer' | 'templates'>, string> = {
  users: 'users',
  teams: 'teams',
  projects: 'projects',
  projectRelations: 'projectRelations',
  initiatives: 'initiatives',
  documents: 'documents',
  cycles: 'cycles',
  issues: 'issues',
  comments: 'comments',
  attachments: 'attachments',
  relations: 'issueRelations',
  labels: 'issueLabels',
  views: 'customViews',
};

// ---------- Items normalizados ----------

export interface ImportPerson {
  email?: string | null;
  name?: string | null;
}

export interface LinearTeamItem {
  extId: string;
  /** Id de Linear (las vistas guardadas lo usan en sus filtros). */
  linearId?: string;
  key: string;
  name: string;
  description: string;
  color: string | null;
  private: boolean;
  triageEnabled: boolean;
  /** Emails de sus miembros (un team privado solo queda visible para ellos). */
  memberEmails: string[];
  states: Array<{ name: string; category: ImportStatusCategory; color: string | null; position: number; triage: boolean; linearId?: string }>;
}

export type PlanStatus = 'backlog' | 'planned' | 'in_progress' | 'paused' | 'completed' | 'canceled';
export type PlanHealth = 'on_track' | 'at_risk' | 'off_track';

export interface LinearPlanItem {
  extId: string;
  name: string;
  summary: string;
  description: string;
  icon: string | null;
  color: string | null;
  status: PlanStatus;
  /** Nombre del estado de project en Linear (sus estados son personalizables): se mapea a un estado propio. */
  statusName?: string;
  priority: 'none' | 'urgent' | 'high' | 'medium' | 'low';
  startDate: string | null;
  targetDate: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  lead: ImportPerson | null;
  members: ImportPerson[];
  teamExtIds: string[];
  milestones: Array<{ extId: string; name: string; description: string; targetDate: string | null }>;
  updates: Array<{ extId: string; health: PlanHealth; body: string; createdAt: string | null; user: ImportPerson | null }>;
}

export type InitiativeStatus = 'proposed' | 'planned' | 'active' | 'completed' | 'canceled';

export interface LinearInitiativeItem {
  extId: string;
  name: string;
  description: string;
  icon: string | null;
  status: InitiativeStatus;
  targetDate: string | null;
  updatedAt: string | null;
  owner: ImportPerson | null;
  planExtIds: string[];
}

/** Documento de Linear: página de Docs del workspace, en los documentos de su project o iniciativa. */
export interface LinearDocumentItem {
  extId: string;
  title: string;
  markdown: string;
  icon: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  planExtId: string | null;
  initiativeExtId?: string | null;
}

export interface LinearCycleItem {
  /** Id de Linear (filtros de las vistas guardadas). */
  linearId?: string;
  teamExtId: string;
  extId: string;
  name: string;
  startAt: string;
  endAt: string;
}

export interface LinearAttachmentItem {
  extId: string;
  issueExtId: string;
  url: string;
  title: string;
  subtitle: string;
  sourceType: string | null;
}

export type ImportRelationType = 'blocks' | 'related' | 'duplicates';

export interface LinearRelationItem {
  extId: string;
  issueExtId: string;
  relatedExtId: string;
  type: ImportRelationType;
}

/**
 * Dependencia entre projects de Linear (ProjectRelation): el project de
 * origen bloquea al relacionado. Linear la puede anclar a un milestone de
 * cualquiera de los dos, y Track la ancla igual (al milestone importado).
 */
export interface LinearPlanDependencyItem {
  extId: string;
  blockerExtId: string;
  blockedExtId: string;
  /** Estaba anclada a un milestone en Linear. */
  milestoneAnchored: boolean;
  /** Milestone de Linear del que bloquea donde se ancla (en lugar de su final). */
  blockerMilestoneExtId?: string | null;
  /** Milestone de Linear del bloqueado donde se ancla (en lugar de su inicio). */
  blockedMilestoneExtId?: string | null;
  createdAt: string | null;
}

export interface LinearUserItem {
  /** Id de Linear (filtros de las vistas guardadas). */
  extId?: string;
  email: string | null;
  name: string | null;
  active: boolean;
  guest: boolean;
}

/** Label de Linear: se crea en el workspace aunque ningún issue lo use (y las vistas lo filtran por su id). */
export interface LinearLabelItem {
  extId: string;
  name: string;
  color: string | null;
  teamExtId: string | null;
}

/** Id externo del team: por nombre, como lo trae el CSV de Linear (columna Team). */
export function linearTeamExtId(name: string): string {
  return `name:${name.trim().toLowerCase()}`;
}

function person(p: { email?: string | null; name?: string | null; displayName?: string | null } | null | undefined): ImportPerson | null {
  if (!p) return null;
  return { email: p.email?.trim().toLowerCase() || null, name: p.name?.trim() || p.displayName?.trim() || null };
}

const PLAN_STATUS: Record<string, PlanStatus> = {
  backlog: 'backlog',
  planned: 'planned',
  started: 'in_progress',
  paused: 'paused',
  completed: 'completed',
  canceled: 'canceled',
};

const HEALTH: Record<string, PlanHealth> = { onTrack: 'on_track', atRisk: 'at_risk', offTrack: 'off_track' };

export function linearPlanPriority(n: unknown): LinearPlanItem['priority'] {
  return n === 1 ? 'urgent' : n === 2 ? 'high' : n === 3 ? 'medium' : n === 4 ? 'low' : 'none';
}

export function linearRelationType(type: string): ImportRelationType {
  return type === 'blocks' ? 'blocks' : type === 'duplicate' ? 'duplicates' : 'related';
}

// ---------- Nodos de la API → items ----------

/* eslint-disable @typescript-eslint/no-explicit-any -- nodos de la respuesta GraphQL */
export function linearTeamToItem(n: any): LinearTeamItem {
  const states = ((n.states?.nodes ?? []) as any[])
    .slice()
    .sort((a, b) => Number(a.position) - Number(b.position))
    .map((s, i) => ({
      name: clip(String(s.name ?? '').trim(), 200),
      category: linearStateCategory(s.type) ?? 'todo',
      color: safeImportColor(s.color),
      position: i,
      triage: s.type === 'triage',
      linearId: s.id ? String(s.id) : undefined,
    }))
    .filter((s) => s.name);
  return {
    extId: linearTeamExtId(n.name || n.key),
    linearId: n.id ? String(n.id) : undefined,
    key: String(n.key ?? ''),
    name: clip(String(n.name || n.key).trim(), 200),
    description: clip(String(n.description ?? ''), 5000),
    color: safeImportColor(n.color),
    private: !!n.private,
    triageEnabled: !!n.triageEnabled,
    memberEmails: ((n.members?.nodes ?? []) as any[]).map((m) => String(m.email ?? '').toLowerCase()).filter(Boolean),
    states,
  };
}

export function linearProjectToItem(n: any): LinearPlanItem {
  const summary = clip(String(n.description ?? '').trim(), 255);
  return {
    extId: String(n.id),
    name: clip(String(n.name ?? '').trim(), 200) || 'Project',
    summary,
    description: clip(String(n.content ?? '').trim(), 20_000),
    icon: null,
    color: safeImportColor(n.color),
    status: PLAN_STATUS[n.status?.type] ?? 'planned',
    statusName: clip(String(n.status?.name ?? '').trim(), 60) || undefined,
    priority: linearPlanPriority(n.priority),
    startDate: normalizeDay(n.startDate),
    targetDate: normalizeDay(n.targetDate),
    createdAt: normalizeDate(n.createdAt),
    updatedAt: normalizeDate(n.updatedAt),
    lead: person(n.lead),
    members: ((n.members?.nodes ?? []) as any[]).map(person).filter((p): p is ImportPerson => !!p),
    teamExtIds: ((n.teams?.nodes ?? []) as any[]).map((t) => linearTeamExtId(t.name || t.key)),
    milestones: ((n.projectMilestones?.nodes ?? []) as any[])
      .slice()
      .sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0))
      .map((m) => ({ extId: String(m.id), name: clip(String(m.name ?? '').trim(), 200), description: clip(String(m.description ?? ''), 5000), targetDate: normalizeDay(m.targetDate) }))
      .filter((m) => m.name),
    updates: ((n.projectUpdates?.nodes ?? []) as any[]).map((u) => ({
      extId: String(u.id),
      health: HEALTH[u.health] ?? 'on_track',
      body: clip(String(u.body ?? ''), 20_000),
      createdAt: normalizeDate(u.createdAt),
      user: person(u.user),
    })),
  };
}

function cycleOf(teamName: string, c: any): NormalizedIssue['cycle'] {
  if (!c?.startsAt || !c?.endsAt) return null;
  const label = c.name || String(c.number);
  return { extId: `${teamName}:${label}`, name: c.name || `Cycle ${c.number}`, startAt: String(c.startsAt).slice(0, 10), endAt: String(c.endsAt).slice(0, 10) };
}

export function linearCycleToItem(n: any): LinearCycleItem | null {
  const teamName = n.team?.name || n.team?.key;
  const c = teamName ? cycleOf(teamName, n) : null;
  return c ? { linearId: n.id ? String(n.id) : undefined, teamExtId: linearTeamExtId(teamName), ...c } : null;
}

export function linearIssueToItem(n: any): NormalizedIssue {
  const teamName = n.team?.name || n.team?.key || 'Linear';
  return finishIssue({
    extId: n.identifier,
    sourceId: n.id ?? null,
    key: n.identifier,
    project: { extId: linearTeamExtId(teamName), name: teamName, key: n.team?.key ?? null },
    title: n.title || n.identifier,
    description: n.description ?? '',
    status: {
      name: n.state?.type === 'triage' ? null : (n.state?.name ?? null),
      category: linearStateCategory(n.state?.type) ?? 'todo',
      color: safeImportColor(n.state?.color),
    },
    triage: n.state?.type === 'triage',
    priority: normalizePriority(n.priority ?? 0),
    assignee: person(n.assignee),
    creator: person(n.creator),
    estimate: normalizeEstimate(n.estimate),
    labels: ((n.labels?.nodes ?? []) as any[]).map((l) => ({ name: String(l.name), color: safeImportColor(l.color) })),
    cycle: cycleOf(teamName, n.cycle),
    milestone: null,
    plan: n.project ? { extId: String(n.project.id), name: String(n.project.name ?? '') } : null,
    planMilestone: n.projectMilestone ? { extId: String(n.projectMilestone.id), name: String(n.projectMilestone.name ?? '') } : null,
    parentExtId: n.parent?.identifier ?? null,
    createdAt: normalizeDate(n.createdAt),
    updatedAt: normalizeDate(n.updatedAt),
    archivedAt: normalizeDate(n.archivedAt),
    dueDate: normalizeDay(n.dueDate),
    comments: [],
  });
}

function nodeToItems(phase: LinearPhase, n: any): Array<{ kind: string; data: unknown }> {
  switch (phase) {
    case 'users':
      return [{ kind: 'user', data: { extId: n.id ? String(n.id) : undefined, email: n.email?.toLowerCase() ?? null, name: n.name || n.displayName || null, active: n.active !== false, guest: !!n.guest } satisfies LinearUserItem }];
    case 'teams':
      return [{ kind: 'team', data: linearTeamToItem(n) }];
    case 'projects':
      return [{ kind: 'plan', data: linearProjectToItem(n) }];
    case 'projectRelations': {
      // "Currently always dependency" en el schema; otro tipo futuro no se importa.
      if (String(n.type ?? 'dependency') !== 'dependency' || !n.project?.id || !n.relatedProject?.id || n.project.id === n.relatedProject.id) return [];
      return [
        {
          kind: 'plan_dependency',
          data: {
            extId: String(n.id),
            blockerExtId: String(n.project.id),
            blockedExtId: String(n.relatedProject.id),
            milestoneAnchored: !!(n.projectMilestone?.id || n.relatedProjectMilestone?.id),
            blockerMilestoneExtId: n.projectMilestone?.id ? String(n.projectMilestone.id) : null,
            blockedMilestoneExtId: n.relatedProjectMilestone?.id ? String(n.relatedProjectMilestone.id) : null,
            createdAt: normalizeDate(n.createdAt),
          } satisfies LinearPlanDependencyItem,
        },
      ];
    }
    case 'initiatives': {
      const status = String(n.status ?? '').toLowerCase();
      return [
        {
          kind: 'initiative',
          data: {
            extId: String(n.id),
            name: clip(String(n.name ?? '').trim(), 200) || 'Initiative',
            description: clip(String(n.content || n.description || ''), 20_000),
            icon: null,
            status: (['proposed', 'planned', 'active', 'completed', 'canceled'].includes(status) ? status : 'planned') as InitiativeStatus,
            targetDate: normalizeDay(n.targetDate),
            updatedAt: normalizeDate(n.updatedAt),
            owner: person(n.owner),
            planExtIds: ((n.projects?.nodes ?? []) as any[]).map((pr) => String(pr.id)),
          } satisfies LinearInitiativeItem,
        },
      ];
    }
    case 'documents':
      return [
        {
          kind: 'document',
          data: {
            extId: String(n.id),
            title: clip(String(n.title ?? '').trim(), 300) || 'Untitled',
            markdown: String(n.content ?? ''),
            icon: null,
            createdAt: normalizeDate(n.createdAt),
            updatedAt: normalizeDate(n.updatedAt),
            planExtId: n.project?.id ? String(n.project.id) : null,
            initiativeExtId: n.initiative?.id ? String(n.initiative.id) : null,
          } satisfies LinearDocumentItem,
        },
      ];
    case 'cycles': {
      const c = linearCycleToItem(n);
      return c ? [{ kind: 'cycle', data: c }] : [];
    }
    case 'issues':
      return [{ kind: 'issue', data: linearIssueToItem(n) }];
    case 'comments': {
      if (!n.issue?.identifier || !String(n.body ?? '').trim()) return [];
      const author = person(n.user) ?? (n.externalUser?.name ? { email: null, name: n.externalUser.name } : null);
      return [
        {
          kind: 'comment',
          data: {
            issueExtId: n.issue.identifier,
            comment: {
              extId: String(n.id),
              parentExtId: n.parent?.id ?? null,
              authorEmail: author?.email ?? null,
              authorName: author?.name ?? null,
              body: clip(String(n.body), 5000),
              createdAt: normalizeDate(n.createdAt),
              updatedAt: normalizeDate(n.updatedAt),
            },
          },
        },
      ];
    }
    case 'attachments':
      if (!n.issue?.identifier || !/^https?:\/\//i.test(String(n.url ?? ''))) return [];
      return [
        {
          kind: 'attachment',
          data: {
            extId: String(n.id),
            issueExtId: n.issue.identifier,
            url: clip(String(n.url), 2000),
            title: clip(String(n.title ?? ''), 300),
            subtitle: clip(String(n.subtitle ?? ''), 300),
            sourceType: n.sourceType ?? null,
          } satisfies LinearAttachmentItem,
        },
      ];
    case 'labels': {
      const name = clip(String(n.name ?? '').trim(), 50);
      if (!n.id || !name || n.isGroup) return [];
      const team = n.team?.name || n.team?.key;
      return [{ kind: 'label', data: { extId: String(n.id), name, color: safeImportColor(n.color), teamExtId: team ? linearTeamExtId(team) : null } satisfies LinearLabelItem }];
    }
    case 'templates': {
      const template = linearTemplateToItem(n, (t) => linearTeamExtId(t.name || t.key || ''));
      return template ? [{ kind: 'template', data: template }] : [];
    }
    case 'views': {
      const view = linearCustomViewToItem(n, (t) => linearTeamExtId(t.name || t.key || ''));
      return view ? [{ kind: 'view', data: view }] : [];
    }
    case 'relations':
      if (!n.issue?.identifier || !n.relatedIssue?.identifier) return [];
      return [
        {
          kind: 'relation',
          data: { extId: String(n.id), issueExtId: n.issue.identifier, relatedExtId: n.relatedIssue.identifier, type: linearRelationType(String(n.type)) } satisfies LinearRelationItem,
        },
      ];
    default:
      return [];
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ---------- Transporte ----------

/** API key personal: va tal cual en Authorization; un token OAuth lleva Bearer (la sincronización lo guarda ya con "Bearer "). */
export function linearAuth(token: string): string {
  if (/^Bearer /.test(token)) return token;
  return /^lin_oauth_/.test(token) ? `Bearer ${token}` : token;
}

export async function linearGraphql<T>(token: string, query: string, variables: Record<string, unknown>): Promise<T> {
  if (linearFakeAllowed() && isLinearFakeToken(token)) {
    const res = fakeLinearGraphql(token, query, variables);
    return handleBody<T>(res.status, res.body);
  }
  let res: Response;
  try {
    res = await fetch(`${sourceBase('linear', 'https://api.linear.app')}/graphql`, {
      method: 'POST',
      headers: { authorization: linearAuth(token), 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(20_000),
      cache: 'no-store',
    });
  } catch {
    throw new ImportError('source_unreachable');
  }
  if (res.status === 429) throw new ImportRetryError(60_000);
  return handleBody<T>(res.status, await res.json().catch(() => null));
}

type GqlBody<T> = { data?: T; errors?: Array<{ message?: string; extensions?: { code?: string } }> } | null;

function handleBody<T>(status: number, raw: unknown): T {
  const body = raw as GqlBody<T>;
  const err = body?.errors?.[0];
  if (status === 401 || status === 403 || err?.extensions?.code === 'AUTHENTICATION_ERROR' || /authenticat/i.test(err?.message ?? '')) {
    throw new ImportError('unauthorized');
  }
  if (status === 429 || err?.extensions?.code === 'RATELIMITED') throw new ImportRetryError(60_000);
  if (status < 200 || status >= 300 || !body?.data || err) throw new ImportError('source_error');
  return body.data;
}

// ---------- Archivos subidos a Linear ----------

/** Imágenes y archivos subidos a Linear: piden la API key y dejan de verse al cerrar Linear. */
export const LINEAR_UPLOAD_RE = /https:\/\/uploads\.linear\.app\/[^\s)"'<>\]]+/g;

/** Descarga un archivo de uploads.linear.app con la key (null si no se pudo o pasa los 10 MB). */
export async function fetchLinearUpload(token: string, url: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (linearFakeAllowed() && isLinearFakeToken(token)) return fakeLinearUpload(url);
  try {
    const res = await fetch(url, { headers: { authorization: linearAuth(token) }, signal: AbortSignal.timeout(20_000), cache: 'no-store' });
    if (!res.ok) return null;
    if (Number(res.headers.get('content-length') ?? 0) > MAX_UPLOAD_SIZE) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length > MAX_UPLOAD_SIZE) return null;
    return { buffer, contentType: res.headers.get('content-type') ?? 'application/octet-stream' };
  } catch {
    return null;
  }
}

// ---------- Teams elegidos (sincronización) ----------

export interface LinearTeamRef {
  id: string;
  key: string;
  name: string;
}

/**
 * Deja solo lo de los teams elegidos (la sincronización con Linear elige
 * teams): teams, cycles, issues y lo que cuelga de un issue (por la clave de
 * su identificador, ENG-12), y los projects que tienen al menos uno de esos
 * teams. Personas, initiatives y documentos son del workspace: quedan.
 */
export function filterLinearItems(items: Array<{ kind: string; data: unknown }>, teams: LinearTeamRef[] | null | undefined): Array<{ kind: string; data: unknown }> {
  if (!teams?.length) return items;
  const keys = new Set(teams.map((t) => t.key.toUpperCase()));
  const ext = new Set(teams.map((t) => linearTeamExtId(t.name || t.key)));
  const keyOf = (identifier: unknown) => String(identifier ?? '').split('-')[0].toUpperCase();
  return items.filter(({ kind, data }) => {
    const d = data as Record<string, unknown>;
    switch (kind) {
      case 'team':
        return keys.has(String(d.key ?? '').toUpperCase()) || ext.has(String(d.extId));
      case 'plan':
        return ((d.teamExtIds as string[]) ?? []).some((t) => ext.has(t));
      case 'cycle':
        return ext.has(String(d.teamExtId));
      // Labels, plantillas y vistas de un team: solo de los teams elegidos; los del workspace quedan.
      case 'label':
      case 'template':
      case 'view':
        return !d.teamExtId || ext.has(String(d.teamExtId));
      case 'issue':
        return ext.has(String((d.project as { extId?: string } | undefined)?.extId)) || keys.has(keyOf(d.extId));
      case 'comment':
      case 'attachment':
      case 'relation':
        return keys.has(keyOf(d.issueExtId));
      default:
        return true;
    }
  });
}

// ---------- Paso del runner ----------

/**
 * Una página de la fase actual. El cursor lleva la fase y el `after` de
 * Linear; `stage` es la fase (la UI la muestra mientras lee).
 */
export async function fetchLinearWorkspaceStep(token: string, cursor: Record<string, unknown>, teams?: LinearTeamRef[] | null): Promise<FetchStepResult> {
  const phase = (LINEAR_PHASES.includes(cursor.phase as LinearPhase) ? cursor.phase : 'viewer') as LinearPhase;
  const nextPhase = (p: LinearPhase): Record<string, unknown> => {
    const i = LINEAR_PHASES.indexOf(p);
    return { phase: LINEAR_PHASES[i + 1] ?? 'done', after: null };
  };

  if (phase === 'viewer') {
    const data = await linearGraphql<{ viewer: { email: string }; organization: { name: string; urlKey: string } }>(token, LINEAR_QUERIES.viewer, {});
    return {
      items: [{ kind: 'org', data: { name: data.organization?.name ?? '', urlKey: data.organization?.urlKey ?? '' } }],
      cursor: nextPhase('viewer'),
      done: false,
      stage: 'read:viewer',
    };
  }

  if (phase === 'templates') {
    // Una lista sin paginar. Si Linear la rechaza (un plan o una API sin plantillas), se sigue sin ellas.
    let nodes: unknown[] = [];
    try {
      nodes = (await linearGraphql<{ templates: unknown[] | null }>(token, LINEAR_QUERIES.templates, {})).templates ?? [];
    } catch (err) {
      if (!(err instanceof ImportError) || err.code !== 'source_error') throw err;
    }
    return { items: filterLinearItems(nodes.flatMap((n) => nodeToItems('templates', n)), teams), cursor: nextPhase('templates'), done: false, stage: 'read:templates' };
  }

  const after = typeof cursor.after === 'string' ? cursor.after : null;
  const data = await linearGraphql<Record<string, { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: unknown[] }>>(
    token,
    LINEAR_QUERIES[phase],
    { after },
  );
  const page = data[ROOT_FIELD[phase]];
  if (!page) throw new ImportError('source_error');
  const items = filterLinearItems(page.nodes.flatMap((n) => nodeToItems(phase, n)), teams);
  const more = page.pageInfo.hasNextPage && !!page.pageInfo.endCursor;
  const cursorNext = more ? { phase, after: page.pageInfo.endCursor } : nextPhase(phase);
  return { items, cursor: cursorNext, done: !more && phase === LINEAR_PHASES[LINEAR_PHASES.length - 1], stage: `read:${phase}` };
}
