/**
 * Inbox: el proveedor de una cuenta de correo. Las cuentas de correo son `kind` 'gmail' (el canal de correo) y el
 * `provider` dice con quién hablan: 'google' (Gmail), 'fake' (el Gmail de prueba) o 'microsoft' (Outlook y
 * Microsoft 365 por Graph, lib/inbox/outlook.ts). Todo lo que habla con el proveedor pasa por acá; lo que Inbox hace
 * con el hilo guardado (lista, carpetas, búsqueda, IA, firma) es igual para los dos.
 */
import type { GmailAttachmentRef } from '../gmail';
import type { AccountRow, ThreadRow } from './core';
import type { EmailUpload } from './gmail';

export type EmailProviderId = 'gmail' | 'outlook';

export interface EmailProvider {
  id: EmailProviderId;
  /** Trae lo nuevo (la primera vez, la bandeja reciente). Devuelve cuántos hilos tocó. */
  sync(account: AccountRow, opts?: { maxThreads?: number }): Promise<number>;
  /** Hecho / bandeja (INBOX) y leído / no leído (UNREAD), con los nombres de Gmail. Mejor esfuerzo. */
  pushLabels(account: AccountRow, threadExternalId: string, change: { add?: string[]; remove?: string[] }): Promise<void>;
  /** Responde en el hilo, con la firma y los adjuntos. Devuelve el id externo del hilo. */
  sendReply(account: AccountRow, thread: ThreadRow, text: string, uploads?: EmailUpload[]): Promise<string>;
  /** Correo nuevo: devuelve el hilo creado. */
  compose(account: AccountRow, input: { to: string; subject: string; text: string; uploads?: EmailUpload[] }): Promise<ThreadRow>;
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
  sendReply: async (a, t, text, up) => (await import('./gmail')).sendGmailReply(a, t, text, up),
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
  sendReply: async (a, t, text, up) => (await import('./outlook-send')).sendOutlookReply(a, t, text, up),
  compose: async (a, input) => (await import('./outlook-send')).composeOutlook(a, input),
  disconnect: async (a) => (await import('./outlook')).disconnectOutlook(a),
  attachmentBytes: async (a, mid, att) => (await import('./outlook')).outlookAttachmentBytes(a, mid, att),
  inlineImages: async (a, mid, refs) => (await import('./outlook')).outlookInlineImages(a, mid, refs),
  webUrl: async (a, _tid, mid) => (await import('./outlook')).outlookMessageUrl(a, mid),
};

export function emailProvider(account: Pick<AccountRow, 'provider'>): EmailProvider {
  return emailProviderId(account) === 'outlook' ? outlookProvider : gmailProvider;
}
