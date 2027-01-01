/**
 * CRM — schemas zod para los payloads de las rutas API.
 * Las rutas validan con <schema>.safeParse(body) y mapean issues a crm.errors.*.
 */
import { z } from 'zod';
import { NOTE_FORMATS, NOTE_MD_MAX } from './crm-note-format';
import { CRM_CUSTOM_FIELD_TYPES } from './schema/types';
import { MAX_ROTTING_DAYS } from './crm-rotting';
import { MAX_REQUIRED_FIELDS } from './crm-stage-rules';
import { CALL_CHANNELS, MAX_CALL_OUTCOMES } from './crm-calls';
import {
  ACTIVITY_TYPES,
  RECURRING_INTERVALS,
  TAG_COLORS,
  TAG_ENTITIES,
  TASK_KINDS,
} from './crm-constants';
import { TASK_REPEATS } from './crm-task-repeat';
import { MAX_OPTION_LABEL, OPTION_PROPERTIES, OPTION_VALUE_RE } from './crm-property-options-shared';
import { LABEL_ENTITIES, MAX_PROPERTY_LABEL } from './crm-property-labels-shared';
import { cleanTimeZone } from './crm-contact-props';
import { COMPANY_TYPES } from './crm-company-props';
import { TASK_PRIORITIES, TASK_STATUSES } from './tasks-shared';
import { CRM_TICKET_PRIORITIES, CRM_TICKET_SOURCES, TICKET_STAGE_KINDS } from './crm-tickets-shared';

// ---------- Primitivas compartidas ----------

const id = z.string().min(1).max(64);
const name = z.string().trim().min(1).max(200);
const shortText = z.string().trim().max(500);
const longText = z.string().trim().max(5000);

/** Email vacío permitido; si tiene contenido debe ser válido. */
const email = z
  .string()
  .trim()
  .max(320)
  .refine((s) => s === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s), { message: 'invalid_email' });

const probability = z.number().int().min(0).max(100);
const amount = z.number().min(0);
const currency = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{3}$/, { message: 'invalid_currency' })
  .transform((v) => v.toUpperCase());
const percent = z.number().min(0).max(100);
/** Solo fecha 'YYYY-MM-DD' (vencimiento de quotes). */
const dateOnly = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'invalid_date' });
/**
 * Fecha 'YYYY-MM-DD' o fecha-hora. Acepta ISO 8601 con zona (Z o ±hh:mm, como
 * lo manda cualquier cliente de la API) y lo guarda en UTC 'YYYY-MM-DD HH:MM:SS',
 * el formato de la DB, para que ordenar y comparar fechas siga funcionando.
 */
const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/, { message: 'invalid_date' })
  .transform((v, ctx) => {
    if (!/(Z|[+-]\d{2}:?\d{2})$/.test(v) || v.length <= 10) return v.replace('T', ' ');
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid_date' });
      return z.NEVER;
    }
    return d.toISOString().slice(0, 19).replace('T', ' ');
  });

/**
 * Lifecycle y lead status: claves de opción (las de fábrica, LIFECYCLE_STAGES
 * y LEAD_STATUSES, o las propias del workspace). Que sea una opción activa del
 * workspace lo chequea lib/crm-property-options.ts al guardar.
 */
const lifecycleStage = z.string().trim().toLowerCase().regex(OPTION_VALUE_RE);
const leadStatus = z.string().trim().toLowerCase().regex(OPTION_VALUE_RE);
/** Origen de contactos, deals y leads: una clave de opción (las de fábrica, SOURCES, o las propias del workspace). */
const source = z.string().trim().toLowerCase().regex(OPTION_VALUE_RE);
/** Prioridad del deal: una clave de opción (las de fábrica, PRIORITIES, o las propias del workspace). */
const priority = z.string().trim().toLowerCase().regex(OPTION_VALUE_RE);
/** Tipo de deal: una clave de opción (las de fábrica, DEAL_TYPES, o las propias del workspace); '' lo deja sin elegir. */
const dealType = z.union([z.string().trim().toLowerCase().regex(OPTION_VALUE_RE), z.literal('')]);
const activityType = z.enum(ACTIVITY_TYPES);
const custom = z.record(z.string(), z.unknown());

// ---------- Contacts ----------

export const contactCreateSchema = z.object({
  firstName: shortText.optional(),
  lastName: shortText.optional(),
  email: email.optional(),
  phone: shortText.optional(),
  jobTitle: shortText.optional(),
  website: shortText.optional(),
  city: shortText.optional(),
  country: shortText.optional(),
  // Propiedades de fábrica de HubSpot (lib/crm-contact-props.ts).
  mobilePhone: shortText.optional(),
  streetAddress: shortText.optional(),
  state: shortText.optional(),
  postalCode: shortText.optional(),
  /** Zona horaria IANA ("America/New_York") o '' para sacarla. */
  timeZone: z
    .string()
    .trim()
    .max(64)
    .refine((v) => cleanTimeZone(v) !== null, { message: 'invalid_time_zone' })
    .optional(),
  linkedinUrl: shortText.optional(),
  lifecycleStage: lifecycleStage.optional(),
  leadStatus: leadStatus.optional(),
  source: source.optional(),
  companyId: id.nullish(),
  ownerId: id.nullish(),
  custom: custom.optional(),
  /**
   * Emails adicionales (como hs_additional_emails de HubSpot). Reemplaza la
   * lista entera; el principal sigue en `email` (lib/crm-contact-email.ts).
   */
  additionalEmails: z
    .array(email.refine((s) => s !== '', { message: 'invalid_email' }))
    .max(50)
    .optional(),
});

export const contactUpdateSchema = contactCreateSchema.partial();

export const contactBulkUpdateSchema = z.object({
  ids: z.array(id).min(1).max(500),
  lifecycleStage: lifecycleStage.optional(),
});

export const contactBulkDeleteSchema = z.object({
  ids: z.array(id).min(1).max(500),
});

export const contactMergeSchema = z.object({
  keepId: id,
  dropId: id,
});

// ---------- Companies ----------

export const companyCreateSchema = z.object({
  name: shortText.optional(),
  domain: shortText.optional(),
  industry: shortText.optional(),
  employees: z.number().int().min(0).nullish(),
  phone: shortText.optional(),
  website: shortText.optional(),
  city: shortText.optional(),
  country: shortText.optional(),
  lifecycleStage: lifecycleStage.optional(),
  ownerId: id.nullish(),
  /** Empresa madre (jerarquía). null = raíz. */
  parentCompanyId: id.nullish(),
  description: longText.optional(),
  linkedinUrl: shortText.optional(),
  twitterUrl: shortText.optional(),
  facebookUrl: shortText.optional(),
  instagramUrl: shortText.optional(),
  foundedYear: z.number().int().min(1000).max(2100).nullish(),
  // Propiedades de fábrica de HubSpot (lib/crm-company-props.ts).
  annualRevenue: z.number().min(0).max(1e15).nullish(),
  /** Tipo de empresa: '' lo deja sin elegir. */
  companyType: z.union([z.enum(COMPANY_TYPES), z.literal('')]).optional(),
  streetAddress: shortText.optional(),
  state: shortText.optional(),
  postalCode: shortText.optional(),
  /** Zona horaria IANA ("America/New_York") o '' para sacarla. */
  timeZone: z
    .string()
    .trim()
    .max(64)
    .refine((v) => cleanTimeZone(v) !== null, { message: 'invalid_time_zone' })
    .optional(),
  custom: custom.optional(),
});

export const companyUpdateSchema = companyCreateSchema.partial();

// ---------- Pipelines & stages ----------

export const pipelineCreateSchema = z.object({ name });
/** Regla de pipeline (lib/crm-pipeline-rules.ts): sin regla, todas las etapas o las elegidas. */
const stageRule = z.object({
  mode: z.enum(['off', 'all', 'some']),
  stageIds: z.array(id).max(100).default([]),
});

/** Quién edita deals en ciertas etapas (lib/crm-pipeline-rules.ts): sin etapas no hay regla. */
const stageEditRule = z.object({
  stageIds: z.array(id).max(100).default([]),
  people: z.array(id).max(200).default([]),
  /** Equipos de venta: sus miembros también editan en las etapas elegidas. */
  teams: z.array(id).max(200).default([]),
  /** Etapas con su propia lista de quién edita (en vez de la común). */
  byStage: z
    .record(
      id,
      z.object({
        people: z.array(id).max(200).default([]),
        teams: z.array(id).max(200).default([]),
      }),
    )
    .refine((v) => Object.keys(v).length <= 100, { message: 'too_many_stages' })
    .optional(),
});

/** Quién ve el pipeline (lib/crm-pipeline-rules.ts): null = todos; si no, las personas y equipos de venta elegidos. */
const pipelineAccessRule = z
  .object({
    people: z.array(id).max(200).default([]),
    teams: z.array(id).max(100).default([]),
  })
  .nullable();

/** PATCH de un pipeline (solo admins): nombre, reglas de etapas, etapas donde se crean deals, quién edita en cuáles y quién lo ve. */
export const pipelineRenameSchema = z
  .object({
    name: name.optional(),
    skipRule: stageRule.optional(),
    backRule: stageRule.optional(),
    createRule: stageRule.optional(),
    editRule: stageEditRule.optional(),
    accessRule: pipelineAccessRule.optional(),
    /** La fecha de cierre pasa a hoy al ganar o perder un deal (lib/crm-deal-close.ts). */
    closeDateAuto: z.boolean().optional(),
    /** Al reabrir un deal se borra su fecha de cierre (lib/crm-deal-close.ts). */
    closeDateClearOnReopen: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.closeDateAuto !== undefined ||
      v.closeDateClearOnReopen !== undefined ||
      v.skipRule !== undefined ||
      v.backRule !== undefined ||
      v.createRule !== undefined ||
      v.editRule !== undefined ||
      v.accessRule !== undefined,
    { message: 'empty' },
  );

/**
 * PATCH /api/crm/stage-rules (solo admins): las mismas reglas para el pipeline
 * de leads y el lifecycle (lib/crm-object-rules.ts). El lifecycle ignora crear y editar.
 */
export const objectRulesSchema = z
  .object({
    object: z.enum(['lead', 'lifecycle']),
    skipRule: stageRule.optional(),
    backRule: stageRule.optional(),
    createRule: stageRule.optional(),
    editRule: stageEditRule.optional(),
  })
  .refine((v) => v.skipRule !== undefined || v.backRule !== undefined || v.createRule !== undefined || v.editRule !== undefined, {
    message: 'empty',
  });

export const stageCreateSchema = z.object({
  pipelineId: id,
  name,
  probability: probability.optional(),
});

export const stageUpdateSchema = z.object({
  name: name.optional(),
  probability: probability.optional(),
  isWon: z.boolean().optional(),
  isLost: z.boolean().optional(),
  /** null vuelve al default (14 días). */
  rottingDays: z.number().int().min(1).max(MAX_ROTTING_DAYS).nullable().optional(),
  /** Propiedades obligatorias para entrar (lib/crm-stage-rules.ts); las claves desconocidas se descartan. */
  requiredFields: z.array(z.string().max(120)).max(MAX_REQUIRED_FIELDS).optional(),
});

export const stagesReorderSchema = z.object({
  pipelineId: id,
  stageIds: z.array(id).min(1).max(100),
});

// ---------- Deals ----------

export const dealCreateSchema = z.object({
  pipelineId: id,
  stageId: id,
  name: shortText.optional(),
  amount: amount.optional(),
  currency: currency.optional(),
  closeDate: isoDate.nullish(),
  priority: priority.optional(),
  source: source.optional(),
  description: longText.optional(),
  dealType: dealType.optional(),
  nextStep: shortText.optional(),
  contactIds: z.array(id).max(50).optional(),
  /** Empresa primaria del deal. */
  companyId: id.nullish(),
  /** Otras empresas asociadas. */
  companyIds: z.array(id).max(20).optional(),
  ownerId: id.nullish(),
  custom: custom.optional(),
});

/** Alta desde la app: suma el motivo de ganado (la API v1 sigue con dealCreateSchema). */
export const dealSessionCreateSchema = dealCreateSchema.extend({
  wonReason: shortText.optional(),
});

export const dealUpdateSchema = dealCreateSchema
  .partial()
  .omit({ pipelineId: true, stageId: true })
  .extend({
    lostReason: shortText.optional(),
    wonReason: shortText.optional(),
    addContactIds: z.array(id).max(50).optional(),
    removeContactIds: z.array(id).max(50).optional(),
    /** true = amount manual aunque haya line items; false = recalcular desde line items. */
    amountOverride: z.boolean().optional(),
  });

export const dealMoveSchema = z.object({
  stageId: id,
  beforeId: id.nullish(),
  lostReason: shortText.optional(),
  /**
   * Propiedades que pide la etapa, completadas en el mismo paso: se guardan
   * en el deal antes de moverlo (los custom fields se suman a los que ya tiene).
   */
  fields: z
    .object({
      amount: z.number().min(0).optional(),
      closeDate: isoDate.nullish(),
      ownerId: id.nullish(),
      priority: priority.optional(),
      source: source.optional(),
      description: longText.optional(),
      custom: custom.optional(),
    })
    .optional(),
  /** Solo pregunta qué propiedades faltarían para entrar a la etapa; no mueve nada. */
  dryRun: z.boolean().optional(),
  /** "Deshacer" de un movimiento recién hecho: además de mover, borra del historial de etapas el paso equivocado. */
  undo: z.boolean().optional(),
});

// ---------- Activities ----------

export const activityCreateSchema = z.object({
  type: activityType,
  subject: shortText.optional(),
  /** Texto plano o, en notas con formato, markdown (lib/crm-note-format.ts). */
  body: z.string().trim().max(NOTE_MD_MAX).optional(),
  /** C1: 'md' = nota con formato (markdown saneado al guardar). Solo notas; el resto queda en 'text'. */
  bodyFormat: z.enum(NOTE_FORMATS).optional(),
  dueAt: isoDate.nullish(),
  direction: z.enum(['inbound', 'outbound']).optional(),
  outcome: shortText.optional(),
  /** Llamadas: '' = teléfono, 'whatsapp' = toque por WhatsApp. */
  channel: z.enum(CALL_CHANNELS).optional(),
  durationMin: z.number().int().min(0).nullish(),
  contactId: id.nullish(),
  companyId: id.nullish(),
  dealId: id.nullish(),
  /** Más contactos, empresas y deals además del principal (lib/crm-activity-links.ts). En la edición reemplazan los de ese tipo. */
  extraContactIds: z.array(id).max(20).nullish(),
  extraCompanyIds: z.array(id).max(20).nullish(),
  extraDealIds: z.array(id).max(20).nullish(),
  leadId: id.nullish(),
  ticketId: id.nullish(),
  objectRecordId: id.nullish(),
  projectId: id.nullish(),
  ownerId: id.nullish(),
  /** Solo tareas: diaria, semanal o mensual. */
  repeat: z.enum(TASK_REPEATS).optional(),
  /** Solo tareas: to-do (''), llamada o email por hacer. */
  taskKind: z.enum(TASK_KINDS).optional(),
  /** Solo tareas: '' (sin prioridad), low, medium o high. */
  priority: z.enum(TASK_PRIORITIES).optional(),
  /** Solo tareas: estado como en HubSpot; 'completed' la completa (lib/tasks-shared.ts). */
  status: z.enum(TASK_STATUSES).optional(),
  /** Solo tareas: la cola con nombre (lib/crm-task-queues.ts). */
  queueId: id.nullish(),
  /** Solo tareas: cuándo recordarle a quien la tiene (UTC). */
  reminderAt: isoDate.nullish(),
  /** Solo reuniones con fecha: emails a los que se manda la invitación de calendario (lib/crm-meeting-invite.ts); en la edición, vacío la cancela. */
  inviteTo: z.array(z.string().max(254)).max(10).nullish(),
  /** Zona horaria IANA con la que se escribe la fecha en el email de la invitación. */
  inviteTimeZone: z.string().max(64).nullish(),
});

export const activityUpdateSchema = activityCreateSchema.partial().extend({
  done: z.boolean().optional(),
  pinned: z.boolean().optional(),
});

export const taskProjectCreateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  color: z.string().trim().max(20).optional(),
  archived: z.boolean().optional(),
});

export const taskProjectUpdateSchema = taskProjectCreateSchema.partial();

/** Colas de tareas (A3): nombre y si la ve todo el workspace. */
export const taskQueueCreateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  shared: z.boolean().optional(),
});
export const taskQueueUpdateSchema = taskQueueCreateSchema.partial();

/** Edición en masa de tareas (A3): completar, reabrir, borrar o fijar una propiedad. */
export const taskBulkSchema = z.discriminatedUnion('action', [
  z.object({ action: z.enum(['complete', 'reopen', 'delete']), ids: z.array(id).min(1).max(500) }),
  z.object({
    action: z.literal('set_property'),
    ids: z.array(id).min(1).max(500),
    field: z.enum(['ownerId', 'priority', 'status', 'queueId', 'projectId', 'taskKind', 'dueDate']),
    value: z.union([z.string().max(100), z.null()]),
  }),
]);

/** Reuniones en masa (CRM › Reuniones): borrar, o fijar el resultado o el owner. */
export const meetingBulkSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('delete'), ids: z.array(id).min(1).max(500) }),
  z.object({
    action: z.literal('set_property'),
    ids: z.array(id).min(1).max(500),
    field: z.enum(['outcome', 'ownerId']),
    value: z.union([z.string().max(100), z.null()]),
  }),
]);

/** Llamadas en masa (CRM › Llamadas): las mismas acciones que Reuniones. El resultado es texto (los del workspace son libres). */
export const callBulkSchema = meetingBulkSchema;

// ---------- Lists ----------

/** Regla del filtro avanzado (lib/crm.ts FilterRule): campo, operador y valores. */
export const filterRuleSchema = z.object({
  f: z.string().trim().min(1).max(120),
  o: z.string().trim().min(1).max(20),
  v: z.string().max(500).optional(),
  v2: z.string().max(500).optional(),
});

export const listFilterSchema = z.object({
  q: shortText.optional(),
  lifecycle: lifecycleStage.optional(),
  leadStatus: leadStatus.optional(),
  source: source.optional(),
  /** Campos propios, actividad, tags y listas (ver CONTACT_ACTIVITY_FIELDS). */
  filters: z.array(filterRuleSchema).max(20).optional(),
  /** all = se cumplen todas (AND); any = alcanza con una (OR). */
  match: z.enum(['all', 'any']).optional(),
  /** Grupos anidados: cada grupo es un ítem más (unido con `match`) y une sus reglas con su propio Y u O. */
  groups: z
    .array(z.object({ filters: z.array(filterRuleSchema).min(1).max(20), match: z.enum(['all', 'any']).optional() }))
    .max(10)
    .optional(),
});

export const listCreateSchema = z.object({
  name,
  /** Objeto de la lista (como los segmentos de HubSpot), o `obj:<id>` para un objeto propio; no cambia después de crearla. */
  entity: z
    .union([z.enum(['contacts', 'companies', 'deals', 'tickets', 'leads']), z.string().regex(/^obj:[A-Za-z0-9-]{1,64}$/)])
    .optional(),
  kind: z.enum(['static', 'dynamic']).optional(),
  filter: listFilterSchema.optional(),
  /** Carpeta de la lista (lib/crm-list-folders.ts); null = sin carpeta. */
  folderId: id.nullable().optional(),
});

/** Nombre, filtro o carpeta: el objeto y el tipo de una lista no cambian después de crearla. */
export const listUpdateSchema = listCreateSchema.omit({ entity: true, kind: true }).partial();

/** Mover varias listas a una carpeta (PATCH /api/crm/lists). folderId null = sin carpeta. */
export const listMoveSchema = z.object({
  ids: z.array(id).min(1).max(500),
  folderId: id.nullable(),
});

export const listFolderCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  /** Carpeta que la contiene (subcarpeta); null o sin mandar = primer nivel. */
  parentId: id.nullable().optional(),
});

/** Renombrar y/o mover una carpeta: { id, name?, parentId? } (parentId null = al primer nivel). */
export const listFolderRenameSchema = z
  .object({
    id,
    name: z.string().trim().min(1).max(80).optional(),
    parentId: id.nullable().optional(),
  })
  .refine((v) => v.name !== undefined || v.parentId !== undefined, { message: 'name or parentId' });

/**
 * Registros para una lista estática: `recordIds` (contactos, empresas o deals,
 * según el objeto de la lista) o `contactIds`, el nombre de antes.
 */
export const listMembersFields = z.object({
  recordIds: z.array(id).min(1).max(1000).optional(),
  contactIds: z.array(id).min(1).max(1000).optional(),
});
const hasMemberIds = (b: { recordIds?: string[]; contactIds?: string[] }) => !!(b.recordIds ?? b.contactIds);
export const listMembersSchema = listMembersFields.refine(hasMemberIds, { message: 'recordIds is required', path: ['recordIds'] });
/** Lo mismo con la acción de la API v1 (agregar o sacar). */
export const listMembersActionSchema = listMembersFields
  .extend({ action: z.enum(['add', 'remove']).default('add') })
  .refine(hasMemberIds, { message: 'recordIds is required', path: ['recordIds'] });

/** Los ids del cuerpo de listMembersSchema. */
export function listMemberIds(b: { recordIds?: string[]; contactIds?: string[] }): string[] {
  return b.recordIds ?? b.contactIds ?? [];
}

// ---------- Saved reports ----------

export const REPORT_TYPES = [
  'overview',
  'funnel',
  'forecast',
  'journey',
  'source',
  'owner',
  'activity',
  'conversion',
] as const;

export const savedReportCreateSchema = z.object({
  name,
  reportType: z.enum(REPORT_TYPES),
  filters: z.record(z.string(), z.unknown()).optional(),
});

// ---------- Custom fields ----------

/** Entidad de un campo propio: las fijas, leads, tickets u `obj:<id>` (objeto propio; la ruta valida que exista). */
export const customFieldEntity = z.union([
  z.enum(['contacts', 'companies', 'deals', 'leads', 'tickets']),
  z.string().regex(/^obj:[A-Za-z0-9-]{1,64}$/),
]);

export const customFieldCreateSchema = z.object({
  entity: customFieldEntity,
  name: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-z][a-z0-9_]*$/, { message: 'invalid_name' }),
  label: name,
  type: z.enum(CRM_CUSTOM_FIELD_TYPES),
  /** select/multiselect: las opciones; currency: [código ISO de la moneda]. */
  options: z.array(shortText).max(100).optional(),
  position: z.number().int().min(0).optional(),
  /** Grupo de la propiedad ('' = sin grupo). */
  group: z.string().trim().max(80).optional(),
  /** Ayuda que se muestra junto al campo. */
  description: z.string().trim().max(500).optional(),
  /** Valor único entre los registros del objeto (solo admins; lib/crm-unique.ts). */
  isUnique: z.boolean().optional(),
  /**
   * Propiedad de cálculo o rollup (solo admins; lib/crm-calc-shared.ts): la
   * fórmula. El tipo lo pone el server según lo que da (número, moneda o fecha).
   */
  calc: z.record(z.string(), z.unknown()).optional(),
  /** Cómo se muestra el número de una propiedad calculada: número o moneda (con `currency`). */
  format: z.enum(['number', 'currency']).optional(),
  currency: z.string().trim().max(3).optional(),
});

export const customFieldUpdateSchema = customFieldCreateSchema.partial();

// ---------- Asociaciones ----------

const assocObject = z.enum(['contact', 'company', 'deal']);

export const associationSchema = z.object({
  fromType: assocObject,
  fromId: id,
  toType: assocObject,
  toId: id,
  /** Empresa primaria (contact ↔ company, deal ↔ company). */
  primary: z.boolean().optional(),
  /**
   * Label de contact ↔ company, deal ↔ contact o deal ↔ company ('' o null = sin label): una
   * clave de fábrica o `custom:<id>` (lib/crm-assoc-labels.ts lo valida).
   */
  label: z.string().trim().max(80).nullish(),
  /** Varias etiquetas (como HubSpot): reemplaza la lista entera ([] = ninguna); gana sobre `label`. */
  labels: z.array(z.string().trim().min(1).max(80)).max(10).nullish(),
});

export const associationRemoveSchema = associationSchema.omit({ primary: true, label: true, labels: true });

// ---------- Tags ----------

export const tagCreateSchema = z.object({
  name: z.string().trim().min(1).max(60),
  color: z.enum(TAG_COLORS).optional(),
});

export const tagUpdateSchema = tagCreateSchema.partial();

export const tagApplySchema = z.object({
  entity: z.enum(TAG_ENTITIES),
  ids: z.array(id).min(1).max(1000),
  action: z.enum(['add', 'remove']),
});

export const recordTagsSchema = z.object({
  entity: z.enum(TAG_ENTITIES),
  recordId: id,
  tagIds: z.array(id).max(50),
});

// ---------- Moneda ----------

export const crmSettingsSchema = z.object({
  baseCurrency: currency.optional(),
  quoteAcceptMovesDeal: z.boolean().optional(),
  /** Resultados de llamada (lib/crm-calls.ts); null vuelve a los de siempre. */
  callOutcomes: z.array(z.string().max(200)).max(MAX_CALL_OUTCOMES).nullable().optional(),
  /** Resultados de WhatsApp, con las mismas reglas. */
  whatsappOutcomes: z.array(z.string().max(200)).max(MAX_CALL_OUTCOMES).nullable().optional(),
  /** Lifecycle automático con los deals (Opportunity al crear, Customer al ganar). */
  lifecycleAuto: z.boolean().optional(),
  /** Crear y asociar la empresa desde el dominio del email de un contacto. */
  autoCreateCompany: z.boolean().optional(),
});

export const exchangeRateSchema = z.object({
  currency,
  rate: z.number().positive().max(1e9),
});

// ---------- Productos, line items, quotes ----------

const money = z.number().min(0).max(1e12);

export const productCreateSchema = z.object({
  name,
  sku: z.string().trim().max(100).optional(),
  description: longText.optional(),
  price: money.optional(),
  currency: currency.optional(),
  recurring: z.enum(RECURRING_INTERVALS).optional(),
  taxPct: percent.optional(),
  /** Costo de una unidad, en la moneda del producto; null lo borra. */
  unitCost: money.nullish(),
  /** Carpeta del catálogo (una del workspace); null lo saca de su carpeta. */
  folderId: id.nullish(),
  /** Precio en otras monedas, { "EUR": 90 } (hasta 20); reemplaza la lista. La moneda principal se ignora. */
  prices: z
    .record(z.string().regex(/^[A-Za-z]{3}$/, { message: 'invalid_currency' }), money)
    .refine((v) => Object.keys(v).length <= 20, { message: 'too_many_prices' })
    .optional(),
  active: z.boolean().optional(),
});

/** Carpeta del catálogo de productos: { name }. */
export const productFolderCreateSchema = z.object({ name: z.string().trim().min(1).max(80) });

/** Renombrar una carpeta del catálogo: { id, name }. */
export const productFolderRenameSchema = z.object({ id, name: z.string().trim().min(1).max(80) });

export const productUpdateSchema = productCreateSchema.partial();

export const lineItemCreateSchema = z.object({
  /** De un producto del catálogo (copia nombre, precio e impuesto) o custom (sin productId). */
  productId: id.nullish(),
  name: shortText.optional(),
  sku: z.string().trim().max(100).optional(),
  description: longText.optional(),
  quantity: z.number().positive().max(1e9).optional(),
  unitPrice: money.optional(),
  discountPct: percent.optional(),
  /** Descuento fijo por unidad en la moneda del deal (como el "Unit discount" de HubSpot); 0 lo saca. */
  discountAmount: money.optional(),
  /** Plazo en meses de una línea recurrente (1 a 120); null = un período. */
  termMonths: z.number().int().min(1).max(120).nullish(),
  taxPct: percent.optional(),
  /** Costo de una unidad en la moneda del deal (sin él, el del producto); null lo borra. */
  unitCost: money.nullish(),
  recurring: z.enum(RECURRING_INTERVALS).optional(),
  position: z.number().int().min(0).optional(),
});

export const lineItemUpdateSchema = lineItemCreateSchema.omit({ productId: true }).partial();

const quoteFields = {
  title: shortText.optional(),
  expiresAt: dateOnly.nullish(),
  terms: longText.optional(),
  notes: longText.optional(),
  senderName: shortText.optional(),
  senderEmail: email.optional(),
  senderCompany: shortText.optional(),
  recipientName: shortText.optional(),
  recipientEmail: email.optional(),
  recipientCompany: shortText.optional(),
};

export const quoteCreateSchema = z.object({ dealId: id, ...quoteFields });

export const quoteUpdateSchema = z.object({
  ...quoteFields,
  /** Vuelve a tomar los line items actuales del deal (solo borradores). */
  refreshItems: z.boolean().optional(),
  /** 'sent' publica el link (draft → sent). */
  status: z.literal('sent').optional(),
  /** Cobrar con Stripe Checkout después de firmar. */
  collectPayment: z.boolean().optional(),
});

export const quoteRespondSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('accept'),
    name: z.string().trim().min(1).max(200),
    agree: z.literal(true),
    email: z.string().trim().max(320).email().optional().or(z.literal('')),
    /** Firma dibujada: data URL JPEG. */
    signature: z.string().max(300_000).optional(),
  }),
  z.object({
    action: z.literal('decline'),
    reason: z.string().trim().max(1000).optional(),
  }),
]);

// ---------- Import ----------

export const importContactRowSchema = z.object({
  /** Record ID de un registro de este workspace (lib/crm-import.ts: la fila lo actualiza). */
  recordId: z.string().trim().max(64).optional(),
  firstName: shortText.optional(),
  lastName: shortText.optional(),
  email: email.optional(),
  phone: shortText.optional(),
  jobTitle: shortText.optional(),
  website: shortText.optional(),
  city: shortText.optional(),
  country: shortText.optional(),
  mobilePhone: shortText.optional(),
  streetAddress: shortText.optional(),
  state: shortText.optional(),
  postalCode: shortText.optional(),
  /** Texto del archivo: lib/crm-import.ts la valida (una que no existe se ignora con un aviso). */
  timeZone: z.string().trim().max(64).optional(),
  linkedinUrl: shortText.optional(),
  /** Clave o nombre de una opción del workspace (lib/crm-import.ts la resuelve; una desconocida se ignora). */
  lifecycleStage: z.string().trim().max(80).optional(),
  leadStatus: z.string().trim().max(80).optional(),
  // Origen: el texto del archivo; el import lo busca por clave o nombre entre las opciones del workspace.
  source: z.string().trim().max(80).optional(),
  /** Email (o nombre) de una persona del workspace. */
  ownerEmail: shortText.optional(),
  /** Empresa a asociar como primaria (se busca por dominio, luego nombre; se crea si falta). */
  companyName: shortText.optional(),
  companyDomain: shortText.optional(),
});

export const importCompanyRowSchema = z.object({
  /** Record ID de un registro de este workspace (lib/crm-import.ts: la fila lo actualiza). */
  recordId: z.string().trim().max(64).optional(),
  name: shortText.optional(),
  domain: shortText.optional(),
  industry: shortText.optional(),
  employees: z.number().int().min(0).nullish(),
  phone: shortText.optional(),
  website: shortText.optional(),
  city: shortText.optional(),
  country: shortText.optional(),
  /** Texto del archivo: lib/crm-import.ts los interpreta (uno que no se entiende se ignora con un aviso). */
  annualRevenue: z.string().trim().max(60).optional(),
  companyType: z.string().trim().max(60).optional(),
  streetAddress: shortText.optional(),
  state: shortText.optional(),
  postalCode: shortText.optional(),
  timeZone: z.string().trim().max(64).optional(),
  lifecycleStage: z.string().trim().max(80).optional(),
  ownerEmail: shortText.optional(),
  /** Empresa madre (solo si ya existe). */
  parentCompanyName: shortText.optional(),
  parentCompanyDomain: shortText.optional(),
});

/** Deals: montos y fechas llegan crudos; lib/crm-import.ts los interpreta. */
export const importDealRowSchema = z.object({
  /** Record ID de un registro de este workspace (lib/crm-import.ts: la fila lo actualiza). */
  recordId: z.string().trim().max(64).optional(),
  name: shortText.optional(),
  pipeline: shortText.optional(),
  stage: shortText.optional(),
  amount: z.string().trim().max(60).optional(),
  currency: currency.optional(),
  closeDate: z.string().trim().max(60).optional(),
  ownerEmail: shortText.optional(),
  // Prioridad y origen: el texto del archivo; el import los busca por clave o nombre entre las opciones del workspace.
  priority: z.string().trim().max(80).optional(),
  source: z.string().trim().max(80).optional(),
  description: longText.optional(),
  /** Tipo de deal tal como viene ("New Business"); lib/crm-import.ts lo normaliza. */
  dealType: shortText.optional(),
  nextStep: shortText.optional(),
  wonReason: shortText.optional(),
  companyName: shortText.optional(),
  companyDomain: shortText.optional(),
  /** Uno o más emails ("Jane (jane@x.com); bob@y.com"). */
  contactEmail: shortText.optional(),
});

/** Fila de tickets del import CSV (lib/crm-import.ts importTickets): texto; la lib busca etapa, prioridad y fuente. */
export const importTicketRowSchema = z.object({
  recordId: z.string().trim().max(64).optional(),
  name: shortText.optional(),
  description: longText.optional(),
  pipeline: shortText.optional(),
  stage: shortText.optional(),
  priority: z.string().trim().max(80).optional(),
  source: z.string().trim().max(80).optional(),
  ownerEmail: shortText.optional(),
  contactEmail: shortText.optional(),
  companyName: shortText.optional(),
  companyDomain: shortText.optional(),
});

/**
 * Fila de actividades del import CSV (lib/crm-import-activities.ts): texto; la lib interpreta el tipo, la
 * fecha, la dirección, el resultado, la duración y el estado, y busca los registros a asociar.
 */
export const importActivityRowSchema = z.object({
  recordId: z.string().trim().max(64).optional(),
  activityType: z.string().trim().max(80).optional(),
  subject: shortText.optional(),
  body: z.string().trim().max(20_000).optional(),
  activityDate: z.string().trim().max(80).optional(),
  taskStatus: z.string().trim().max(80).optional(),
  direction: z.string().trim().max(80).optional(),
  outcome: z.string().trim().max(80).optional(),
  duration: z.string().trim().max(80).optional(),
  ownerEmail: shortText.optional(),
  /** Uno o varios, separados por ";", "," o espacios. */
  contactRecordId: z.string().trim().max(2000).optional(),
  contactEmail: z.string().trim().max(5000).optional(),
  /** Uno o varios, separados por ";", "," o espacios. */
  companyRecordId: z.string().trim().max(2000).optional(),
  companyName: z.string().trim().max(5000).optional(),
  companyDomain: z.string().trim().max(5000).optional(),
  /** Uno o varios, separados por ";", "," o espacios. */
  dealRecordId: z.string().trim().max(2000).optional(),
  dealName: z.string().trim().max(5000).optional(),
});

export const importPresetCreateSchema = z.object({
  entity: z.enum(['contacts', 'companies', 'deals', 'tickets', 'activities']),
  name: z.string().trim().min(1).max(100),
  mapping: z.record(z.string().max(200), z.string().max(120)),
});

export const importContactsSchema = z.object({
  mode: z.enum(['skip', 'update']),
  rows: z.array(importContactRowSchema).min(1).max(5000),
});

export const importCompaniesSchema = z.object({
  mode: z.enum(['skip', 'update']),
  rows: z.array(importCompanyRowSchema).min(1).max(5000),
});

// ---------- Tipos inferidos ----------

export type ContactCreatePayload = z.infer<typeof contactCreateSchema>;
export type ContactUpdatePayload = z.infer<typeof contactUpdateSchema>;
export type ContactBulkUpdatePayload = z.infer<typeof contactBulkUpdateSchema>;
export type ContactMergePayload = z.infer<typeof contactMergeSchema>;
export type CompanyCreatePayload = z.infer<typeof companyCreateSchema>;
export type CompanyUpdatePayload = z.infer<typeof companyUpdateSchema>;
export type PipelineCreatePayload = z.infer<typeof pipelineCreateSchema>;
export type StageCreatePayload = z.infer<typeof stageCreateSchema>;
export type StageUpdatePayload = z.infer<typeof stageUpdateSchema>;
export type StagesReorderPayload = z.infer<typeof stagesReorderSchema>;
export type DealCreatePayload = z.infer<typeof dealCreateSchema>;
export type DealUpdatePayload = z.infer<typeof dealUpdateSchema>;
export type DealMovePayload = z.infer<typeof dealMoveSchema>;
export type ActivityCreatePayload = z.infer<typeof activityCreateSchema>;
export type ActivityUpdatePayload = z.infer<typeof activityUpdateSchema>;
export type TaskProjectCreatePayload = z.infer<typeof taskProjectCreateSchema>;
export type TaskProjectUpdatePayload = z.infer<typeof taskProjectUpdateSchema>;
export type ListCreatePayload = z.infer<typeof listCreateSchema>;
export type ListUpdatePayload = z.infer<typeof listUpdateSchema>;
export type ListMembersPayload = z.infer<typeof listMembersSchema>;
export type CustomFieldCreatePayload = z.infer<typeof customFieldCreateSchema>;
export type CustomFieldUpdatePayload = z.infer<typeof customFieldUpdateSchema>;
export type ImportContactsPayload = z.infer<typeof importContactsSchema>;
export type ImportCompaniesPayload = z.infer<typeof importCompaniesSchema>;

// ---------- Equipos, visibilidad, round-robin y cuotas (bloque 5) ----------

export const visibilitySchema = z
  .object({
    visibility: z.enum(['all', 'mine', 'team']).optional(),
    /** Qué editan y qué borran los members (lib/crm-record-access.ts); nunca más que lo que ven. */
    edit: z.enum(['all', 'team', 'mine', 'none']).optional(),
    delete: z.enum(['all', 'team', 'mine', 'none']).optional(),
    /**
     * Nivel propio de edición y borrado de un objeto, como los permisos por objeto de HubSpot
     * (lib/crm-record-access.ts): null = volver al de todos; lo que no viene queda como estaba.
     */
    objects: z
      .partialRecord(
        z.enum(['contact', 'company', 'deal', 'lead', 'ticket']),
        z.object({
          edit: z.enum(['all', 'team', 'mine', 'none']).nullable().optional(),
          delete: z.enum(['all', 'team', 'mine', 'none']).nullable().optional(),
        }),
      )
      .optional(),
  })
  .refine((v) => v.visibility !== undefined || v.edit !== undefined || v.delete !== undefined || (v.objects && Object.keys(v.objects).length > 0), {
    message: 'empty',
  });

/**
 * Excepción de acceso de una persona (lib/crm-member-access.ts): cada nivel es
 * opcional y null vuelve al de todos los members.
 */
export const memberAccessSchema = z
  .object({
    personId: z.string().min(1).max(200),
    visibility: z.enum(['all', 'mine', 'team']).nullable().optional(),
    edit: z.enum(['all', 'team', 'mine', 'none']).nullable().optional(),
    delete: z.enum(['all', 'team', 'mine', 'none']).nullable().optional(),
  })
  .refine((v) => v.visibility !== undefined || v.edit !== undefined || v.delete !== undefined, { message: 'empty' });

export const salesTeamCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  members: z.array(id).max(200).optional(),
  /** Equipo de venta padre; null lo deja de primer nivel. */
  parentId: id.nullable().optional(),
});
export const salesTeamUpdateSchema = salesTeamCreateSchema.partial().extend({
  /** Personas (miembros del equipo) para las que este pasa a ser su equipo principal. */
  primaryFor: z.array(id).max(200).optional(),
});

export const assignmentRuleSchema = z.object({
  enabled: z.boolean(),
  sources: z.array(z.enum(['form', 'chat', 'cal', 'import', 'api'])).max(5),
  pool: z.array(id).max(200),
});

export const availabilitySchema = z.object({ personId: id, available: z.boolean() });

export const quotaUpsertSchema = z.object({
  personId: id,
  metric: z.enum(['won_value', 'won_count', 'meetings']),
  period: z.enum(['month', 'quarter']),
  target: z.number().min(0).max(1e12),
});

// ---------- Objetos propios, leads y permisos por campo (072) ----------

const label = z.string().trim().min(1).max(80);

export const objectCreateSchema = z.object({
  singular: label,
  plural: label,
  /** Label de la propiedad primaria (nombre de cada registro). */
  primaryLabel: z.string().trim().max(80).optional(),
  description: shortText.optional(),
});
export const objectUpdateSchema = objectCreateSchema.partial();

export const objectRecordCreateSchema = z.object({
  name,
  ownerId: id.nullish(),
  custom: custom.optional(),
});
export const objectRecordUpdateSchema = objectRecordCreateSchema.partial();

export const objectLinkSchema = z.object({
  entity: z.enum(['contact', 'company', 'deal', 'lead', 'ticket', 'record']),
  entityId: id,
});

/** Las etiquetas de un vínculo de registro de objeto propio (PATCH /api/crm/records/:id/links). */
export const objectLinkLabelsSchema = objectLinkSchema.extend({
  labels: z.array(z.string().trim().max(80)).max(10),
});

export const leadStageKind = z.enum(['open', 'qualified', 'disqualified']);

export const leadCreateSchema = z.object({
  name: shortText.optional(),
  ownerId: id.nullish(),
  stageId: id.optional(),
  contactId: id.nullish(),
  companyId: id.nullish(),
  source: z.union([source, z.literal('')]).optional(),
  custom: custom.optional(),
});
export const leadUpdateSchema = leadCreateSchema
  .extend({
    disqualifyReason: shortText.optional(),
    position: z.number().finite().optional(),
  })
  .partial();

export const leadConvertSchema = z.object({
  pipelineId: id.optional(),
  stageId: id.optional(),
  dealName: shortText.optional(),
  amount: amount.optional(),
  currency: currency.optional(),
  closeDate: dateOnly.nullish(),
});

export const leadStageCreateSchema = z.object({ name, kind: leadStageKind.optional() });
export const leadStageUpdateSchema = z.object({
  name: name.optional(),
  kind: leadStageKind.optional(),
  position: z.number().int().min(0).max(1000).optional(),
});

// ---------- Tickets (lib/crm-tickets.ts) ----------

export const ticketStageKind = z.enum(TICKET_STAGE_KINDS);

export const ticketCreateSchema = z.object({
  name,
  description: longText.optional(),
  ownerId: id.nullish(),
  pipelineId: id.optional(),
  stageId: id.optional(),
  priority: z.union([z.enum(CRM_TICKET_PRIORITIES), z.literal('')]).optional(),
  source: z.union([z.enum(CRM_TICKET_SOURCES), z.literal('')]).optional(),
  contactId: id.nullish(),
  companyId: id.nullish(),
  dealId: id.nullish(),
  custom: custom.optional(),
});
export const ticketUpdateSchema = ticketCreateSchema.extend({ position: z.number().finite().optional() }).partial();

export const ticketStageCreateSchema = z.object({ name, kind: ticketStageKind.optional(), pipelineId: id.optional() });
export const ticketPipelineCreateSchema = z.object({
  name,
  /** Etapas con las que nace (sin ellas, las de fábrica en inglés). */
  stages: z.array(z.object({ name, kind: ticketStageKind.optional() })).min(1).max(30).optional(),
});
export const ticketPipelineUpdateSchema = z.object({
  name: name.optional(),
  position: z.number().int().min(0).max(1000).optional(),
});
export const ticketStageUpdateSchema = z.object({
  name: name.optional(),
  kind: ticketStageKind.optional(),
  position: z.number().int().min(0).max(1000).optional(),
});

export const fieldPermissionsSchema = z.object({
  rules: z
    .array(
      z.object({
        subject: z.string().regex(/^(role:member|team:[A-Za-z0-9_-]{1,64})$/),
        access: z.enum(['read', 'hidden']),
      }),
    )
    .max(50),
});

/** Lógica condicional de propiedades (lib/crm-property-conditions.ts). */
const conditionFieldName = z.string().regex(/^[a-z][a-z0-9_]*$/).max(64);
export const propertyConditionSchema = z.object({
  entity: z.enum(['contacts', 'companies', 'deals']),
  controller: conditionFieldName,
  values: z.array(z.string().min(1).max(200)).min(1).max(200),
  dependent: conditionFieldName,
  options: z.array(z.string().min(1).max(200)).max(200).nullable().optional(),
});
export const propertyConditionPatchSchema = propertyConditionSchema.extend({ id: z.string().min(1).max(80) });

// ---------- Opciones de Lifecycle y Lead status (C2) ----------

const optionProperty = z.enum(OPTION_PROPERTIES);
const optionValue = z.string().regex(OPTION_VALUE_RE);

/** Renombrar una propiedad de fábrica de contactos, empresas o deals; `label` vacío vuelve al nombre de siempre. */
export const propertyLabelSchema = z.object({
  entity: z.enum(LABEL_ENTITIES),
  property: z.string().trim().min(1).max(40),
  label: z.string().max(MAX_PROPERTY_LABEL * 2),
});

/** Ajustes › Datos › Opciones: agregar, renombrar, archivar o restaurar y ordenar. */
export const propertyOptionsSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('add'), property: optionProperty, label: z.string().trim().min(1).max(MAX_OPTION_LABEL) }),
  z.object({
    action: z.literal('update'),
    property: optionProperty,
    value: optionValue,
    label: z.string().trim().max(MAX_OPTION_LABEL).optional(),
    archived: z.boolean().optional(),
  }),
  z.object({ action: z.literal('reorder'), property: optionProperty, values: z.array(optionValue).min(1).max(100) }),
]);

const propertyGroupEntity = z.enum(['contacts', 'companies', 'deals', 'leads', 'tickets']);

/** Grupos de propiedades (lib/crm-property-groups.ts): renombrar o mover un lugar (una cosa por vez). */
export const propertyGroupPatchSchema = z
  .object({
    entity: propertyGroupEntity,
    name: z.string().trim().min(1).max(80),
    rename: z.string().trim().min(1).max(80).optional(),
    move: z.enum(['up', 'down']).optional(),
  })
  .refine((v) => (v.rename === undefined) !== (v.move === undefined), { message: 'one_action' });

/** Borrar un grupo: sus propiedades pasan a `moveTo` (otro grupo) o quedan sin grupo. */
export const propertyGroupDeleteSchema = z.object({
  entity: propertyGroupEntity,
  name: z.string().trim().min(1).max(80),
  moveTo: z.string().trim().max(80).optional(),
});
