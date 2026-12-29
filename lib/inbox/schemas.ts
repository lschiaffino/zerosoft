/** Inbox: esquemas de entrada de las rutas API. */
import { z } from 'zod';
import type { ThreadAction } from './core';
import { INBOX_VIEWS, LIMITS } from './types';
import { ZERO_AGES } from './zero-rules';

const id = z.string().min(1).max(60);
const iso = z.string().min(1).max(40);

/** Bloquear o desbloquear a un remitente de correo (lib/inbox/subscriptions.ts). */
export const subscriptionOpSchema = z.object({ op: z.enum(['block', 'unblock']), handle: z.string().trim().min(3).max(254) });
/** Una mención: teléfono (dígitos), "<lid>@lid" (quien en el grupo solo se ve por su lid) o "all" (todo el grupo). */
const MENTION_ID = /^(\d{6,16}|\d{5,20}@lid|all)$/;

export const actionSchema: z.ZodType<ThreadAction> = z.discriminatedUnion('action', [
  z.object({ action: z.enum(['done', 'undone', 'read', 'unread', 'pin', 'unpin', 'favorite', 'unfavorite', 'vip', 'unvip', 'archive', 'unarchive', 'unsnooze', 'clearFollowUp', 'seen']) }),
  z.object({ action: z.literal('snooze'), until: iso }),
  z.object({ action: z.literal('followUp'), at: iso }),
  z.object({ action: z.literal('mute'), until: iso.nullable() }),
  z.object({ action: z.literal('keepArchived'), on: z.boolean() }),
  z.object({ action: z.enum(['addFolder', 'removeFolder']), folderId: id }),
]) as z.ZodType<ThreadAction>;

export const bulkActionSchema = z.object({ ids: z.array(id).min(1).max(500) }).and(actionSchema);

/**
 * Llegar a cero (lib/inbox/zero.ts): marcar Hecho los chats de una vista o carpeta más viejos que el corte. Con
 * `dryRun`, solo cuántos serían.
 */
export const zeroSchema = z.object({
  zero: z.enum(ZERO_AGES),
  view: z.enum(INBOX_VIEWS),
  folder: id.optional(),
  account: id.optional(),
  dryRun: z.boolean().optional(),
});

/** Sacar de Inbox, recuperar o borrar del todo uno sacado (lib/inbox/removed.ts). */
export const removedActionSchema = z.object({ ids: z.array(id).min(1).max(500), action: z.enum(['remove', 'restore', 'purge']) });

/** Correo a la papelera o reportado como spam (lib/inbox/email-bin.ts). Recuperar es 'restore' de removedActionSchema. */
export const emailBinSchema = z.object({ ids: z.array(id).min(1).max(500), action: z.enum(['trash', 'spam']) });

export const threadPatchSchema = z.union([
  actionSchema,
  z.object({ draft: z.string().max(LIMITS.draft) }),
  z.object({ notes: z.string().max(LIMITS.notes) }),
  z.object({ title: z.string().min(1).max(200) }),
  /** "Vaciar chat" de WhatsApp (lib/inbox/clear.ts): borra los mensajes acá; con keepStarred se quedan los destacados. */
  z.object({ clear: z.literal(true), keepStarred: z.boolean().optional() }),
]);

/** Archivos subidos (/api/inbox/upload o directo al storage) para mandar con un correo: hasta 10. */
const emailUploads = z
  .array(z.object({ url: z.string().min(1).max(2000), name: z.string().min(1).max(200), type: z.string().max(100).default('application/octet-stream') }))
  .max(10);

/** Correo: desde qué dirección de la cuenta sale la respuesta (un alias "Enviar como"; lib/inbox/send-as.ts). */
const replyFrom = z.string().trim().email().max(320).optional();
/** Correo: direcciones de la respuesta que salen en Cco (moveToBcc). */
const replyBccSend = z.array(z.string().trim().email().max(320)).max(20).optional();

export const sendSchema = z.object({
  /** Vacío solo en un correo con adjuntos. */
  body: z.string().max(LIMITS.message),
  /** Correo: los archivos a adjuntar. */
  attachments: emailUploads.optional(),
  /** Correo: confirmación de lectura de este correo (sin el campo, la de la cuenta; lib/inbox/read-receipts.ts). */
  receipts: z.boolean().optional(),
  /** Correo: false responde solo a quien escribió; sin el campo, a todos (lib/inbox/reply-recipients.ts). */
  replyAll: z.boolean().optional(),
  /** Correo: direcciones de la respuesta que salen en copia oculta (quien hizo una presentación; moveToBcc). */
  bcc: replyBccSend,
  /** Correo: el alias "Enviar como" de la cuenta desde el que sale la respuesta (lib/inbox/send-as.ts). */
  from: replyFrom,
  sendAt: iso.optional(),
  replyTo: id.optional(),
  /** Teléfonos mencionados, "<lid>@lid" (quien solo se ve por su lid) y "all" ("@all": todo el grupo; lib/wa-mention-all.ts). */
  mentions: z.array(z.string().regex(MENTION_ID)).max(50).optional(),
  /** false: WhatsApp sin vista previa del link (la persona la sacó en el composer). */
  linkPreview: z.boolean().optional(),
  /** Id que puso la pantalla al mandar: vuelve en meta.cid y reemplaza su burbuja provisoria (lib/optimistic-send.ts). */
  clientId: z
    .string()
    .regex(/^[\w-]{8,40}$/)
    .optional(),
});

/** Encuesta, tarjetas de contacto o evento de WhatsApp (el menú + del chat). Una de las tres. */
export const sendCardSchema = z.union([
  z.object({
    poll: z.object({
      question: z.string().trim().min(1).max(255),
      options: z.array(z.string().trim().min(1).max(100)).min(2).max(12),
      multi: z.boolean().optional(),
    }),
    clientId: z.string().regex(/^[\w-]{8,40}$/).optional(),
  }),
  z.object({
    contacts: z
      .array(z.object({ name: z.string().max(100).optional(), phone: z.string().min(1).max(30) }))
      .min(1)
      .max(5),
    clientId: z.string().regex(/^[\w-]{8,40}$/).optional(),
  }),
  z.object({
    // Evento de WhatsApp: lo termina de revisar normalizeEventDraft (lib/wa-event.ts; el fin, después del inicio).
    event: z.object({
      name: z.string().trim().min(1).max(300),
      description: z.string().max(2048).optional(),
      start: z.string().min(1).max(40),
      end: z.string().max(40).optional(),
      place: z.string().max(300).optional(),
    }),
    clientId: z.string().regex(/^[\w-]{8,40}$/).optional(),
  }),
]);

/** Acciones sobre un mensaje de WhatsApp (reaccionar, editar, destacar, fijar, borrar para mí, reenviar). */
export const messageActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('react'), emoji: z.string().max(16) }),
  z.object({ action: z.literal('edit'), body: z.string().min(1).max(LIMITS.message) }),
  z.object({ action: z.enum(['star', 'unstar', 'hide', 'unhide', 'unpin']) }),
  // Fijar por 24 horas, 7 días (sin duration) o 30 días, como en WhatsApp. En segundos.
  z.object({ action: z.literal('pin'), duration: z.union([z.literal(86400), z.literal(604800), z.literal(2592000)]).optional() }),
  z.object({ action: z.literal('forward'), to: z.array(id).min(1).max(5) }),
  // Reenviar un correo (lib/inbox/forward.ts): a direcciones, con una nota, con o sin los adjuntos del original.
  z.object({
    action: z.literal('forwardEmail'),
    to: z.string().min(3).max(1000),
    cc: z.string().max(2000).optional(),
    bcc: z.string().max(2000).optional(),
    subject: z.string().max(300).optional(),
    body: z.string().max(LIMITS.message).default(''),
    includeAttachments: z.boolean().optional(),
    attachments: emailUploads.optional(),
    receipts: z.boolean().optional(),
  }),
  z.object({ action: z.literal('report'), block: z.boolean().optional(), leave: z.boolean().optional() }),
  // Votar en una encuesta (vacío saca el voto): nombres de las opciones, como los muestra la encuesta.
  z.object({ action: z.literal('vote'), options: z.array(z.string().max(100)).max(12) }),
  // Responder a un evento de WhatsApp (Voy, Quizás, No voy).
  z.object({ action: z.literal('rsvp'), response: z.enum(['going', 'maybe', 'not_going']) }),
  // Cambiar (el evento nuevo entero) o cancelar un evento de WhatsApp que mandó la cuenta.
  z.object({
    action: z.literal('event_edit'),
    cancel: z.boolean().optional(),
    event: z
      .object({
        name: z.string().max(300),
        start: z.string().max(40),
        end: z.string().max(40).optional(),
        description: z.string().max(2048).optional(),
        place: z.string().max(300).optional(),
      })
      .optional(),
  }),
  // Darse de baja de la lista de un correo recibido (lib/inbox/unsubscribe.ts).
  z.object({ action: z.literal('unsubscribe') }),
]);

const rule = z
  .object({
    channel: z.enum(['whatsapp', 'gmail']).optional(),
    kind: z.enum(['dm', 'group', 'email']).optional(),
    from: z.string().max(80).optional(),
  })
  .nullable();

/** Etiqueta por IA de una carpeta (null la apaga). */
const folderAi = z
  .object({
    prompt: z.string().max(LIMITS.folderAiPrompt * 2),
    skipInbox: z.boolean().optional(),
    markRead: z.boolean().optional(),
  })
  .nullable();

export const folderCreateSchema = z.object({
  name: z.string().min(1).max(LIMITS.folderName),
  color: z.string().max(20).optional(),
  icon: z.string().max(16).optional(),
  parentId: id.nullable().optional(),
  rule: rule.optional(),
  ai: folderAi.optional(),
  /** Pasar también los correos que ya están en la bandeja (los últimos, con tope) por la etiqueta por IA. */
  backfill: z.boolean().optional(),
});

export const folderPatchSchema = z.object({
  name: z.string().min(1).max(LIMITS.folderName).optional(),
  color: z.string().max(20).optional(),
  icon: z.string().max(16).optional(),
  parentId: id.nullable().optional(),
  rule: rule.optional(),
  ai: folderAi.optional(),
  backfill: z.boolean().optional(),
  position: z.number().int().min(0).max(10_000).optional(),
  /** Mover en el árbol: dentro de parentId (null = primer nivel), antes de before (null = al final). */
  move: z.object({ parentId: id.nullable(), before: id.nullable() }).optional(),
});

export const reorderSchema = z.object({ ids: z.array(id).max(LIMITS.folders) });

export const snippetCreateSchema = z.object({
  title: z.string().min(1).max(LIMITS.snippetTitle),
  body: z.string().min(1).max(LIMITS.snippetBody),
  shortcut: z.string().max(40).optional(),
  /** Compartido con el equipo (las personas del workspace activo lo ven y lo usan; solo quien lo creó lo edita). */
  shared: z.boolean().optional(),
});

export const snippetPatchSchema = snippetCreateSchema.partial();

const part = z.object({
  body: z.string().max(LIMITS.message),
  delaySec: z.number().int().min(0).max(7 * 86_400).optional(),
  media: z
    .object({
      url: z.string().min(1).max(500),
      name: z.string().max(200),
      type: z.string().max(100),
      /** Nota de voz grabada: sale como nota de voz, con su duración en segundos. */
      voice: z.boolean().optional(),
      duration: z.number().min(0).max(86_400).optional(),
    })
    .nullable()
    .optional(),
  /** Mensaje del chat (nuestro id) que cita. */
  replyTo: id.optional(),
  /** Menciones en un grupo: "@label" en el texto es la persona con ese teléfono o lid (lib/wa-compose-mentions.ts). */
  mentions: z
    .array(z.object({ phone: z.string().regex(MENTION_ID), label: z.string().max(200) }))
    .max(50)
    .optional(),
});
const parts = z.array(part).min(1).max(10);

/** Correo: false programa la respuesta solo para quien escribió; sin el campo, a todos (lib/inbox/reply-recipients.ts). */
const scheduledReplyAll = z.boolean().optional();
/** Correo: direcciones de la respuesta que salen en Cco (moveToBcc). */
const replyBcc = z.array(z.string().trim().email().max(320)).max(20).optional();
/** "Cancelar si responde": si la otra persona escribe antes, lo que falta no sale (sin el campo al editar, sigue como estaba). */
const stopOnReply = z.boolean().optional();
export const scheduledCreateSchema = z.union([
  z.object({ threadId: id, sendAt: iso, parts, key: z.string().max(64).optional(), replyAll: scheduledReplyAll, bcc: replyBcc, from: replyFrom, stopOnReply }),
  z.object({ threadId: id, body: z.string().min(1).max(LIMITS.message), sendAt: iso, replyAll: scheduledReplyAll, bcc: replyBcc, from: replyFrom, stopOnReply }),
]);
/** Sin replyAll ni bcc, lo que falta de la secuencia sigue con la elección que tenía. */
export const scheduledReplaceSchema = z.object({ sendAt: iso, parts, replyAll: scheduledReplyAll, bcc: replyBcc, stopOnReply });
export const scheduledPatchSchema = z.object({ body: z.string().min(1).max(LIMITS.message).optional(), sendAt: iso.optional() });

export const composeSchema = z.discriminatedUnion('channel', [
  z.object({ channel: z.literal('whatsapp'), accountId: id.optional(), to: z.string().min(4).max(40), body: z.string().max(LIMITS.message).optional() }),
  z.object({
    channel: z.literal('gmail'),
    accountId: id.optional(),
    to: z.string().min(3).max(1000),
    /** Con copia y con copia oculta: direcciones separadas por comas. */
    cc: z.string().max(2000).optional(),
    bcc: z.string().max(2000).optional(),
    subject: z.string().max(300).default(''),
    body: z.string().max(LIMITS.message),
    attachments: emailUploads.optional(),
    /** Confirmación de lectura de este correo (sin el campo, la de la cuenta). */
    receipts: z.boolean().optional(),
  }),
]);

export const aiSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('draft'), threadId: id, instruction: z.string().max(2000).optional(), stream: z.boolean().optional() }),
  /** Tres respuestas cortas para el último mensaje (Instant Reply): responde { options }. */
  z.object({ action: z.literal('quick'), threadId: id }),
  z.object({
    action: z.literal('new'),
    channel: z.enum(['whatsapp', 'gmail']),
    instruction: z.string().min(1).max(2000),
    to: z.string().max(1000).optional(),
    subject: z.string().max(300).optional(),
    stream: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('rewrite'),
    text: z.string().min(1).max(6000),
    mode: z.enum(['polish', 'shorter', 'longer', 'friendlier', 'formal', 'casual', 'fix', 'custom']),
    instruction: z.string().max(1000).optional(),
    threadId: id.optional(),
    channel: z.enum(['whatsapp', 'gmail']).optional(),
    stream: z.boolean().optional(),
  }),
]);
