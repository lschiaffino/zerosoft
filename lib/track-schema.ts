/**
 * Track — schemas zod para proyectos, status, cycles, issues y comments.
 */
import { z } from 'zod';
import { ISSUE_SORTS } from './track-views';
import { TRACK_MARKDOWN_MAX } from './track-markdown';
import { formFieldsSchema } from './track-forms';

const id = z.string().trim().min(1).max(64);
const name = z.string().trim().min(1).max(200);
const shortText = z.string().trim().max(500);
// Descripciones y comentarios (markdown): el mismo tope que el editor.
const longText = z.string().trim().max(TRACK_MARKDOWN_MAX);
const slug = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'invalid_slug' });
/**
 * Color de label, proyecto o status: solo hex (#rgb o #rrggbb). Se renderiza
 * en style={{ background }}, así que nada de `url(...)` ni otros valores CSS.
 */
const hexColor = z
  .string()
  .trim()
  .regex(/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i, { message: 'invalid_color' });
const color = hexColor.optional();
const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?)?$/, { message: 'invalid_date' });

const statusCategory = z.enum(['backlog', 'todo', 'in_progress', 'done', 'cancelled']);
const issuePriority = z.enum(['none', 'urgent', 'high', 'medium', 'low']);
const relationType = z.enum(['blocks', 'related', 'duplicates']);

// ---------- Projects ----------

export const projectCreateSchema = z.object({
  name,
  slug: slug.optional(),
  description: longText.optional(),
  icon: shortText.optional(),
  color: color,
});

export const projectUpdateSchema = z.object({
  name: name.optional(),
  slug: slug.optional(),
  description: longText.optional(),
  icon: shortText.optional(),
  color: color,
  status: z.enum(['active', 'archived']).optional(),
  triageEnabled: z.boolean().optional(),
  /** Cycles automáticos: cada cuántas semanas, y el prefijo del nombre. */
  cycleAuto: z.boolean().optional(),
  cycleWeeks: z.number().int().min(1).max(8).optional(),
  cycleName: z.string().trim().max(40).optional(),
  /** Semanas de enfriamiento entre cycles automáticos (0 = ninguno) y cuántos próximos tener creados. */
  cycleCooldown: z.number().int().min(0).max(4).optional(),
  cycleUpcoming: z.number().int().min(1).max(8).optional(),
  /** Día de la semana en que empiezan los cycles automáticos (0 domingo a 6 sábado); null = cualquiera. */
  cycleStartDay: z.number().int().min(0).max(6).nullable().optional(),
  /** Como Linear: los issues sin cycle que pasan a empezado o a terminado entran al cycle en curso. */
  cycleAddStarted: z.boolean().optional(),
  cycleAddCompleted: z.boolean().optional(),
  /** Auto-cierre como Linear: el padre al terminar todos sus sub-issues, y los sub-issues al cerrar el padre. */
  autoCloseParent: z.boolean().optional(),
  autoCloseChildren: z.boolean().optional(),
  /** Escala de estimación del team (lib/track-estimates). */
  estimateScale: z.enum(['fibonacci', 'linear', 'exponential', 'tshirt', 'none']).optional(),
  /** Team padre (sub-teams, como Linear); null lo deja sin padre. */
  parentId: z.string().min(1).max(100).nullable().optional(),
});

// ---------- Statuses ----------

export const statusCreateSchema = z.object({
  name,
  color: color,
  position: z.number().int().min(0).optional(),
  category: statusCategory.optional(),
});

export const statusUpdateSchema = statusCreateSchema.partial();

export const statusesReorderSchema = z.object({
  statusIds: z.array(id).min(1).max(100),
});

// ---------- Cycles ----------

export const cycleCreateSchema = z
  .object({
    name,
    startAt: isoDate,
    endAt: isoDate,
  })
  .refine((c) => c.endAt.slice(0, 10) >= c.startAt.slice(0, 10), { message: 'invalid_range', path: ['endAt'] });

/** Completar cycle: los issues sin terminar pasan al siguiente (o al indicado / a ninguno). */
export const cycleCompleteSchema = z.object({
  targetCycleId: id.nullish(),
});

/** Borrar status: los issues que lo usan se reasignan a otro del mismo proyecto. */
export const statusDeleteSchema = z.object({
  reassignTo: id,
});

export const cycleUpdateSchema = z.object({
  name: name.optional(),
  startAt: isoDate.optional(),
  endAt: isoDate.optional(),
});

// ---------- Issues ----------

export const issueLabelSchema = z.object({
  id: id,
  name: z.string().trim().min(1).max(50),
  color: hexColor,
});

/** Label en un payload de issue: id de un label del workspace o nombre (se crea si no existe). */
export const issueLabelInputSchema = z
  .object({
    id: id.optional(),
    name: z.string().trim().min(1).max(50).optional(),
    color: hexColor.optional(),
  })
  .refine((l) => Boolean(l.id || l.name), { message: 'invalid_label' });

export const issueCreateSchema = z.object({
  title: shortText.optional(),
  description: z.unknown().optional(),
  statusId: id.nullish(),
  priority: issuePriority.optional(),
  assigneeId: id.nullish(),
  cycleId: id.nullish(),
  estimate: z.number().int().min(0).nullish(),
  parentId: id.nullish(),
  startDate: isoDate.nullish(),
  dueDate: isoDate.nullish(),
  labels: z.array(issueLabelInputSchema).max(10).optional(),
  milestoneId: id.nullish(),
  /** Milestone del project del issue (track_plan_milestones). */
  planMilestoneId: id.nullish(),
  /** Project (como en Linear; en la base, track_plans). */
  planId: id.nullish(),
  /** Crear en triage (el team tiene triage activo). */
  triage: z.boolean().optional(),
  /** Plantilla del team usada en el alta: crea también sus sub-issues. */
  templateId: id.optional(),
  /** "Make a copy…" con sub-issues: issue original cuyos sub-issues se copian debajo del nuevo (lib/track-issue-copy.ts). */
  copySubIssuesOf: id.optional(),
});

export const issueUpdateSchema = issueCreateSchema.omit({ triage: true, templateId: true, copySubIssuesOf: true }).partial().extend({
  title: shortText.optional(),
  /** Release del team (lib/track-releases); null lo saca. */
  releaseId: id.nullish(),
  /** Orden manual dentro de los sub-issues del padre (arrastrar). */
  subOrder: z.number().finite().nullish(),
});

// ---------- Labels del workspace ----------

export const labelCreateSchema = z.object({
  name: z.string().trim().min(1).max(50),
  color: hexColor.optional(),
  /** Grupo (label padre). */
  parentId: z.string().trim().min(1).max(64).nullable().optional(),
  /** Label propio de un team. */
  projectId: z.string().trim().min(1).max(64).nullable().optional(),
});

export const labelUpdateSchema = labelCreateSchema
  .omit({ projectId: true })
  .partial()
  .extend({
    /** Solo en grupos: true = un issue puede llevar varios labels del grupo. */
    multiSelect: z.boolean().optional(),
  });

// ---------- Bulk edit ----------

export const bulkIssuesSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('update'),
    issueIds: z.array(id).min(1).max(200),
    patch: z
      .object({
        statusId: id.optional(),
        priority: issuePriority.optional(),
        assigneeId: id.nullable().optional(),
        cycleId: id.nullable().optional(),
        addLabelIds: z.array(id).max(10).optional(),
        removeLabelIds: z.array(id).max(10).optional(),
        releaseId: id.nullable().optional(),
      })
      .refine((p) => Object.values(p).some((v) => v !== undefined), { message: 'empty_patch' }),
  }),
  z.object({
    action: z.literal('delete'),
    issueIds: z.array(id).min(1).max(200),
  }),
]);

// ---------- Triage ----------

export const triageActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('accept'), statusId: id.optional() }),
  z.object({ action: z.literal('decline'), reason: shortText.optional() }),
  // El original se indica por id o por identifier (ZER-12), que se busca en
  // todo el workspace. Si no llega ninguno, resolveTriage responde invalid_duplicate.
  z.object({
    action: z.literal('duplicate'),
    duplicateOfId: id.optional(),
    duplicateOfIdentifier: z.string().trim().min(1).max(80).optional(),
  }),
]);

// ---------- GitHub ----------

const repoName = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, { message: 'invalid_repo' });

export const githubConfigSchema = z.object({
  repos: z.array(repoName).min(1).max(50),
  onPrOpen: z.enum(['in_progress', 'none']).default('in_progress'),
  onPrMerge: z.enum(['done', 'none']).default('done'),
  /** Secreto nuevo (opcional al editar; obligatorio al conectar si no se genera). */
  secret: z.string().trim().min(16).max(200).optional(),
  regenerateSecret: z.boolean().optional(),
});

// ---------- Comments ----------

export const commentCreateSchema = z.object({
  body: longText.min(1),
  /** Respuesta en hilo: comentario raíz (o una respuesta, que se sube a su raíz). */
  parentId: id.optional(),
  /** Comentario en línea: el texto elegido de la descripción (se ignora en una respuesta). */
  anchor: z.string().trim().min(1).max(1000).optional(),
});

export const commentUpdateSchema = z.object({
  body: longText.min(1),
});

/** Resolver o reabrir un hilo (lo puede hacer cualquier miembro). */
export const commentResolveSchema = z.object({
  resolved: z.boolean(),
});

export const commentReactionSchema = z.object({
  emoji: z.string().min(1).max(16),
});

// ---------- Suscripción ----------

export const issueSubscriptionSchema = z.object({
  subscribed: z.boolean(),
});

// ---------- Relations ----------

export const relationCreateSchema = z.object({
  // UUID o identifier (SLUG-N); los slugs llegan a 64 caracteres.
  relatedIssueId: z.string().trim().min(1).max(80),
  type: relationType.optional(),
});

// ---------- Views ----------

export const viewTypeSchema = z.enum(['list', 'board', 'calendar', 'gantt']);

/** Filtros y display de una vista guardada: con tope de tamaño (el orden de grupos viaja acá y se comparte). */
const viewFilters = z.record(z.string(), z.unknown()).refine((f) => JSON.stringify(f).length <= 50_000, { message: 'too_large' });

export const issueViewCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  viewType: viewTypeSchema,
  filters: viewFilters.default({}),
  sort: z.enum(ISSUE_SORTS).default('newest'),
  columns: z.array(z.string()).max(20).optional(),
  /** Vista de equipo (la ven todos los del proyecto). */
  shared: z.boolean().optional(),
});

export const issueViewUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  viewType: viewTypeSchema.optional(),
  filters: viewFilters.optional(),
  sort: z.enum(ISSUE_SORTS).optional(),
  columns: z.array(z.string()).max(20).optional(),
  shared: z.boolean().optional(),
});

// ---------- Milestones ----------

const day = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'invalid_date' });

export const milestoneCreateSchema = z.object({
  name,
  description: longText.optional(),
  targetDate: day.nullish(),
});

export const milestoneUpdateSchema = milestoneCreateSchema.partial();

// ---------- Releases ----------

const releaseStatus = z.enum(['planned', 'in_progress', 'released']);

export const releaseCreateSchema = z.object({
  /** Team (track_projects) del release. */
  projectId: id,
  name,
  version: z.string().trim().max(60).optional(),
  targetDate: day.nullish(),
  status: releaseStatus.optional(),
  autoGithub: z.boolean().optional(),
});

export const releaseUpdateSchema = z.object({
  name: name.optional(),
  version: z.string().trim().max(60).optional(),
  targetDate: day.nullable().optional(),
  status: releaseStatus.optional(),
  /** null vuelve a las notas generadas. */
  notes: z.string().max(TRACK_MARKDOWN_MAX).nullable().optional(),
  autoGithub: z.boolean().optional(),
});

export const releaseIssuesSchema = z.object({
  issueIds: z.array(id).min(1).max(200),
  /** true saca los issues del release. */
  remove: z.boolean().optional(),
});

// ---------- Plantillas de issue ----------

/**
 * Título de plantilla: es el comienzo del título del issue ("[Bug] "), así que
 * se conserva un espacio final si lo tenía; solo se recortan los del inicio.
 */
export function normalizeTemplateTitle(raw: string): string {
  return raw.replace(/^\s+/, '').replace(/\s+$/, (m) => (m ? ' ' : '')).replace(/^ $/, '');
}

const templateTitle = z.string().max(500).transform(normalizeTemplateTitle);

/** Sub-issue de una plantilla: se crea con el issue (como en Linear). */
export const templateSubIssueSchema = z.object({
  title: z.string().trim().min(1).max(500),
  description: z.string().trim().max(20_000).optional(),
  statusId: id.nullish(),
  priority: issuePriority.nullish(),
  assigneeId: id.nullish(),
  estimate: z.number().int().min(0).max(1000).nullish(),
});

/** Tope de sub-issues por plantilla. */
export const TEMPLATE_SUB_ISSUES_MAX = 25;

export const templateCreateSchema = z.object({
  name,
  title: templateTitle.optional(),
  description: longText.optional(),
  statusId: id.nullish(),
  priority: issuePriority.nullish(),
  assigneeId: id.nullish(),
  estimate: z.number().int().min(0).max(1000).nullish(),
  labels: z.array(issueLabelInputSchema).max(10).optional(),
  isDefault: z.boolean().optional(),
  /** Campos del formulario de pedidos (vacío = plantilla común). */
  fields: formFieldsSchema.optional(),
  /** Sub-issues que se crean con el issue. */
  subIssues: z.array(templateSubIssueSchema).max(TEMPLATE_SUB_ISSUES_MAX).optional(),
});

export const templateUpdateSchema = templateCreateSchema.partial();

/** Respuesta a un formulario de pedidos (lib/track-forms.ts). */
export const templateSubmitSchema = z.object({
  title: z.string().trim().min(1).max(500),
  answers: z.record(z.string().max(40), z.union([z.string().max(20_000), z.boolean()])).default({}),
  details: z.string().max(20_000).optional(),
});

// ---------- Issues que se repiten ----------

export const recurringFrequency = z.enum(['daily', 'weekly', 'monthly', 'yearly']);

export const recurringCreateSchema = z.object({
  title: name,
  description: longText.optional(),
  statusId: id.nullish(),
  priority: issuePriority.optional(),
  assigneeId: id.nullish(),
  labels: z.array(issueLabelInputSchema).max(10).optional(),
  frequency: recurringFrequency,
  every: z.number().int().min(1).max(365).optional(),
  startOn: day,
  /** Vence N días después de creado (null = sin vencimiento). */
  dueDays: z.number().int().min(0).max(365).nullish(),
  timezone: z.string().trim().max(64).optional(),
  active: z.boolean().optional(),
});

export const recurringUpdateSchema = recurringCreateSchema.partial();

// ---------- Recordatorios y avisos por email ----------

export const issueReminderSchema = z.object({
  remindAt: z.string().trim().min(1).max(40),
});

export const notifyPrefsSchema = z.object({
  emailMode: z.enum(['immediate', 'digest', 'off']),
  timezone: z.string().trim().max(64).optional(),
  locale: z.enum(['en', 'es', 'pt']).optional(),
  /** Avisos de vencimiento (lib/track-due-notices.ts); sin el campo queda como estaba. */
  dueNotices: z.boolean().optional(),
});

// ---------- Tipos inferidos ----------

export type ProjectCreatePayload = z.infer<typeof projectCreateSchema>;
export type ProjectUpdatePayload = z.infer<typeof projectUpdateSchema>;
export type StatusCreatePayload = z.infer<typeof statusCreateSchema>;
export type StatusUpdatePayload = z.infer<typeof statusUpdateSchema>;
export type StatusesReorderPayload = z.infer<typeof statusesReorderSchema>;
export type CycleCreatePayload = z.infer<typeof cycleCreateSchema>;
export type CycleUpdatePayload = z.infer<typeof cycleUpdateSchema>;
export type CycleCompletePayload = z.infer<typeof cycleCompleteSchema>;
export type IssueCreatePayload = z.infer<typeof issueCreateSchema>;
export type IssueUpdatePayload = z.infer<typeof issueUpdateSchema>;
export type CommentCreatePayload = z.infer<typeof commentCreateSchema>;
export type CommentUpdatePayload = z.infer<typeof commentUpdateSchema>;
export type RelationCreatePayload = z.infer<typeof relationCreateSchema>;
export type IssueViewCreatePayload = z.infer<typeof issueViewCreateSchema>;
export type IssueViewUpdatePayload = z.infer<typeof issueViewUpdateSchema>;
export type IssueLabel = z.infer<typeof issueLabelSchema>;
export type IssueLabelInput = z.infer<typeof issueLabelInputSchema>;
export type BulkIssuesPayload = z.infer<typeof bulkIssuesSchema>;
export type TriageActionPayload = z.infer<typeof triageActionSchema>;
export type GithubConfigPayload = z.infer<typeof githubConfigSchema>;
export type MilestoneCreatePayload = z.infer<typeof milestoneCreateSchema>;
export type MilestoneUpdatePayload = z.infer<typeof milestoneUpdateSchema>;
export type TemplateCreatePayload = z.infer<typeof templateCreateSchema>;
export type TemplateUpdatePayload = z.infer<typeof templateUpdateSchema>;
export type TemplateSubmitPayload = z.infer<typeof templateSubmitSchema>;
export type RecurringCreatePayload = z.infer<typeof recurringCreateSchema>;
export type RecurringUpdatePayload = z.infer<typeof recurringUpdateSchema>;
export type NotifyPrefsPayload = z.infer<typeof notifyPrefsSchema>;
