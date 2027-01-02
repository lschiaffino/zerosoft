/**
 * Inbox: tipos y funciones puras (sin base ni red). Las comparte el cliente.
 */

import type { EditVersion } from '../wa-edit-history';
import type { QuoteKind } from '../wa-quote';
import type { LastReactionDto } from '../wa-reaction-preview';
import type { WaEventInfo } from '../wa-event';
import type { PublicUnsub, UnsubMethod } from './unsubscribe-header';

export type InboxChannel = 'whatsapp' | 'gmail';
export type ThreadKind = 'dm' | 'group' | 'email';
export type AccountStatus = 'disconnected' | 'pending' | 'qr' | 'connected' | 'error';

/**
 * 'removed': los sacados de Inbox (se recuperan o se borran del todo; lib/inbox/removed.ts).
 * Vistas fijas de la barra (como los splits de Superhuman). Las carpetas propias van aparte.
 * `calendar` son los correos con una invitación de calendario (un adjunto .ics), como el split Calendario de Superhuman.
 * `newsletters` son los correos de boletines y listas (alguno trae List-Unsubscribe); "Por responder" los deja afuera.
 * `drafts` son los chats con un borrador (escrito por la persona o por la IA), en cualquier lugar, como Borradores de
 * Superhuman y Gmail.
 * `sent` son los chats donde escribiste, por tu último mensaje (como Enviados de Superhuman y Gmail), en cualquier lugar.
 * `nofolder` ("Sin carpeta") son los chats de la bandeja que no están en ninguna carpeta (ni a mano ni por regla).
 */
export const INBOX_VIEWS = ['inbox', 'unread', 'reply', 'waiting', 'whatsapp', 'email', 'groups', 'favorites', 'vip', 'calendar', 'newsletters', 'internal', 'pinned', 'snoozed', 'scheduled', 'drafts', 'sent', 'done', 'archived', 'nofolder', 'removed', 'locked'] as const;
export type InboxView = (typeof INBOX_VIEWS)[number];

export function isInboxView(v: unknown): v is InboxView {
  return typeof v === 'string' && (INBOX_VIEWS as readonly string[]).includes(v);
}

/** Hace cuánto se espera respuesta para que un chat cuente como "esperando" (mandaste y no contestaron). */
export const WAITING_AFTER_MS = 24 * 60 * 60 * 1000;

export class InboxError extends Error {
  constructor(
    public code: string,
    public status = 400,
    public detail?: Record<string, unknown>,
  ) {
    super(code);
  }
}

export interface InboxAccountDto {
  id: string;
  kind: InboxChannel;
  label: string;
  address: string;
  status: AccountStatus;
  error: string;
  lastSyncAt: string | null;
  /** Hay importación del historial de WhatsApp en curso. */
  backfilling: boolean;
  /** WhatsApp: archivar no llega al teléfono y viceversa; hay que volver a vincular. */
  archiveSyncBroken?: boolean;
  /**
   * WhatsApp: recibe los mensajes en tandas atrasadas y reiniciar la conexión no lo arregló; hay que volver a
   * vincularla (lib/wa-delivery-delay.ts). `maxMin`: el mayor atraso visto, en minutos. null si recibe bien.
   */
  deliveryDelay?: { maxMin: number } | null;
  /** Cuenta de correo: con quién habla ('gmail' o 'outlook'; lib/inbox/email-provider.ts). */
  mail?: 'gmail' | 'outlook';
  /** Gmail: la firma que va al final de lo que se manda. */
  signature?: string;
  /** Gmail: lo que se manda lleva confirmación de lectura (lib/inbox/read-receipts.ts). */
  readReceipts?: boolean;
  /** Correo: recordatorios automáticos, a los cuántos días (0 = apagados; lib/inbox/auto-remind.ts). */
  autoRemindDays?: number;
  /** Correo: la IA deja un borrador de respuesta en los correos que piden respuesta (lib/inbox/auto-drafts.ts). */
  autoDrafts?: boolean;
  /**
   * Correo: la respuesta automática de ausencia (lib/inbox/away.ts). `active`: contestando ahora (prendida y dentro de
   * las fechas).
   */
  away?: { on: boolean; text: string; from: string | null; until: string | null; active: boolean };
  /** Gmail con alias "Enviar como": las direcciones desde las que puede salir una respuesta, la de la cuenta primero (lib/inbox/send-as.ts). */
  sendAs?: Array<{ email: string; name: string }>;
}

export interface ThreadDto {
  id: string;
  /** Solo en una búsqueda: el chat coincide por nombre, teléfono o dirección (si no, por el texto de sus mensajes). */
  nameHit?: boolean;
  accountId: string;
  channel: InboxChannel;
  kind: ThreadKind;
  title: string;
  handle: string;
  preview: string;
  lastMessageAt: string | null;
  lastFromMe: boolean;
  /** Solo en la vista Enviados: cuándo escribiste por última vez. */
  lastOutboundAt?: string | null;
  unread: number;
  /** Grupo de WhatsApp con un no leído que te menciona o responde a un mensaje tuyo: el "@" de la lista (lib/wa-unread-mentions.ts). */
  mentioned?: boolean;
  pinned: boolean;
  /** En Favoritos (la lista de WhatsApp). Solo si lo está. */
  favorite?: boolean;
  /** La persona del chat (1:1 o correo) es VIP: entra en la división VIP. Solo si lo es. */
  vip?: boolean;
  /** Correo: el hilo en una línea (lib/inbox/wa-summary.ts). En la lista solo si sigue al día; en el chat abierto también uno viejo. */
  summary?: string;
  /** Correo, chat abierto: llegaron correos después del resumen. */
  summaryStale?: boolean;
  /** Correo: quien escribe está bloqueado (lib/inbox/subscriptions.ts). Solo en el chat abierto y solo si lo está. */
  blocked?: boolean;
  /** La persona del chat (1:1 o correo) es interna: del equipo o de la empresa (lib/internal-contacts.ts). Solo si lo es. */
  internal?: boolean;
  done: boolean;
  /** Archivado (como WhatsApp): fuera de la bandeja, en "Archivados". */
  archived: boolean;
  /** "Mantener archivado": ni los mensajes ni el teléfono lo sacan de Archivados. */
  keepArchived: boolean;
  snoozedUntil: string | null;
  woke: '' | 'snooze' | 'followup';
  /** Desde cuándo está vencido (volvió de posponer o venció el recordatorio); null si no lo está. */
  wokeAt?: string | null;
  followUpAt: string | null;
  mutedUntil: string | null;
  draft: string;
  folderIds: string[];
  scheduledCount: number;
  /** WhatsApp: link a la foto ('' sin foto). */
  avatar: string;
  /** Quién mandó el último mensaje en un grupo (para "Ana: hola"). */
  lastSender: string;
  /** Tipo de media del último mensaje (image, video, audio, voice, document, sticker, location, contact, poll). */
  lastKind: string;
  /** Lo último del chat es una reacción: la fila la muestra en lugar del último mensaje, como WhatsApp (y Lines). */
  lastReaction?: LastReactionDto;
  /** Tildes del último mensaje propio (sent, delivered, read, failed). */
  lastStatus: string;
  /**
   * WhatsApp 1:1 con las confirmaciones de lectura de la cuenta apagadas: el teléfono no muestra si el otro
   * leyó, zerosoft sí (le llega el aviso). Solo cambia la explicación de las tildes azules.
   */
  readHidden?: boolean;
  presence: '' | 'typing' | 'recording' | 'online';
  /** En un grupo, quién escribe (teléfono). */
  presenceWho: string;
  /** En un grupo, el nombre de quien escribe o graba (libreta por teléfono o lid; si no, su teléfono). */
  presenceName?: string;
  lastSeenAt: string | null;
  /** Último mensaje con foto o video (su miniatura en la fila). */
  lastMediaId?: string | null;
  /** Segundos de la nota de voz, si el último mensaje es una (la fila muestra "🎤 0:07", como WhatsApp Web). */
  lastDuration?: number;
  /** WhatsApp: le falta un mensaje que no se pudo entregar; al abrirlo se pide el historial (lib/wa-history-gaps.ts). */
  historyGap?: boolean;
  /** WhatsApp, grupos: la cuenta ya no está en el grupo (salió o la sacaron). El chat queda de solo lectura, como en WhatsApp. */
  leftAt?: string;
  /** Solo en "Sacados de Inbox": cuándo se sacó y cuándo se borra solo (lib/inbox/removed.ts). */
  removedAt?: string;
  purgeAt?: string;
  /** Solo en Sacados de Inbox: el correo salió porque se mandó a la papelera o se reportó como spam. */
  bin?: 'trash' | 'spam';
  /**
   * El mismo chat en otras cuentas de WhatsApp (lib/inbox/same-chat.ts): la bandeja lo lista una vez, con `unread`
   * sumado, y la conversación junta los mensajes de todas. Solo si está en más de una cuenta.
   */
  lines?: import('../same-chat').ChatLineRef[];
}

/** Datos de presentación de un mensaje de WhatsApp (los que manda el servidor). */
export interface WaMessageMeta {
  /** Correo: los adjuntos (nombre, tipo, tamaño en bytes). Se bajan por /api/inbox/media/<id>?att=<índice>. */
  attachments?: Array<{ name: string; type: string; size: number }>;
  /** Correo mío cuyo HTML guardó Inbox al mandarlo (con imágenes o un reenvío): se ve con formato en el hilo. */
  ownHtml?: boolean;
  /** Correo mío: a quién fue en copia oculta (Cco). Solo en los míos; lo ve quien lo mandó y su equipo en un hilo compartido. */
  bcc?: string;
  /** Correo mío que salió desde un alias "Enviar como" de la cuenta (lib/inbox/send-as.ts). Sin el campo, desde la dirección de la cuenta. */
  from?: string;
  /** Correo recibido de una lista: cómo darse de baja y si ya se pidió (List-Unsubscribe; lib/inbox/unsubscribe.ts). */
  unsub?: PublicUnsub;
  /** Correo mío: la respuesta automática de ausencia (lib/inbox/away.ts), no una escrita por la persona. */
  away?: boolean;
  /** Correo recibido que mandó una máquina (Auto-Submitted, Precedence bulk; lib/inbox/away-rules.ts). */
  auto?: boolean;
  /** WhatsApp mío: el mensaje automático de bienvenida o de ausencia del número (lib/inbox/wa-auto-replies.ts). */
  autoReply?: 'greeting' | 'away';
  /** Aviso del grupo (media_type 'system'; lib/wa-group-events.ts): "Creaste el grupo", "Ana te agregó". */
  sys?: unknown;
  width?: number;
  height?: number;
  /** Segundos (audio, nota de voz, video). */
  duration?: number;
  /** Nota de voz. */
  ptt?: boolean;
  pages?: number;
  size?: number;
  mime?: string;
  /** Miniatura chica (data URL). */
  thumb?: string;
  viewOnce?: boolean;
  /** Sticker animado, o video que WhatsApp reproduce como GIF (gifPlayback). */
  animated?: boolean;
  /** Mensaje de video (ptvMessage): el video redondo de WhatsApp (lib/groups-media.ts). */
  round?: boolean;
  /** Sticker Lottie (application/was): se dibuja con lottie-web (lib/wa-lottie.ts). */
  lottie?: boolean;
  /** SHA-256 (hex) del sticker: la colección no lo baja de nuevo si ya lo tiene. */
  sha?: string;
  /** Forma de onda de la nota de voz (0 a 100). */
  waveform?: number[];
  /** Reenviado: cuántas veces (contextInfo.forwardingScore; "Reenviado muchas veces" desde 5, lib/wa-forward.ts). */
  fwd?: number;
  location?: { lat: number; lng: number; name?: string; address?: string; url?: string; live?: boolean };
  /** Tarjetas de contacto; `picture`: la foto guardada de esa persona (lib/wa-contact-pictures.ts), si hay. */
  contacts?: Array<{ name: string; phones: string[]; picture?: string }>;
  poll?: { question: string; options: string[]; multi: boolean };
  /** Evento de WhatsApp (nombre, cuándo, dónde; lib/wa-event.ts). */
  waEvent?: WaEventInfo;
  /** Vista previa del link (título, descripción, miniatura). */
  link?: {
    url: string;
    title: string;
    description?: string;
    thumb?: string;
    /** La imagen grande (ruta del mensaje) y sus medidas, si WhatsApp la mandó y se bajó. */
    image?: string;
    imageWidth?: number;
    imageHeight?: number;
    /** Solo en la base (no van al navegador): la referencia y la imagen grande ya bajada. */
    hqRef?: import('../wa-link-thumb').LinkHqRef;
    hq?: import('../wa-link-thumb').LinkHq;
  };
  /** Se mandó sin vista previa del link (la persona la sacó en el composer). */
  noPreview?: boolean;
  /** Ids mencionados: dígitos de un teléfono o "<dígitos>@lid". */
  mentions?: string[];
  /** Id que puso la pantalla al mandar: reemplaza su burbuja provisoria (lib/optimistic-send.ts). */
  cid?: string;
  /** "Reportar" (lib/inbox/wa-actions.ts reportMessage): cuándo. Queda en Inbox; no llega a WhatsApp. */
  reported?: { at: string };
}

export interface ParticipantDto {
  phone: string;
  role: 'member' | 'admin' | 'superadmin';
  name: string;
  /** Chat 1:1 con esa persona en Inbox (para abrirlo). */
  threadId: string | null;
  avatar: string;
  me: boolean;
  /** Es interna: del equipo o de la empresa (lib/internal-contacts.ts). Solo si lo es. */
  internal?: boolean;
  /** El nombre es el de perfil (no está agendada): WhatsApp lo muestra con "~" adelante. Solo si lo es. */
  pushName?: true;
}

/** Info del contacto o del grupo (panel de la derecha y subtítulo de la cabecera). */
/** Ajustes de un grupo de WhatsApp para el panel de info (lib/inbox/wa-group-members.ts). */
export interface GroupSettingsDto {
  /** Solo los admins mandan mensajes. */
  announce: boolean;
  /** Solo los admins editan la info (nombre, descripción, foto, mensajes temporales). */
  locked: boolean;
  /** Mensajes temporales en segundos (0 apagados). */
  ephemeral: number;
  /** El rol de la cuenta en el grupo según los participantes guardados (null si no se sabe). */
  role: 'member' | 'admin' | 'superadmin' | null;
  /** El servidor de WhatsApp cambia los mensajes temporales. */
  canEphemeral: boolean;
  /** El servidor de WhatsApp saca la foto del grupo (si no, solo la cambia). */
  canRemovePicture: boolean;
}

export interface WaDetailsDto {
  /** "Info" del contacto o descripción del grupo. */
  about: string;
  size: number;
  createdAt: string | null;
  isBusiness: boolean;
  /** Mi número (para "Vos" en la lista de participantes). */
  myPhone: string;
  participants: ParticipantDto[];
  /** Grupo: quienes solo se ven por su lid (sin teléfono), con nombre, para mencionarlos (lib/wa-lid-members.ts). */
  lidMembers?: Array<{ lid: string; name: string; picture?: string }>;
  infoAt: string | null;
  /** Bloqueado desde Inbox. */
  blocked?: boolean;
  /** Grupos en común (chat 1:1). */
  commonGroups?: Array<{ id: string; title: string; avatar: string }>;
  /** Teléfono del contacto (chat 1:1), resuelto aunque el chat esté guardado por lid; '' si no se sabe. */
  phone?: string;
  /** Grupo: sus ajustes (quién escribe, quién edita, mensajes temporales) y lo que la cuenta puede cambiar. */
  settings?: GroupSettingsDto;
  /** Chat 1:1: los mensajes temporales (segundos, 0 apagados) y si el servidor de WhatsApp de la cuenta los cambia. */
  ephemeral?: { seconds: number; supported: boolean };
}

export interface MessageReaction {
  emoji: string;
  /** Teléfono de quien reaccionó ('me' si fui yo). */
  by: string;
  name: string;
  /** Cuándo reaccionó (las guardadas antes no lo tienen). */
  at?: string;
}

export interface MessageQuote {
  id: string;
  fromMe: boolean;
  senderName: string;
  senderHandle: string;
  body: string;
  mediaType: string;
  /** Qué es, si no es solo texto (lib/wa-quote.ts): el ícono de la cita. */
  kind?: QuoteKind;
  /** Tiene archivo guardado: fotos, videos y stickers muestran su miniatura en la cita. */
  hasMedia?: boolean;
  /** A quién son las menciones del texto citado ("@<dígitos>" → nombre y teléfono), si se sabe. */
  mentionNames?: MentionNames;
  /** Respuesta en privado: el mensaje citado es de otro chat (el grupo), con su nombre y su id. */
  chat?: { id: string; title: string };
}

export interface MessageDto {
  id: string;
  fromMe: boolean;
  senderName: string;
  senderHandle: string;
  subject: string;
  body: string;
  emailTo: string;
  /** Con copia (Cc) de un correo, tal como vino. */
  emailCc: string;
  mediaType: string;
  mediaName: string;
  hasMedia: boolean;
  /** Correo recibido con HTML: se ve en un marco aislado (/api/inbox/media/<id>?html=1). */
  hasHtml?: boolean;
  /** Correo que mandé con confirmación de lectura: cuántas veces se abrió, la primera y la última (lib/inbox/read-receipts.ts). */
  receipt?: { opens: number; firstOpenAt: string | null; lastOpenAt: string | null };
  status: string;
  edited: boolean;
  /** Cuándo fue la última edición (los editados antes de guardarla no la tienen). */
  editedAt?: string;
  /** Los textos que tuvo antes de cada edición, del más viejo al más nuevo (solo si hay; lib/wa-edit-history.ts). */
  editHistory?: EditVersion[];
  revoked: boolean;
  sentAt: string;
  /** Mensaje citado (respuesta), si se encuentra en el chat. */
  reply?: MessageQuote | null;
  reactions?: MessageReaction[];
  forwarded?: boolean;
  starred?: boolean;
  /** Fijado en el chat (como en WhatsApp): cuándo. */
  pinnedAt?: string;
  /** Cuándo vence el pin (sin él: no vence). */
  pinnedUntil?: string;
  meta?: WaMessageMeta | null;
  /** A quién son las menciones del texto ("@<dígitos>" → nombre y teléfono), si se sabe. */
  mentionNames?: MentionNames;
  /** Conversación de varias cuentas (ThreadDto.lines): el chat (y con él la cuenta) por el que entró o salió. */
  threadId?: string;
  /** Encuesta (meta.poll) con sus votos y si la cuenta vota desde acá (lib/inbox/wa-polls.ts). */
  poll?: import('../groups-polls').PollDto;
  /** Quién va a un evento de WhatsApp (meta.waEvent), si alguien respondió (lib/wa-event-rsvps.ts). */
  eventRsvps?: import('../wa-event-rsvps').WaEventRsvps;
  /** Si la cuenta responde al evento desde acá (Voy, Quizás, No voy; lib/inbox/wa-polls.ts). */
  eventCanRespond?: boolean;
  /** En un evento propio: si la cuenta lo cambia o cancela desde acá (lib/inbox/wa-polls.ts, editInboxEvent). */
  eventCanEdit?: boolean;
}

/** Una página de mensajes de WhatsApp trae, aparte, a quién son las menciones ("@<dígitos>" → nombre y teléfono). */
export type MentionNames = Record<string, { name: string; phone: string }>;

export interface FolderRule {
  channel?: InboxChannel;
  kind?: ThreadKind;
  /** Texto que tiene que aparecer en el nombre, el teléfono o el email. */
  from?: string;
}

/**
 * Etiqueta por IA de una carpeta (como las de Superhuman, Shortwave o Gmail): la IA lee cada correo que entra y, si
 * encaja con `prompt` (lenguaje natural: "Facturas y recibos de proveedores"), lo pone en la carpeta. Con `skipInbox`
 * además lo archiva (saltea la bandeja) y con `markRead` lo marca leído. Solo correo.
 */
export interface FolderAi {
  prompt: string;
  skipInbox: boolean;
  markRead: boolean;
}

export interface FolderDto {
  id: string;
  name: string;
  color: string;
  icon: string;
  position: number;
  parentId: string | null;
  rule: FolderRule | null;
  /** Etiqueta por IA (lib/inbox/ai-labels.ts): los correos que entran y encajan con la descripción caen acá solos. */
  ai: FolderAi | null;
  /** Chats sin leer de la carpeta y sus subcarpetas (sin repetir). */
  count: number;
  /** Chats sin leer de la carpeta sola. */
  ownCount: number;
}

export interface SnippetDto {
  id: string;
  shortcut: string;
  title: string;
  body: string;
  /** Compartido con el equipo del workspace activo. */
  shared: boolean;
  /** Lo creó quien mira (solo así se edita o se borra). */
  mine: boolean;
  /** De otra persona del equipo: su nombre (o email). */
  author?: string;
  /** Foto, video o documento que sale con el texto (se baja por /api/inbox/snippets/<id>/media). */
  media?: { name: string; type: string; size: number };
}

export type ScheduledStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'missed' | 'cancelled';

export interface ScheduledDto {
  id: string;
  threadId: string;
  threadTitle: string;
  channel: InboxChannel;
  body: string;
  sendAt: string;
  status: ScheduledStatus;
  error: string;
  /** Envío de varios mensajes al que pertenece (el id propio si es uno solo). */
  batchId: string;
  /** Orden dentro del envío (0 = el primero). */
  seq: number;
  /** Espera después del mensaje anterior, en segundos. */
  delaySec: number;
  /** Archivo que sale con el mensaje ('' sin archivo); el texto va como pie. */
  mediaName: string;
  mediaType: string;
  mediaUrl: string;
  /** El archivo es una nota de voz grabada: sale como nota de voz (ptt), no como adjunto. */
  mediaVoice: boolean;
  /** Segundos de la nota de voz (0 si no se sabe). */
  mediaDuration: number;
  /** Mensaje (nuestro id) que cita ('' si no cita). */
  replyTo: string;
  /** Menciones del texto ("@label" → teléfono), en grupos de WhatsApp. */
  mentions: Array<{ phone: string; label: string }>;
  /** Correo: false sale solo a quien escribió (se eligió así al programarlo); true, a todos. */
  replyAll: boolean;
  /** Correo: quienes salen en Cco (se pasaron a Cco en el campo de respuesta). */
  bcc: string[];
  /** Correo: el alias "Enviar como" desde el que sale. Sin el campo, desde la dirección de la cuenta. */
  from?: string;
  /** Si la otra persona escribe antes de que salga, lo que falta de la secuencia se cancela. */
  stopOnReply: boolean;
}

export const FOLDER_COLORS = ['#3d5a80', '#0e9f6e', '#7b4dff', '#e23d7f', '#c2700a', '#0284c7', '#6b7280', '#b91c1c'] as const;

export const LIMITS = {
  folderName: 60,
  /** Descripción de una etiqueta por IA. */
  folderAiPrompt: 400,
  snippetTitle: 80,
  snippetShortcut: 24,
  snippetBody: 5000,
  message: 8000,
  notes: 20_000,
  draft: 8000,
  searchQuery: 200,
  folders: 200,
  snippets: 500,
} as const;

/** Texto plano corto para la vista previa de la lista. */
export function previewOf(body: string, mediaType = '', mediaName = ''): string {
  const clean = body.replace(/\s+/g, ' ').trim();
  if (clean) return clean.slice(0, 160);
  // Un documento sin texto: su nombre, como WhatsApp Web y Lines ("📄 informe.pdf"), no solo "Documento".
  const name = mediaType === 'document' ? mediaName.replace(/\s+/g, ' ').trim() : '';
  if (name) return name.slice(0, 160);
  return mediaType ? `[${mediaType}]` : '';
}

/** "5491155550000@s.whatsapp.net" o "...@c.us" → "5491155550000@s.whatsapp.net". Grupos y lids quedan igual. */
export function normalizeWaJid(raw: string): string {
  const id = String(raw ?? '').trim();
  if (/@c\.us$/i.test(id)) return id.replace(/@c\.us$/i, '@s.whatsapp.net');
  return id;
}

export function waKindOf(jid: string): ThreadKind {
  return /@g\.us$/i.test(jid) ? 'group' : 'dm';
}

/** Dígitos del teléfono de un jid de persona ('' en grupos y lids). */
export function waPhoneOf(jid: string): string {
  const m = /^(\d{6,16})@(s\.whatsapp\.net|c\.us)$/i.exec(jid);
  return m ? m[1] : '';
}

/** ¿La regla de una carpeta incluye este chat? Sin regla, solo los que se agregaron a mano. */
export function ruleMatches(rule: FolderRule | null, t: { channel: InboxChannel; kind: ThreadKind; title: string; handle: string }): boolean {
  if (!rule) return false;
  const keys = Object.values(rule).filter((v) => v !== undefined && v !== '');
  if (!keys.length) return false;
  if (rule.channel && rule.channel !== t.channel) return false;
  if (rule.kind && rule.kind !== t.kind) return false;
  if (rule.from) {
    const needle = foldText(rule.from);
    if (!foldText(`${t.title} ${t.handle}`).includes(needle)) return false;
  }
  return true;
}

/** Minúsculas y sin tildes, para buscar como en WhatsApp. */
export function foldText(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function parseRule(raw: unknown): FolderRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const out: FolderRule = {};
  if (r.channel === 'whatsapp' || r.channel === 'gmail') out.channel = r.channel;
  if (r.kind === 'dm' || r.kind === 'group' || r.kind === 'email') out.kind = r.kind;
  if (typeof r.from === 'string' && r.from.trim()) out.from = r.from.trim().slice(0, 80);
  return Object.keys(out).length ? out : null;
}

/** La etiqueta por IA guardada o pedida (sin descripción no hay etiqueta). */
export function parseFolderAi(raw: unknown): FolderAi | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const prompt = typeof r.prompt === 'string' ? r.prompt.replace(/\s+/g, ' ').trim().slice(0, LIMITS.folderAiPrompt) : '';
  if (!prompt) return null;
  return { prompt, skipInbox: r.skipInbox === true, markRead: r.markRead === true };
}

/** Atajo de un snippet: letras, números y guiones, sin espacios ("gracias", "cbu"). */
export function cleanShortcut(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^[;/]+/, '')
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, LIMITS.snippetShortcut);
}

/**
 * Variables de un snippet: {nombre} y {primer_nombre} con el nombre del chat.
 * {first_name} y {primeiro_nome} también funcionan.
 */
export function fillSnippet(body: string, chatTitle: string): string {
  const name = chatTitle.trim();
  const [first = '', ...rest] = name.split(/\s+/);
  // Las demás llaves ("{fecha}") quedan: son campos para completar al insertarlo (lib/snippet-fields.ts).
  return body
    .replace(/\{(nombre|name|nome)\}/gi, name)
    .replace(/\{(primer_nombre|first_name|primeiro_nome)\}/gi, first)
    .replace(/\{(apellido|last_name|sobrenome)\}/gi, rest.join(' '));
}

// Los presets de "cuándo" (posponer, recordar, enviar más tarde) son comunes a
// Inbox y Lines: viven en lib/when-presets.ts.
export { presetDate, SNOOZE_PRESETS, type SnoozePreset } from '../when-presets';

/** Atajos de teclado (como Superhuman). Se muestran en la ayuda (?) y en Ajustes. */
/** Cuántos números de WhatsApp puede vincular una persona en Inbox (cada uno es una instancia en el servidor). */
export const MAX_WHATSAPP_ACCOUNTS = 3;

export const SHORTCUTS: ReadonlyArray<{ keys: string; id: string }> = [
  { keys: 'j / k', id: 'navigate' },
  { keys: 'Enter', id: 'open' },
  { keys: 'Esc', id: 'back' },
  { keys: 'e', id: 'done' },
  { keys: '⇧E', id: 'undone' },
  { keys: 'h', id: 'snooze' },
  { keys: '#', id: 'trash' },
  { keys: '!', id: 'spam' },
  { keys: 'f', id: 'followUp' },
  { keys: 'r', id: 'reply' },
  { keys: 'c', id: 'compose' },
  { keys: 'u', id: 'unread' },
  { keys: 'p', id: 'pin' },
  { keys: 'v', id: 'moveFolder' },
  { keys: '/', id: 'search' },
  { keys: 'g i / g d / g s', id: 'goto' },
  { keys: '⌘J', id: 'ai' },
  { keys: ';', id: 'snippet' },
  { keys: '/', id: 'commands' },
  { keys: '⌘Enter', id: 'send' },
  { keys: '⌘⌥Enter', id: 'sendDone' },
  { keys: 'z', id: 'undo' },
  { keys: '?', id: 'help' },
];

/** Una suscripción de correo (boletín o lista) para "Administrar suscripciones" (lib/inbox/subscriptions.ts). */
export interface SubscriptionDto {
  /** La dirección (en minúsculas). */
  handle: string;
  name: string;
  /** Correos de la lista que llegaron (los que se guardaron). */
  count: number;
  lastAt: string;
  /** El hilo del último correo. */
  threadId: string;
  /** El correo con el que se pide la baja (el último que todavía no la tiene pedida, si no el último). */
  messageId: string;
  method: UnsubMethod | null;
  /** El link de la baja, solo si hay que abrirlo en el navegador. */
  url?: string;
  /** Cuándo pediste la baja (el pedido más nuevo). */
  unsubAt?: string;
  /** Correos de esa dirección que llegaron después de la baja. */
  after: number;
  blocked: boolean;
}
