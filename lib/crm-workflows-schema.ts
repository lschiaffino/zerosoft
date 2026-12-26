/**
 * CRM Workflows — schemas zod para payloads de API.
 */
import { z } from 'zod';
import { TRIGGER_TYPES, ACTION_TYPES } from './crm-workflows';
import { BRANCH_OPS, CONDITION_ENTITIES, CRITERIA_TRIGGER, MAX_FILTERS, MAX_FILTER_GROUPS } from './crm-workflow-rules';

const id = z.string().min(1).max(64);
const shortText = z.string().trim().max(500);
const longText = z.string().trim().max(20000);

const triggerType = z.enum(TRIGGER_TYPES);
const actionType = z.enum(ACTION_TYPES);

const configRecord = z.record(z.string(), z.unknown());

const triggerSchema = z.object({
  id: id.optional(),
  type: triggerType,
  config: configRecord.optional(),
  position: z.number().int().min(0).optional(),
});

const actionSchema = z.object({
  id: id.optional(),
  type: actionType,
  config: configRecord.optional(),
  position: z.number().int().min(0).optional(),
});

const conditionSchema = z.object({
  entity: z.enum(CONDITION_ENTITIES),
  field: z.string().trim().min(1).max(100),
  op: z.enum(BRANCH_OPS),
  value: z.string().max(500).optional(),
  /** Grupo O (0 = el primero): todas las de un grupo, alcanza con un grupo. */
  group: z.number().int().min(0).max(MAX_FILTER_GROUPS - 1).optional(),
});

/**
 * "El registro cumple los criterios" necesita al menos un criterio (los
 * filtros de inscripción): sin ninguno inscribiría cualquier registro.
 */
function criteriaHaveFilters(w: { triggers?: Array<{ type: string }>; settings?: { filters?: unknown[] } }): boolean {
  if (!w.triggers?.some((t) => t.type === CRITERIA_TRIGGER)) return true;
  return (w.settings?.filters?.length ?? 0) > 0;
}

/** Inscripción: reinscripción y filtros (todos los de un grupo; alcanza con un grupo). */
const settingsSchema = z.object({
  reenroll: z.boolean().optional(),
  filters: z.array(conditionSchema).max(MAX_FILTERS).optional(),
});

export const workflowCreateSchema = z
  .object({
    name: shortText,
    enabled: z.boolean().optional(),
    settings: settingsSchema.optional(),
    triggers: z.array(triggerSchema).min(1).max(10),
    // Sin acciones solo como borrador (creación rápida: nombre + trigger → editor).
    actions: z.array(actionSchema).max(20),
  })
  .refine((w) => w.actions.length > 0 || w.enabled === false, {
    message: 'actions_required',
    path: ['actions'],
  })
  .refine(criteriaHaveFilters, { message: 'criteria_required', path: ['settings', 'filters'] });

export const workflowUpdateSchema = z
  .object({
    name: shortText.optional(),
    enabled: z.boolean().optional(),
    settings: settingsSchema.optional(),
    triggers: z.array(triggerSchema).min(1).max(10).optional(),
    actions: z.array(actionSchema).min(1).max(20).optional(),
  })
  .refine((w) => w.settings === undefined || criteriaHaveFilters(w), { message: 'criteria_required', path: ['settings', 'filters'] });

export const workflowToggleSchema = z.object({
  enabled: z.boolean(),
});

export const sendCrmEmailSchema = z.object({
  /** Desde un ticket: va a uno de sus contactos y queda en el timeline del ticket; los adjuntos son archivos del ticket. */
  recordType: z.enum(['contact', 'company', 'deal', 'ticket']),
  recordId: id,
  /** Una o varias direcciones separadas por coma. */
  to: z.string().trim().min(1).max(2000),
  /** Con copia y con copia oculta: listas separadas por coma. */
  cc: z.string().trim().max(2000).optional(),
  bcc: z.string().trim().max(2000).optional(),
  subject: shortText,
  body: longText,
  /** 'md': el cuerpo es markdown (negrita, cursiva, listas, links con texto) y sale con ese formato. Sin él, texto plano. */
  bodyFormat: z.enum(['text', 'md']).optional(),
  /** Agrega la firma de quien envía (CRM › Ajustes › Integraciones › Firma de email). */
  signature: z.boolean().optional(),
  /** Archivos del registro para adjuntar: ids de su tarjeta Archivos (hasta 10, 15 MB en total). */
  attachments: z.array(id).max(10).optional(),
  /** Tracking de aperturas/clicks para este email (default: setting del workspace). */
  tracking: z.boolean().optional(),
  /** Responder dentro de un thread existente (thread id del timeline). */
  threadId: z.string().max(200).optional(),
  /** Enviar más tarde: instante ISO (al menos un minuto en el futuro, como mucho un año). Sin él, sale ya. */
  sendAt: z.string().trim().max(40).optional(),
});

/** Email programado: cambiar la hora o mandarlo ya (PATCH /api/crm/emails/scheduled). Una de las dos cosas. */
export const scheduledEmailPatchSchema = z
  .object({
    id,
    sendAt: z.string().trim().min(1).max(40).optional(),
    sendNow: z.literal(true).optional(),
  })
  .refine((d) => (d.sendAt === undefined) !== (d.sendNow === undefined), { message: 'send_at_or_send_now' });

// ---------- Tipos inferidos ----------

export type WorkflowCreatePayload = z.infer<typeof workflowCreateSchema>;
export type WorkflowUpdatePayload = z.infer<typeof workflowUpdateSchema>;
export type WorkflowTogglePayload = z.infer<typeof workflowToggleSchema>;
export type SendCrmEmailPayload = z.infer<typeof sendCrmEmailSchema>;
