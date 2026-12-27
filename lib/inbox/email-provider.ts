/**
 * Inbox: el proveedor de una cuenta de correo. Las cuentas de correo son `kind` 'gmail' (el canal de correo) y el
 * `provider` dice con quién hablan: 'google' (Gmail), 'fake' (el Gmail de prueba) o 'microsoft' (Outlook y
 * Microsoft 365 por Graph, lib/inbox/outlook.ts). Todo lo que habla con el proveedor pasa por acá; lo que Inbox hace
 * con el hilo guardado (lista, carpetas, búsqueda, IA, firma) es igual para los dos.
 */
import type { GmailAttachmentRef, MimeInlineImage } from '../gmail';
import type { AccountRow, ThreadRow } from './core';
import type { EmailUpload, OutFile } from './gmail';
import type { EmailBin } from './email-bin';

export type EmailProviderId = 'gmail' | 'outlook';

/**
 * Opciones de un correo que sale: `receipts` pisa la confirmación de lectura de la cuenta solo para este correo.
 * `replyAll` (respuestas): false responde solo a quien escribió; sin él, a todos (lib/inbox/reply-recipients.ts).
 */
export interface EmailSendOpts {
  receipts?: boolean;
  replyAll?: boolean;
  /** Respuestas: direcciones de Para o Cc que salen en copia oculta (moveToBcc en lib/inbox/reply-recipients.ts). */
  toBcc?: string[];
  /** Respuestas de Gmail: el alias "Enviar como" de la cuenta desde el que sale (sin el campo, la dirección de la cuenta; lib/inbox/send-as.ts). */
  from?: string;
  /**
   * La respuesta automática de ausencia (lib/inbox/away.ts): sale con Auto-Submitted: auto-replied (RFC 3834, así
   * otra respuesta automática no contesta) y queda marcada en el hilo (`away` en el meta).
   */
  autoReply?: boolean;
}

/** Correo nuevo: Para, con copia (Cc) y con copia oculta (Bcc), cada uno una lista separada por comas. */
export interface EmailComposeInput extends EmailSendOpts {
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  text: string;
  uploads?: EmailUpload[];
  /** Archivos ya leídos (los adjuntos de un correo reenviado, lib/inbox/forward.ts), antes de los subidos. */
  files?: OutFile[];
  /**
   * Un correo citado adentro con su formato (el original de un reenvío, lib/inbox/forward.ts): `text` va después de la
   * nota en el texto plano, `html` en el HTML, y sus imágenes (`inline`) con el Content-ID que usa ese HTML.
   */
  quoted?: QuotedEmail;
}

export interface QuotedEmail {
  text: string;
  html: string;
  inline: MimeInlineImage[];
}

/** ¿Este correo lleva el pixel de confirmación de lectura? La elección del correo, o la de la cuenta. */
export function wantsReceipts(account: Pick<AccountRow, 'email_receipts'>, opts?: EmailSendOpts): boolean {
  return typeof opts?.receipts === 'boolean' ? opts.receipts : account.email_receipts === 1;
}

export interface EmailProvider {
  id: EmailProviderId;
  /** Trae lo nuevo (la primera vez, la bandeja reciente). Devuelve cuántos hilos tocó. */
  sync(account: AccountRow, opts?: { maxThreads?: number }): Promise<number>;
  /** Hecho / bandeja (INBOX) y leído / no leído (UNREAD), con los nombres de Gmail. Mejor esfuerzo. */
  pushLabels(account: AccountRow, threadExternalId: string, change: { add?: string[]; remove?: string[] }): Promise<void>;
  /**
   * Papelera o spam (lib/inbox/email-bin.ts): mueve el hilo ahí o, con `back`, lo saca de ahí (a la bandeja con
   * `toInbox`, si no al archivo). Mejor esfuerzo, como pushLabels.
   */
  moveToBin(account: AccountRow, threadExternalId: string, bin: EmailBin, opts: { back: boolean; toInbox?: boolean }): Promise<void>;
  /**
   * Responde en el hilo, con la firma y los adjuntos, a todos (quien escribió, el resto de Para y Cc) salvo
   * `replyAll: false`. Devuelve el id externo del hilo. `receipts` prende o apaga la confirmación de lectura de este
   * correo; sin él, la de la cuenta.
   */
  sendReply(account: AccountRow, thread: ThreadRow, text: string, uploads?: EmailUpload[], opts?: EmailSendOpts): Promise<string>;
  /** Correo nuevo: devuelve el hilo creado. */
  compose(account: AccountRow, input: EmailComposeInput): Promise<ThreadRow>;
  /** Deja la cuenta sin credenciales (y las revoca si el proveedor deja). */
  disconnect(account: AccountRow): Promise<void>;
  attachmentBytes(account: AccountRow, messageExternalId: string, att: GmailAttachmentRef): Promise<Buffer>;
  inlineImages(account: AccountRow, messageExternalId: string, refs: GmailAttachmentRef[]): Promise<Map<string, Buffer>>;
  /** Dónde abrir el correo en el proveedor (un adjunto demasiado grande para bajarlo por acá). */
  webUrl(account: AccountRow, threadExternalId: string, messageExternalId: string): Promise<string>;
}

export function emailProviderId(account: Pick<AccountRow, 'provider'>): EmailProviderId {
  return account.provider === 'microsoft' ? 'outlook' : 'gmail';
}

const gmailProvider: EmailProvider = {
  id: 'gmail',
  sync: async (a, o) => (await import('./gmail')).syncGmail(a, o),
  pushLabels: async (a, id, c) => (await import('./gmail')).pushGmailLabels(a, id, c),
  moveToBin: async (a, id, bin, o) => (await import('./gmail')).binGmailThread(a, id, bin, o),
  sendReply: async (a, t, text, up, o) => (await import('./gmail')).sendGmailReply(a, t, text, up, o),
  compose: async (a, input) => (await import('./gmail')).composeGmail(a, input),
  disconnect: async (a) => (await import('./gmail')).disconnectGmail(a),
  attachmentBytes: async (a, mid, att) => (await import('./gmail')).emailAttachmentBytes(a, mid, att),
  inlineImages: async (a, mid, refs) => (await import('./gmail')).emailInlineImages(a, mid, refs),
  webUrl: async (a, tid) => (await import('./gmail')).gmailThreadUrl(a, tid),
};

const outlookProvider: EmailProvider = {
  id: 'outlook',
  sync: async (a, o) => (await import('./outlook')).syncOutlook(a, o),
  pushLabels: async (a, id, c) => (await import('./outlook')).pushOutlookLabels(a, id, c),
  moveToBin: async (a, id, bin, o) => (await import('./outlook')).binOutlookConversation(a, id, bin, o),
  sendReply: async (a, t, text, up, o) => (await import('./outlook-send')).sendOutlookReply(a, t, text, up, o),
  compose: async (a, input) => (await import('./outlook-send')).composeOutlook(a, input),
  disconnect: async (a) => (await import('./outlook')).disconnectOutlook(a),
  attachmentBytes: async (a, mid, att) => (await import('./outlook')).outlookAttachmentBytes(a, mid, att),
  inlineImages: async (a, mid, refs) => (await import('./outlook')).outlookInlineImages(a, mid, refs),
  webUrl: async (a, _tid, mid) => (await import('./outlook')).outlookMessageUrl(a, mid),
};

export function emailProvider(account: Pick<AccountRow, 'provider'>): EmailProvider {
  return emailProviderId(account) === 'outlook' ? outlookProvider : gmailProvider;
}
