/**
 * CRM email de ventas — schemas zod de las rutas (templates, secuencias,
 * inscripciones, settings y borrador con IA).
 */
import { z } from 'zod';

const id = z.string().min(1).max(64);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'invalid_time' });

export const templateCreateSchema = z.object({
  kind: z.enum(['template', 'snippet']).optional(),
  name: z.string().trim().min(1).max(200),
  subject: z.string().trim().max(500).optional(),
  body: z.string().max(20000).optional(),
  /** 'md' = el cuerpo es markdown (negrita, cursiva, listas, links). Sin esto, texto plano. */
  bodyFormat: z.enum(['text', 'md']).optional(),
});

export const templateUpdateSchema = templateCreateSchema.omit({ kind: true }).partial();

export const templatePreviewSchema = z.object({
  subject: z.string().max(500).optional(),
  body: z.string().max(20000).optional(),
  /** 'md': el cuerpo es markdown y los valores de las variables entran como texto literal. */
  bodyFormat: z.enum(['text', 'md']).optional(),
  contactId: id.optional(),
  dealId: id.optional(),
});

export const sequenceStepSchema = z.object({
  id: id.optional(),
  type: z.enum(['email', 'task', 'wait']),
  waitDays: z.number().int().min(0).max(365).optional(),
  templateId: id.nullish(),
  subject: z.string().trim().max(500).optional(),
  body: z.string().max(20000).optional(),
  newThread: z.boolean().optional(),
});

export const sequenceCreateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  timezone: z.string().trim().max(64).optional(),
  windowStart: hhmm.optional(),
  windowEnd: hhmm.optional(),
  businessDays: z.boolean().optional(),
  steps: z.array(sequenceStepSchema).max(30).optional(),
});

export const sequenceUpdateSchema = sequenceCreateSchema.partial();

export const enrollSchema = z.object({
  contactIds: z.array(id).min(1).max(500),
  senderId: id.optional(),
});

export const unenrollSchema = z.object({
  contactId: id,
});

export const enrollmentActionSchema = z.object({
  action: z.enum(['pause', 'resume', 'exit']),
});

/**
 * Lo que cada persona configura para sus emails: su lista "Nunca registrar" (reemplaza la lista entera) y su firma
 * (lib/crm-email-signature.ts; vacía la borra). Va lo que cambia.
 */
export const personalEmailSettingsSchema = z
  .object({
    neverLog: z.array(z.string().max(300)).max(2000).optional(),
    signature: z.string().max(4000).optional(),
    /** 'md': la firma viene del editor con formato (negrita, cursiva, links). Sin él, texto plano. */
    signatureFormat: z.enum(['text', 'md']).optional(),
  })
  .refine((v) => v.neverLog !== undefined || v.signature !== undefined, { message: 'empty' });

export const emailSettingsSchema = z
  .object({
    trackingEnabled: z.boolean().optional(),
    /** Lista "Nunca registrar": direcciones y dominios (lib/crm-email-never-log.ts). */
    neverLog: z.array(z.string().max(300)).max(2000).optional(),
    /** Dirección BCC: destinatarios que no son contactos se crean o se ignoran (lib/crm-bcc.ts). */
    bccUnknown: z.enum(['create', 'ignore']).optional(),
    /** Dirección BCC: el email se asocia al negocio abierto más reciente del contacto o a ninguno (lib/crm-bcc.ts). */
    bccDeal: z.enum(['recent_open', 'none']).optional(),
  })
  .refine((v) => v.trackingEnabled !== undefined || v.neverLog !== undefined || v.bccUnknown !== undefined || v.bccDeal !== undefined, {
    message: 'empty',
  });

export const aiDraftSchema = z.object({
  contactId: id,
  instructions: z.string().trim().max(2000).optional(),
  subject: z.string().trim().max(500).optional(),
});
