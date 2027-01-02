/**
 * Groups: números, chats (1:1 y grupos), mensajes, miembros, etiquetas,
 * propiedades, respuestas rápidas y ajustes. Server-only.
 *
 * Todo vive bajo el id del dueño del workspace (`ws`, como el resto de las
 * apps); `actor` es la persona real que hace la acción. Las credenciales de
 * cada número se guardan cifradas (secret-box) y nunca salen por la API: el
 * DTO solo dice qué campos están cargados.
 */
import { randomBytes, randomUUID } from 'crypto';
import { after } from 'next/server';
import { dbBatch, getDb, type BatchStatement } from './db';
import { reArchiveKept, sendUnarchiveMark, snoozeWakeMark } from './wa-archive-sync';
import { pokeLive } from './wa-live';
import { transientError } from './transient-error';
import { fetchStateOf, logMediaFailure, mediaErrorKind } from './wa-media-wire';
import { openWire, sealWire } from './wa-media-wire-seal';
import { publicLink, storeLinkHq, type StoredLink } from './wa-link-thumb';
import { linesSortKey } from './schema/inbox-lines-perf-migration';
import { chatNameHit, chatNameRank, type SearchRank } from './chat-search-rank';
import { excerptAround } from './lines-search-hits';
import { chatKey, lineRefs, siblingsByKey, type SiblingRow } from './groups-same-chat';
import { collapseSameChats, dedupeLineMessages, firstBy, mergedUnread } from './same-chat';
import { open, seal } from './secret-box';
import { emitEventSoon } from './events';
import { currentSendOrigin, type SendOrigin } from './send-origin';
import { mediaOf, storeSavedMedia, type SavedMedia } from './saved-reply-media';
import { deleteOwnedUploads } from './uploads';
import {
  PROVIDER_CAPS,
  PROVIDER_KINDS,
  ProviderError,
  isGroupJid,
  isBotJid,
  isLidJid,
  isValidPhone,
  lidDigits,
  phoneDigits,
  splitPhones,
  type BridgeConfig,
  type CloudConfig,
  type ConnectState,
  type GroupsProvider,
  type InboundEvent,
  type MediaRef,
  type MemberRole,
  type ParticipantAction,
  type ParticipantResult,
  type ProviderConfig,
  type ProviderKind,
} from './groups-provider';
import { MENTION_ALL, keepMentionAll, mentionSendOpts } from './wa-mention-all';
import { writtenMentions } from './wa-mention-jids';
import { cloudProvider } from './groups-provider-cloud';
import { privateQuoteAllowed } from './wa-person';
import { bridgeProvider, MAX_INBOUND_MEDIA } from './groups-provider-bridge';
import {
  baseMime,
  compactInfo,
  imageSize,
  kindFromMime,
  MediaPlanError,
  planOutboundKind,
  wireMimetype,
  type ContactCard,
  type LocationInfo,
  type MediaInfo,
  type MediaKind,
} from './groups-media';
import { fakeProvider, fakeProviderAllowed } from './groups-provider-fake';
import { deleteManagedInstance, managedAvailable, managedProvider, newManagedInstance, queueManagedDelete } from './groups-provider-managed';
import { sampleProvider } from './groups-provider-sample';
import { learnLinesEvents, withLinesMentions } from './groups-wa-names';
import { resolveLidChats } from './wa-contacts';
import type { MentionMap } from './wa-mentions';
import { headerWebhookTarget, type WebhookTarget } from './wa-webhook-secret';
import { storedForwardScore, type ForwardFlag } from './wa-forward';
import { chatAccessSql, maskChat, numberAccessSql, scopeChatCrmRefs, type GroupsViewer } from './groups-access';
import { parsePoll, pollPreview, pollWithVotes, type PollDto, type PollInput, type PollVoteRow } from './groups-polls';
import { eventRsvpsFrom, type WaEventRsvps } from './wa-event-rsvps';
import { DEFAULT_SETTINGS, matchKeyword, mediaKind, normalizeSettings, propertyText, reactionCreatesTicket, type GroupsSettings } from './groups-rules';
import { lineColor, type LineColor } from './line-colors';
import type { NumberStats } from './groups-number-stats';
import { routeSelfChat } from './wa-self-chat';
import { cleanEvent, type WaEventInfo } from './wa-event';
import { EMPTY_INTERNAL_SET, internalPhoneSql, internalPhonesJson, isInternalHandle, lidOf, loadInternalSet } from './internal-contacts';
import { PRESENCE_CHANGED_SQL, presenceRefreshCutoff } from './wa-presence-write';
import { reactorName } from './wa-reactions';
import { delayNotice, restartableProvider } from './wa-delivery-delay';
import { MUTE_ALWAYS, parseMuteUntil } from './mute';
import { pinActive } from './wa-pins';
import { ackApplies } from './wa-ack';
import { lastReactionField, nextLastReaction, type LastReactionDto } from './wa-reaction-preview';
import { appendEditHistorySql, parseEditHistory, type EditVersion } from './wa-edit-history';
import { expiryAt } from './wa-ephemeral-core';

export { mediaKind, propertyText };

const nowIso = () => new Date().toISOString();
const newId = () => randomUUID();

export class GroupsError extends Error {
  constructor(
    public code: string,
    public status = 400,
  ) {
    super(code);
    this.name = 'GroupsError';
  }
}

// ======================================================================
// Números
// ======================================================================

export interface NumberRow {
  id: string;
  user_id: string;
  name: string;
  provider: ProviderKind;
  phone: string;
  status: ConnectState['status'];
  config: string;
  webhook_secret: string;
  last_error: string;
  /** No puede sincronizar el archivado con WhatsApp ('app_state_unavailable'; lib/wa-archive-sync.ts). */
  archive_sync_error?: string;
  /** Lo que vio el chequeo de salud del archivado ('' = bien; lib/wa-archive-health.ts). */
  archive_health?: string;
  /** El último aviso de archivado del teléfono, con una hora de resolución (lib/wa-archive-health.ts). */
  last_archive_event_at?: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  /** Persona dueña de la línea (null = sin dueño). */
  owner_id?: string | null;
  /** 'all' = todo el workspace; 'restricted' = solo dueño, admins y lo que figure en groups_number_access. */
  visibility?: string;
  /** "Confirmaciones de lectura" del WhatsApp de la línea ('all', 'none' o '' sin saber; lib/wa-privacy.ts). */
  read_receipts?: string;
  privacy_at?: string | null;
  /** Color de la línea (lib/line-colors.ts); '' = sin color. */
  color?: string;
  /** Desde cuándo está en `status` (null: línea anterior a la columna, todavía sin cambios). */
  status_since?: string | null;
  /** Grupo de líneas (lib/groups-line-groups.ts); null = sin grupo. */
  line_group_id?: string | null;
  /** Episodio de recepción con demora en curso, JSON ('' = recibe bien; lib/wa-delivery-delay.ts). */
  wa_delay?: string;
  /** Último mensaje recibido en vivo, con 15 minutos de resolución (lib/wa-delivery-delay.ts). */
  wa_last_inbound_at?: string | null;
}

export interface NumberDto {
  id: string;
  name: string;
  provider: ProviderKind;
  phone: string;
  status: ConnectState['status'];
  lastError: string;
  /** La línea no puede sincronizar el archivado con WhatsApp: hay que volver a vincularla (lib/wa-archive-sync.ts). */
  archiveSyncBroken: boolean;
  /** Recibe en tandas atrasadas y reiniciar la conexión no lo arregló (lib/wa-delivery-delay.ts); null si recibe bien. */
  deliveryDelay?: { maxMin: number } | null;
  caps: (typeof PROVIDER_CAPS)[ProviderKind];
  /** Campos de configuración cargados (los secretos nunca se devuelven). */
  configured: Record<string, boolean>;
  /** Campos no secretos, para editar. */
  settings: { baseUrl?: string; session?: string; phoneNumberId?: string; wabaId?: string };
  createdAt: string;
  ownerId: string | null;
  ownerName: string;
  visibility: 'all' | 'restricted';
  /** Color elegido para la línea (lib/line-colors.ts); '' = sin color. */
  color: LineColor | '';
  /** Grupo de líneas al que pertenece (lib/groups-line-groups.ts); null = ninguno. */
  groupId: string | null;
  /** Desde cuándo está en su estado actual; null si no se sabe (ver la migración lines_number_status_since). */
  statusSince: string | null;
  /** Último mensaje y chats abiertos de la línea (lib/groups-number-stats.ts), para la tabla de Números. */
  stats?: NumberStats;
  /** Quién la ve cuando es restringida (solo se devuelve a admins y a quien es dueño de la línea). */
  access?: { personIds: string[]; teamIds: string[] };
  /** Quien mira puede conectarla, editarla y borrarla (lib/groups-number-perms.ts). Lo completan la ruta y la página. */
  canManage?: boolean;
  /**
   * Control completo (lib/groups-number-perms.ts fullNumberControl): QR, conectar, desconectar, importar, con quién se
   * comparte, servidor y credenciales, borrar. Un admin de Lines en una línea ajena administra sin esto.
   */
  fullControl?: boolean;
}

const SECRET_KEYS = ['accessToken', 'appSecret', 'verifyToken', 'apiKey'] as const;
const PLAIN_KEYS = ['baseUrl', 'session', 'phoneNumberId', 'wabaId', 'apiVersion'] as const;

export function readConfig(row: Pick<NumberRow, 'config'>): ProviderConfig {
  const plain = open(row.config);
  if (!plain) return {};
  try {
    return JSON.parse(plain) as ProviderConfig;
  } catch {
    return {};
  }
}

export function toNumberDto(row: NumberRow): NumberDto {
  const cfg = readConfig(row);
  const configured: Record<string, boolean> = {};
  for (const k of [...SECRET_KEYS, ...PLAIN_KEYS]) configured[k] = Boolean((cfg as Record<string, unknown>)[k]);
  return {
    id: row.id,
    name: row.name,
    provider: row.provider,
    phone: row.phone,
    status: row.status,
    lastError: row.last_error,
    archiveSyncBroken: !!row.archive_sync_error || !!row.archive_health,
    deliveryDelay: row.status === 'connected' ? delayNotice(row.wa_delay, Date.now(), restartableProvider(row.provider)) : null,
    caps: PROVIDER_CAPS[row.provider],
    configured,
    // La instancia administrada es nuestra: su servidor y su nombre no se muestran.
    settings: row.provider === 'managed' || row.provider === 'sample' ? {} : { baseUrl: cfg.baseUrl, session: cfg.session, phoneNumberId: cfg.phoneNumberId, wabaId: cfg.wabaId },
    createdAt: row.created_at,
    ownerId: row.owner_id ?? null,
    ownerName: '',
    visibility: row.visibility === 'restricted' ? 'restricted' : 'all',
    color: lineColor(row.color),
    groupId: row.line_group_id ?? null,
    statusSince: row.status_since ?? null,
  };
}

/**
 * Proveedores que esta instancia ofrece al conectar: el QR administrado solo
 * si el servidor tiene su config, el falso solo en tests/demo. El de ejemplo
 * no se agrega a mano (lo carga "Probar con datos de ejemplo").
 */
export function availableProviders(): ProviderKind[] {
  return PROVIDER_KINDS.filter((k) => {
    if (k === 'managed') return managedAvailable();
    if (k === 'sample') return false;
    if (k === 'fake') return fakeProviderAllowed();
    return true;
  });
}

function cleanConfig(kind: ProviderKind, input: Record<string, unknown>, prev: ProviderConfig = {}): ProviderConfig {
  const str = (k: string, max = 500) => {
    const v = input[k];
    if (typeof v !== 'string') return undefined;
    const t = v.trim().slice(0, max);
    return t || undefined;
  };
  const out: Record<string, string | undefined> = { ...(prev as Record<string, string | undefined>) };
  const keys: readonly string[] =
    kind === 'cloud'
      ? ['phoneNumberId', 'accessToken', 'appSecret', 'verifyToken', 'wabaId', 'apiVersion']
      : kind === 'fake' || kind === 'managed' || kind === 'sample'
        ? []
        : ['baseUrl', 'apiKey', 'session'];
  for (const k of keys) {
    const v = str(k, k === 'accessToken' ? 2000 : 500);
    // Un secreto vacío al editar conserva el anterior.
    if (v !== undefined) out[k] = v;
  }
  if (kind === 'cloud') {
    if (!out.phoneNumberId || !/^\d{5,30}$/.test(out.phoneNumberId)) throw new GroupsError('invalid_phone_number_id');
    if (!out.accessToken) throw new GroupsError('missing_access_token');
    if (!out.appSecret) throw new GroupsError('missing_app_secret');
    if (out.apiVersion && !/^v\d{1,2}\.\d$/.test(out.apiVersion)) throw new GroupsError('invalid_api_version');
    // Lo elige la persona y lo pega también en Meta: no hace falta devolverlo nunca.
    if (!out.verifyToken || out.verifyToken.length < 8) throw new GroupsError('missing_verify_token');
  } else if (kind === 'waha' || kind === 'evolution') {
    if (!out.baseUrl || !/^https?:\/\/[^\s]+$/.test(out.baseUrl)) throw new GroupsError('invalid_base_url');
    out.baseUrl = out.baseUrl.replace(/\/+$/, '');
    if (!out.apiKey) throw new GroupsError('missing_api_key');
    if (out.session && !/^[A-Za-z0-9_-]{1,60}$/.test(out.session)) throw new GroupsError('invalid_session');
  }
  return out as ProviderConfig;
}

/**
 * Líneas del workspace. Con `viewer`, solo las que esa persona puede ver
 * (visibilidad por línea); los admins reciben además quién las ve. Dueño y
 * lista de acceso se arman con dos consultas, no una por línea.
 */
export async function listNumbers(ws: string, viewer?: GroupsViewer): Promise<NumberDto[]> {
  const db = getDb();
  const access = numberAccessSql(viewer, 'n');
  const rows = (await db
    .prepare(`SELECT n.* FROM groups_numbers n WHERE n.user_id = ?${access ? ` AND ${access.sql}` : ''} ORDER BY n.created_at`)
    .all(ws, ...(access?.args ?? []))) as NumberRow[];
  if (rows.length === 0) return [];
  const ownerIds = [...new Set(rows.map((r) => r.owner_id).filter((x): x is string => Boolean(x)))];
  const names = new Map<string, string>();
  if (ownerIds.length) {
    const us = (await db
      .prepare(`SELECT id, name, email FROM users WHERE id IN (${ownerIds.map(() => '?').join(',')})`)
      .all(...ownerIds)) as Array<{ id: string; name: string | null; email: string }>;
    for (const u of us) names.set(u.id, u.name || u.email);
  }
  const lists = new Map<string, { personIds: string[]; teamIds: string[] }>();
  // Quién ve cada línea: los admins, de todas; un member, solo de las que son suyas (las comparte él).
  const showAccess = (r: NumberRow) => !viewer?.linesScoped || (Boolean(r.owner_id) && r.owner_id === viewer.me);
  if (rows.some(showAccess)) {
    const acc = (await db
      .prepare(`SELECT a.number_id, a.kind, a.ref_id FROM groups_number_access a JOIN groups_numbers n ON n.id = a.number_id WHERE n.user_id = ?`)
      .all(ws)) as Array<{ number_id: string; kind: 'person' | 'team'; ref_id: string }>;
    for (const a of acc) {
      const l = lists.get(a.number_id) ?? { personIds: [], teamIds: [] };
      (a.kind === 'person' ? l.personIds : l.teamIds).push(a.ref_id);
      lists.set(a.number_id, l);
    }
  }
  return rows.map((r) => {
    const d = toNumberDto(r);
    d.ownerName = r.owner_id ? (names.get(r.owner_id) ?? '') : '';
    if (showAccess(r)) d.access = lists.get(r.id) ?? { personIds: [], teamIds: [] };
    return d;
  });
}

/**
 * Líneas caídas: tenían chats (estuvieron conectadas) y ahora piden QR, se
 * desconectaron o dan error. La bandeja muestra un aviso para reconectarlas.
 */
export async function droppedNumbers(
  ws: string,
  viewer?: GroupsViewer,
): Promise<Array<{ id: string; name: string; phone: string; status: string; qr: boolean; provider: ProviderKind; owner_id: string | null }>> {
  const access = numberAccessSql(viewer, 'n');
  const rows = (await getDb()
    .prepare(
      `SELECT n.id, n.name, n.phone, n.status, n.provider, n.owner_id FROM groups_numbers n
       WHERE n.user_id = ? AND n.status IN ('qr', 'disconnected', 'error')${access ? ` AND ${access.sql}` : ''}
         AND EXISTS (SELECT 1 FROM groups_chats c WHERE c.number_id = n.id) ORDER BY n.created_at`,
    )
    .all(ws, ...(access?.args ?? []))) as Array<{ id: string; name: string; phone: string; status: string; provider: ProviderKind; owner_id: string | null }>;
  // provider y owner_id son para el servidor (lib/groups-line-twins.ts withElsewhere los saca antes de responder).
  return rows.map((r) => ({ id: r.id, name: r.name, phone: r.phone, status: r.status, qr: PROVIDER_CAPS[r.provider]?.qr ?? false, provider: r.provider, owner_id: r.owner_id ?? null }));
}

/**
 * Líneas conectadas que reciben en tandas atrasadas y no se curaron solas (lib/wa-delivery-delay.ts): la bandeja
 * pide volver a vincularlas. Lee solo las filas con un episodio abierto (índice parcial sobre wa_delay).
 */
export async function delayedNumbers(ws: string, viewer?: GroupsViewer): Promise<Array<{ id: string; name: string; phone: string; maxMin: number }>> {
  const access = numberAccessSql(viewer, 'n');
  const rows = (await getDb()
    .prepare(
      `SELECT n.id, n.name, n.phone, n.provider, n.wa_delay FROM groups_numbers n
       WHERE n.wa_delay <> '' AND n.user_id = ? AND n.status = 'connected'${access ? ` AND ${access.sql}` : ''} ORDER BY n.created_at`,
    )
    .all(ws, ...(access?.args ?? []))) as Array<{ id: string; name: string; phone: string; provider: string; wa_delay: string }>;
  const { delayNotice, restartableProvider } = await import('./wa-delivery-delay');
  const now = Date.now();
  return rows.flatMap((r) => {
    const d = delayNotice(r.wa_delay, now, restartableProvider(r.provider));
    return d ? [{ id: r.id, name: r.name, phone: r.phone, maxMin: d.maxMin }] : [];
  });
}

/**
 * Líneas conectadas que no pueden sincronizar el archivado con WhatsApp (archive_sync_error; lib/wa-archive-sync.ts):
 * la bandeja lo avisa arriba de la lista, no solo en Ajustes. La línea de prueba (sample) no cuenta.
 */
export async function archiveBrokenNumbers(ws: string, viewer?: GroupsViewer): Promise<Array<{ id: string; name: string; phone: string }>> {
  const access = numberAccessSql(viewer, 'n');
  return (await getDb()
    .prepare(
      `SELECT n.id, n.name, n.phone FROM groups_numbers n
       WHERE n.user_id = ? AND (n.archive_sync_error <> '' OR n.archive_health <> '') AND n.status = 'connected' AND n.provider <> 'sample'${access ? ` AND ${access.sql}` : ''} ORDER BY n.created_at`,
    )
    .all(ws, ...(access?.args ?? []))) as Array<{ id: string; name: string; phone: string }>;
}

export async function getNumberRow(ws: string, id: string): Promise<NumberRow | null> {
  return ((await getDb().prepare('SELECT * FROM groups_numbers WHERE id = ? AND user_id = ?').get(id, ws)) as NumberRow) ?? null;
}

export async function getNumberRowById(id: string): Promise<NumberRow | null> {
  return ((await getDb().prepare('SELECT * FROM groups_numbers WHERE id = ?').get(id)) as NumberRow) ?? null;
}

export async function createNumber(
  ws: string,
  actor: string,
  input: { name?: string; provider: string; config?: Record<string, unknown>; ownerId?: string | null; visibility?: 'all' | 'restricted' },
): Promise<NumberDto> {
  const kind = input.provider as ProviderKind;
  if (!availableProviders().includes(kind)) throw new GroupsError('invalid_provider');
  // Los números del proveedor de prueba (solo existe en tests) no cuentan ni tienen tope: la suite e2e crea decenas en el mismo workspace.
  const count = (await getDb().prepare("SELECT COUNT(*) AS c FROM groups_numbers WHERE user_id = ? AND provider <> 'fake'").get(ws)) as { c: number };
  if (kind !== 'fake' && Number(count.c) >= 50) throw new GroupsError('too_many_numbers');
  const cfg = cleanConfig(kind, input.config ?? {});
  if ((kind === 'waha' || kind === 'evolution') && !cfg.session) cfg.session = `zs-${randomBytes(4).toString('hex')}`;
  // QR administrado: nombre y token de la instancia los genera el servidor.
  if (kind === 'managed') Object.assign(cfg, newManagedInstance());
  const id = newId();
  const now = nowIso();
  await getDb()
    .prepare(
      `INSERT INTO groups_numbers (id, user_id, name, provider, status, config, webhook_secret, created_by, created_at, updated_at, owner_id, visibility, status_since)
       VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      ws,
      (input.name ?? '').trim().slice(0, 80) || defaultNumberName(kind),
      kind,
      seal(JSON.stringify(cfg)),
      randomBytes(24).toString('hex'),
      actor,
      now,
      now,
      input.ownerId ?? null,
      input.visibility === 'restricted' ? 'restricted' : 'all',
      now,
    );
  return toNumberDto((await getNumberRow(ws, id)) as NumberRow);
}

function defaultNumberName(kind: ProviderKind): string {
  return kind === 'managed' ? 'WhatsApp' : kind === 'cloud' ? 'WhatsApp Cloud API' : kind === 'waha' ? 'WAHA' : kind === 'evolution' ? 'Evolution API' : 'Demo number';
}

export async function updateNumber(
  ws: string,
  id: string,
  input: { name?: string; config?: Record<string, unknown>; color?: unknown },
): Promise<NumberDto> {
  const row = await getNumberRow(ws, id);
  if (!row) throw new GroupsError('not_found', 404);
  const sets: string[] = [];
  const args: Array<string> = [];
  if (input.color !== undefined) {
    // '' o null quitan el color; un valor fuera de la paleta es un error.
    const c = input.color === null || input.color === '' ? '' : lineColor(input.color);
    if (input.color && !c) throw new GroupsError('invalid_color');
    sets.push('color = ?');
    args.push(c);
  }
  if (typeof input.name === 'string') {
    sets.push('name = ?');
    args.push(input.name.trim().slice(0, 80) || row.name);
  }
  if (input.config) {
    sets.push('config = ?');
    args.push(seal(JSON.stringify(cleanConfig(row.provider, input.config, readConfig(row)))));
  }
  if (sets.length) {
    await getDb()
      .prepare(`UPDATE groups_numbers SET ${sets.join(', ')}, updated_at = ? WHERE id = ? AND user_id = ?`)
      .run(...args, nowIso(), id, ws);
  }
  return toNumberDto((await getNumberRow(ws, id)) as NumberRow);
}

/**
 * Borra la línea con sus chats. Con `keepSession`, la sesión de WhatsApp no se cierra ni se borra: la tomó otra
 * línea (lib/groups-line-twins.ts, "Mover acá").
 */
export async function deleteNumber(ws: string, id: string, opts: { keepSession?: boolean } = {}): Promise<boolean> {
  const row = await getNumberRow(ws, id);
  if (!row) return false;
  // El número de ejemplo se lleva todo lo suyo (tickets, tareas, etiquetas que creó).
  if (row.provider === 'sample') {
    const { clearSampleData } = await import('./groups-sample');
    return clearSampleData(ws);
  }
  if (opts.keepSession) {
    // Nada que cerrar: la sesión sigue viva en la línea que la tomó.
  } else if (row.provider === 'managed') {
    // Sin la config del servidor no se puede borrar la instancia: no se borra el número a ciegas.
    if (!managedAvailable()) throw new GroupsError('bridge_unavailable', 503);
    const session = String(readConfig(row).session ?? '');
    try {
      await deleteManagedInstance(session);
    } catch {
      await queueManagedDelete(session);
    }
  } else {
    // Cierra la sesión; si el proveedor no está, se borra igual.
    await safeDisconnect(row);
  }
  const files = await inboundUploads('m.number_id = ?', [id]);
  const r = await getDb().prepare('DELETE FROM groups_numbers WHERE id = ? AND user_id = ?').run(id, ws);
  if (r.changes > 0) await deleteStoredFiles(files);
  // La libreta de WhatsApp del número se va con él.
  if (r.changes > 0) await import('./wa-contacts').then((m) => m.forgetContacts('lines', id)).catch(() => null);
  // Y las respuestas a eventos que esperaban a su evento (lib/wa-event-waiting.ts).
  if (r.changes > 0) await import('./wa-event-waiting').then((m) => m.forgetWaitingResponses('lines', id)).catch(() => null);
  return r.changes > 0;
}

/** Archivos recibidos que guardamos nosotros (storeInboundMedia): son de un solo mensaje, se pueden borrar con él. */
async function inboundUploads(where: string, args: string[]): Promise<string[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT m.media_url FROM groups_messages m WHERE ${where} AND m.direction = 'in'
         AND (m.media_url LIKE '/api/files/%' OR m.media_url LIKE '/uploads/chat/%' OR m.media_url LIKE 'https://%.public.blob.vercel-storage.com/chat/%')`,
    )
    .all(...args)) as Array<{ media_url: string }>;
  return [...new Set(rows.map((r) => r.media_url))];
}

async function deleteStoredFiles(urls: string[]): Promise<void> {
  if (urls.length === 0) return;
  const { deleteUploads } = await import('./uploads');
  await deleteUploads(urls).catch(() => null);
}

/** El adaptador del número, con sus credenciales descifradas. */
export function providerFor(row: NumberRow): GroupsProvider {
  const cfg = readConfig(row);
  switch (row.provider) {
    case 'cloud':
      return cloudProvider(cfg as CloudConfig);
    case 'waha':
    case 'evolution':
      return bridgeProvider(row.provider, cfg as BridgeConfig, { webhookSecret: row.webhook_secret });
    case 'managed':
      if (!managedAvailable()) throw new GroupsError('provider_unavailable', 503);
      // Con todo el historial: WhatsApp lo manda solo al vincular y solo si la instancia lo pide (ver groups-import.ts).
      return managedProvider(cfg, { fullHistory: true });
    case 'sample':
      return sampleProvider(row.id);
    case 'fake':
      if (!fakeProviderAllowed()) throw new GroupsError('provider_unavailable', 503);
      return fakeProvider(row.id);
    default:
      throw new GroupsError('provider_unavailable', 503);
  }
}

/** Base pública para los webhooks (lo que el proveedor puede alcanzar). */
export function groupsBaseUrl(origin?: string | null): string {
  const env = process.env.GROUPS_WEBHOOK_BASE_URL || process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_SITE_URL;
  return String(env || origin || 'http://localhost:3000').replace(/\/+$/, '');
}

/**
 * URL con el secreto en la ruta. La usa la Cloud API de Meta (se pega a mano en la app de Meta y no
 * deja mandar headers propios); para los demás proveedores es la ruta vieja, que se sigue aceptando.
 */
export function webhookUrlFor(row: Pick<NumberRow, 'id' | 'webhook_secret'>, origin?: string | null): string {
  return `${groupsBaseUrl(origin)}/api/groups/webhook/${row.id}/${row.webhook_secret}`;
}

/** Lo que se le registra al proveedor: con el secreto en un header (lib/wa-webhook-secret.ts), salvo la Cloud API. */
export function webhookTargetFor(row: Pick<NumberRow, 'id' | 'webhook_secret' | 'provider'>, origin?: string | null): WebhookTarget {
  if (row.provider === 'cloud') return { url: webhookUrlFor(row, origin), headers: {} };
  return headerWebhookTarget(groupsBaseUrl(origin), '/api/groups/webhook', row.id, row.webhook_secret);
}

export function providerErrorCode(err: unknown): string {
  if (err instanceof ProviderError) return err.code;
  if (err instanceof GroupsError) return err.code;
  return 'provider_error';
}

async function saveState(row: NumberRow, state: ConnectState | null, error = ''): Promise<void> {
  const status = state?.status ?? 'error';
  const now = nowIso();
  // status_since solo se mueve cuando el estado cambia (el SET lee los valores de antes del UPDATE).
  await getDb()
    .prepare('UPDATE groups_numbers SET status_since = CASE WHEN status = ? THEN status_since ELSE ? END, status = ?, phone = ?, last_error = ?, updated_at = ? WHERE id = ?')
    .run(status, now, status, state?.phone ? phoneDigits(state.phone) : row.phone, error, now, row.id);
  // Recién conectado: se leen sus confirmaciones de lectura (lib/wa-privacy.ts).
  if (state?.status === 'connected' && row.status !== 'connected') {
    const { refreshPrivacy } = await import('./wa-privacy');
    try {
      await refreshPrivacy('lines', row.id, providerFor(row));
    } catch {
      // Sin proveedor válido: se lee en el repaso diario.
    }
  }
  // Recién conectado: se importan sus chats y mensajes (una vez; "Reimportar" lo repite).
  if (state?.status === 'connected' && row.status !== 'connected' && (row.provider === 'managed' || row.provider === 'evolution')) {
    const { queueImport, kickImport } = await import('./groups-import');
    if (await queueImport(row, { restart: false }).catch(() => false)) await kickImport(row.id);
  }
}

export async function connectNumber(ws: string, id: string, origin?: string | null): Promise<ConnectState> {
  const row = await getNumberRow(ws, id);
  if (!row) throw new GroupsError('not_found', 404);
  try {
    const target = webhookTargetFor(row, origin);
    const state = await providerFor(row).connect(target.url, target.headers);
    await saveState(row, state);
    return state;
  } catch (err) {
    const code = providerErrorCode(err);
    await saveState(row, null, code);
    throw new GroupsError(code, 502);
  }
}

/**
 * Código para vincular la línea desde el teléfono en vez de escanear el QR: la sesión ya arrancó (connectNumber) y
 * el teléfono es el de esa línea, con código de país. Una línea ya vinculada no lo necesita (409).
 */
export async function pairNumber(ws: string, id: string, phone: string): Promise<{ code: string }> {
  const row = await getNumberRow(ws, id);
  if (!row) throw new GroupsError('not_found', 404);
  const digits = phoneDigits(phone);
  if (digits.length < 8 || digits.length > 15) throw new GroupsError('invalid_phone', 400);
  const provider = providerFor(row);
  if (!provider.caps.pairing || !provider.pairingCode) throw new GroupsError('pairing_unsupported', 400);
  try {
    if ((await provider.state()).status === 'connected') throw new GroupsError('already_connected', 409);
    return { code: await provider.pairingCode(digits) };
  } catch (err) {
    if (err instanceof GroupsError) throw err;
    const code = providerErrorCode(err);
    throw new GroupsError(code, code === 'invalid_phone' ? 400 : 502);
  }
}

export async function refreshNumber(ws: string, id: string): Promise<ConnectState> {
  const row = await getNumberRow(ws, id);
  if (!row) throw new GroupsError('not_found', 404);
  try {
    const state = await providerFor(row).state();
    await saveState(row, state);
    return state;
  } catch (err) {
    const code = providerErrorCode(err);
    await saveState(row, null, code);
    throw new GroupsError(code, 502);
  }
}

export async function disconnectNumber(ws: string, id: string): Promise<void> {
  const row = await getNumberRow(ws, id);
  if (!row) throw new GroupsError('not_found', 404);
  await safeDisconnect(row);
  await saveState(row, { status: 'disconnected' });
  const { clearArchiveSyncError } = await import('./wa-archive-sync');
  await clearArchiveSyncError('lines', row.id).catch(() => null);
  const { clearDelay } = await import('./wa-delivery-delay');
  await clearDelay('lines', row.id).catch(() => null);
}

async function safeDisconnect(row: NumberRow): Promise<void> {
  try {
    await providerFor(row).disconnect();
  } catch {
    // Sin red o sin config: el número igual queda desconectado acá.
  }
}

// ======================================================================
// Chats
// ======================================================================

export interface ChatRow {
  id: string;
  user_id: string;
  number_id: string;
  folder_id?: string | null;
  provider_chat_id: string;
  kind: 'dm' | 'group';
  name: string;
  phone: string;
  description: string;
  invite_link: string;
  member_count: number;
  assigned_to: string | null;
  properties: string;
  crm_contact_id: string | null;
  crm_company_id: string | null;
  agent_id: string | null;
  agent_conversation_id: string | null;
  status: 'open' | 'closed';
  unread_count: number;
  last_message_at: string | null;
  last_message_preview: string;
  /** La última reacción del chat, para la fila de la lista (JSON de lib/wa-reaction-preview.ts). */
  last_reaction?: string | null;
  awaiting_since: string | null;
  flagged_at: string | null;
  pinned_at?: string | null;
  /** Favoritos (como la lista de WhatsApp): desde cuándo. */
  favorite_at?: string | null;
  /** Solo en la lista y en getChat: la persona del chat 1:1 es VIP (groups_vips). */
  vip_hit?: number | null;
  assigned_team_id?: string | null;
  created_at: string;
  updated_at: string;
  picture_url?: string;
  announce?: number;
  locked?: number;
  ephemeral?: number;
  left_at?: string | null;
  muted_until?: string | null;
  marked_unread?: number;
  archived_at?: string | null;
  /** 1: "Mantener archivado" (ni un mensaje ni el teléfono lo sacan de Archivados; trigger en la base). */
  keep_archived?: number;
  /** Pospuesto hasta esta fecha: archivado hasta que vuelve (vence, llega un mensaje o se cancela). */
  snoozed_until?: string | null;
  /** 1: el pospuesto archivó el chat (no estaba archivado); al cancelarlo vuelve a la lista. */
  snooze_archived?: number;
  hidden_at?: string | null;
  presence?: string | null;
  presence_who?: string | null;
  presence_at?: string | null;
  /** 1:1: cuándo llegó el último aviso de que el contacto se fue de WhatsApp ("últ. vez"). */
  last_seen_at?: string | null;
  /** Desde cuándo le falta un mensaje que WhatsApp no pudo entregar (lib/wa-history-gaps.ts). */
  history_gap_at?: string | null;
  /** 1:1 bloqueado en WhatsApp desde Lines (lib/groups-block.ts): cuándo. */
  blocked_at?: string | null;
}

export interface LabelDto {
  id: string;
  name: string;
  color: string;
}

export interface ChatDto {
  id: string;
  numberId: string;
  /** Carpeta personal de quien pide (null = en ninguna suya). */
  folderId: string | null;
  /** Carpeta del equipo (la misma para todos; null o ausente = en ninguna). */
  teamFolderId?: string | null;
  kind: 'dm' | 'group';
  name: string;
  phone: string;
  description: string;
  /** Chat 1:1: la "info" (estado) del contacto en WhatsApp, de la libreta del número (solo al abrir el chat). */
  about?: string;
  inviteLink: string;
  memberCount: number;
  assignedTo: string | null;
  assignedTeamId: string | null;
  /** Fijado arriba de la lista. */
  pinned: boolean;
  /** En Favoritos (la lista de WhatsApp). Solo si lo está. */
  favorite?: boolean;
  /** La persona del chat 1:1 es VIP del equipo (lib/groups-vip.ts). Solo si lo es. */
  vip?: boolean;
  /** La persona del chat 1:1 es interna: del equipo o de la empresa (lib/internal-contacts.ts). Solo si lo es. */
  internal?: boolean;
  properties: Record<string, unknown>;
  crmContactId: string | null;
  crmCompanyId: string | null;
  agentId: string | null;
  status: 'open' | 'closed';
  unread: number;
  /** Grupo con un no leído que menciona a la línea o responde a un mensaje suyo: el "@" de la lista (lib/wa-unread-mentions.ts). */
  mentioned?: boolean;
  lastMessageAt: string | null;
  lastMessagePreview: string;
  awaitingSince: string | null;
  flagged: boolean;
  labels: LabelDto[];
  createdAt: string;
  /** Ajustes del grupo (lib/groups-org.ts). */
  pictureUrl: string;
  announce: boolean;
  locked: boolean;
  ephemeral: number;
  leftAt: string | null;
  /** Grupo: el rol de la línea según los miembros guardados (null si no se sabe). Solo en getChat. */
  selfRole?: MemberRole | null;
  /** Silenciado (sin avisos push), como en WhatsApp. */
  muted: boolean;
  /** Hasta cuándo está silenciado (MUTE_ALWAYS de lib/mute.ts: siempre). null si no lo está. */
  mutedUntil: string | null;
  /** Marcado como no leído a mano (WhatsApp muestra un punto, sin número). */
  markedUnread: boolean;
  /** Archivado: fuera de la lista principal, en "Archivados". */
  archived: boolean;
  /** "Mantener archivado": ni los mensajes ni el teléfono lo sacan de Archivados. */
  keepArchived: boolean;
  /** Pospuesto hasta esta fecha (está en Archivados hasta que vuelve). null: no está pospuesto. */
  snoozedUntil: string | null;
  /** Eliminado de Lines ("Eliminar chat"): cuándo. Solo en la lista de eliminados. */
  hiddenAt?: string | null;
  /** Lo que hace el contacto ahora (escribiendo, grabando, en línea), si es reciente. */
  presence?: ChatPresence | null;
  /** 1:1: la última vez que el contacto estuvo en WhatsApp ("últ. vez hoy a las 14:05"), si WhatsApp la mandó. */
  lastSeenAt?: string | null;
  /** El último mensaje (para la vista previa con tildes): dirección y estado. */
  lastDirection?: string | null;
  lastStatus?: string | null;
  /**
   * 1:1 de una línea con las confirmaciones de lectura apagadas: el WhatsApp del teléfono no muestra si el
   * otro leyó, zerosoft sí (le llega el aviso). Solo cambia la explicación de las tildes azules.
   */
  readHidden?: boolean;
  lastSender?: string | null;
  /** Duración (segundos) si el último fue audio o nota de voz; tipo de media o "deleted". */
  lastDuration?: number | null;
  lastKind?: string | null;
  /** Lo último del chat es una reacción: la fila la muestra en lugar del último mensaje, como WhatsApp. */
  lastReaction?: LastReactionDto;
  /** Fragmento del mensaje que coincide con la búsqueda. */
  match?: string;
  /** Los mensajes del chat que coinciden con la búsqueda, del más nuevo al más viejo (hasta SEARCH_HITS_PER_CHAT). */
  matches?: ChatMatch[];
  /** Empresa (o, si no hay, negocio) de HubSpot vinculada al chat (lib/groups-hubspot.ts). */
  hubspotName?: string;
  /** 1:1 con el contacto bloqueado en WhatsApp (desde Lines). */
  blocked?: boolean;
  /** La línea puede bloquear a este contacto (1:1, conectada, proveedor con bloqueo). Solo en getChat. */
  canBlock?: boolean;
  /** Le falta un mensaje que WhatsApp no pudo entregar: al abrirlo se pide el historial (lib/wa-history-gaps.ts). */
  historyGap?: boolean;
  /**
   * El mismo chat en otras líneas (lib/groups-same-chat.ts): la bandeja lo lista una vez, con `unread` sumado, y
   * el hilo junta los mensajes de todas. Solo si está en más de una línea que quien mira ve.
   */
  lines?: import('./same-chat').ChatLineRef[];
}

export interface ChatPresence {
  state: 'composing' | 'recording' | 'available';
  /** En grupos: el nombre de quien escribe, si lo conocemos (nunca el teléfono). */
  name: string;
  at: string;
}

/** Cuánto vale cada presencia: "escribiendo" se renueva cada pocos segundos; "en línea" dura hasta que se va. */
const PRESENCE_TTL_MS: Record<ChatPresence['state'], number> = { composing: 25_000, recording: 25_000, available: 10 * 60_000 };

export function chatPresence(row: Pick<ChatRow, 'presence' | 'presence_who' | 'presence_at'>, now = Date.now()): ChatPresence | null {
  const state = row.presence as ChatPresence['state'] | null | undefined;
  if (!state || !(state in PRESENCE_TTL_MS) || !row.presence_at) return null;
  const at = Date.parse(row.presence_at);
  if (!Number.isFinite(at) || now - at > PRESENCE_TTL_MS[state]) return null;
  return { state, name: '', at: row.presence_at };
}

/** Presencia con el nombre de quien escribe en un grupo (miembros guardados, libreta de la línea o teléfono). */
export async function presenceWithName(row: ChatRow): Promise<ChatPresence | null> {
  const p = chatPresence(row);
  if (!p || row.kind !== 'group' || !row.presence_who) return p;
  return (await presenceNames([row])).get(row.id) ?? p;
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** Un grupo cuyo asunto todavía no llegó: las mismas palabras que Inbox (list.group en messages/<idioma>/inbox.json), nunca el id. No se guarda: el asunto lo completa. */
const GROUP_CHAT_NAME: Record<string, string> = { es: 'Grupo', en: 'Group', pt: 'Grupo' };

/** Nombre visible: el del grupo o contacto, o el teléfono con +. */
export function chatDisplayName(row: Pick<ChatRow, 'name' | 'phone' | 'provider_chat_id'>, locale = 'en'): string {
  if (row.name) return row.name;
  if (row.phone) return `+${row.phone}`;
  const lang = locale.slice(0, 2);
  // Un id "@lid" de WhatsApp no es un teléfono, ni el de un grupo un nombre: no se muestran.
  if (isLidJid(row.provider_chat_id)) return LID_CHAT_NAME[lang] ?? LID_CHAT_NAME.en;
  if (isGroupJid(row.provider_chat_id)) return GROUP_CHAT_NAME[lang] ?? GROUP_CHAT_NAME.en;
  return row.provider_chat_id;
}

function unnamedGroup(row: Pick<ChatRow, 'name' | 'provider_chat_id'>): boolean {
  return !row.name && isGroupJid(row.provider_chat_id);
}

/** El idioma de la persona (para los nombres genéricos de chats sin nombre). */
async function viewerLocale(userId: string): Promise<string> {
  const row = (await getDb().prepare('SELECT locale FROM users WHERE id = ?').get(userId)) as { locale?: string | null } | undefined;
  return String(row?.locale ?? '') || 'en';
}

export function toChatDto(row: ChatRow, labels: LabelDto[] = [], locale?: string): ChatDto {
  return {
    id: row.id,
    numberId: row.number_id,
    // La carpeta es de cada persona (groups_chat_folders): la pone quien arma la respuesta para esa persona
    // (listChats). La columna folder_id de antes no se lee.
    folderId: null,
    kind: row.kind,
    name: chatDisplayName(row, locale),
    phone: row.phone,
    description: row.description,
    inviteLink: row.invite_link,
    memberCount: row.member_count,
    assignedTo: row.assigned_to,
    assignedTeamId: row.assigned_team_id ?? null,
    pinned: Boolean(row.pinned_at),
    ...(row.favorite_at ? { favorite: true } : {}),
    ...(row.vip_hit ? { vip: true } : {}),
    properties: parseJson<Record<string, unknown>>(row.properties, {}),
    crmContactId: row.crm_contact_id,
    crmCompanyId: row.crm_company_id,
    agentId: row.agent_id,
    status: row.status,
    unread: row.unread_count,
    lastMessageAt: row.last_message_at,
    lastMessagePreview: row.last_message_preview,
    awaitingSince: row.awaiting_since,
    flagged: Boolean(row.flagged_at),
    labels,
    createdAt: row.created_at,
    // Chat 1:1: la foto guardada de la persona en la libreta (al día, dmAvatar en lib/wa-contact-pictures.ts)
    // y, si no hay, la del chat.
    pictureUrl: (row.kind === 'dm' && (row as ChatRow & { contact_picture?: string | null }).contact_picture) || row.picture_url || '',
    announce: Boolean(row.announce),
    locked: Boolean(row.locked),
    ephemeral: Number(row.ephemeral ?? 0),
    leftAt: row.left_at ?? null,
    muted: Boolean(row.muted_until && row.muted_until > new Date().toISOString()),
    mutedUntil: row.muted_until && row.muted_until > new Date().toISOString() ? row.muted_until : null,
    markedUnread: Boolean(row.marked_unread),
    archived: Boolean(row.archived_at),
    keepArchived: Boolean(row.keep_archived),
    snoozedUntil: row.snoozed_until && row.snoozed_until > new Date().toISOString() ? row.snoozed_until : null,
    ...(row.hidden_at ? { hiddenAt: row.hidden_at } : {}),
    presence: chatPresence(row),
    ...(row.kind === 'dm' && row.last_seen_at ? { lastSeenAt: row.last_seen_at } : {}),
    ...(row.history_gap_at ? { historyGap: true } : {}),
    ...(row.kind === 'dm' && row.blocked_at ? { blocked: true } : {}),
  };
}

export async function labelsFor(chatIds: string[]): Promise<Map<string, LabelDto[]>> {
  const out = new Map<string, LabelDto[]>();
  if (chatIds.length === 0) return out;
  const marks = chatIds.map(() => '?').join(',');
  const rows = (await getDb()
    .prepare(
      `SELECT cl.chat_id, l.id, l.name, l.color FROM groups_chat_labels cl JOIN groups_labels l ON l.id = cl.label_id
       WHERE cl.chat_id IN (${marks}) ORDER BY l.name COLLATE NOCASE`,
    )
    .all(...chatIds)) as Array<{ chat_id: string; id: string; name: string; color: string }>;
  for (const r of rows) {
    const list = out.get(r.chat_id) ?? [];
    list.push({ id: r.id, name: r.name, color: r.color });
    out.set(r.chat_id, list);
  }
  return out;
}

export async function getChatRow(ws: string, id: string): Promise<ChatRow | null> {
  return ((await getDb().prepare('SELECT * FROM groups_chats WHERE id = ? AND user_id = ?').get(id, ws)) as ChatRow) ?? null;
}

/**
 * Un chat con todo lo que muestra su cabecera y su ficha. `known` es la fila si quien llama ya la leyó (no se
 * vuelve a pedir). Lo que se le suma sale de lecturas que no dependen entre sí y van juntas: en Turso cada
 * una es una ida y vuelta, y en serie eran hasta diez antes de poder mostrar el chat.
 */
export async function getChat(ws: string, id: string, locale?: string, known?: ChatRow | null): Promise<ChatDto | null> {
  const row = known && known.id === id && known.user_id === ws ? { ...known } : await getChatRow(ws, id);
  if (!row) return null;
  const dm = row.kind === 'dm';
  const lidKey = dm && !row.phone && isLidJid(row.provider_chat_id);
  const [picturesMod, vipMod, contactsMod, phoneMod, blockMod] = await Promise.all([
    dm ? import('./wa-contact-pictures') : null,
    dm && row.phone ? import('./groups-vip') : null,
    import('./wa-contacts'),
    lidKey ? import('./wa-contact-phone') : null,
    dm ? import('./groups-block') : null,
  ]);
  const scope = { app: 'lines' as const, accountId: row.number_id };
  const who = picturesMod ? picturesMod.dmPerson(row.phone, row.provider_chat_id) : null;
  const picKey = who ? who.phone || who.lid : '';
  const aboutKey = dm ? row.phone || lidDigits(row.provider_chat_id) : '';
  const [pics, vip, labels, viewLocale, internal, lidPhone, preview, number, about, selfRole] = await Promise.all([
    picturesMod && picKey ? picturesMod.contactPictures(scope, [picKey]) : null,
    vipMod ? vipMod.isVipPhone(ws, row.phone) : false,
    labelsFor([row.id]),
    unnamedGroup(row) ? (locale ? Promise.resolve(locale) : viewerLocale(ws)) : Promise.resolve(undefined),
    dm ? loadInternalSet(ws) : null,
    // Chat 1:1 guardado por lid: el teléfono para la ficha, si la libreta ya lo conoce (si no, ninguno: nunca el lid).
    lidKey ? contactsMod.phoneForLid(scope, lidDigits(row.provider_chat_id)).catch(() => '') : '',
    (row.last_message_preview ?? '').includes('@')
      ? contactsMod
          .resolveTextMentions('lines', [{ accountId: row.number_id, text: row.last_message_preview ?? '' }], {
            someone: () => contactsMod.someoneWord(ws),
            self: contactsMod.mentionSelf('lines', ws),
          })
          .then((r) => r[0])
          .catch(() => null)
      : null,
    dm ? getNumberRow(ws, row.number_id) : null,
    // La "info" del contacto: la trae el repaso diario a la libreta del número.
    aboutKey ? contactsMod.lookupContacts(scope, [aboutKey]).then((m) => m.get(aboutKey)?.about ?? '', () => '') : '',
    // Grupo: el rol de la línea (solo admins escriben o editan; la pantalla saca el campo o apaga los ajustes).
    row.kind === 'group' ? selfGroupRole(ws, row.id) : null,
  ]);
  const pic = picKey ? pics?.get(picKey) : undefined;
  if (pic) (row as ChatRow & { contact_picture?: string }).contact_picture = pic;
  if (vip) row.vip_hit = 1;
  const dto = toChatDto(row, labels.get(row.id) ?? [], viewLocale);
  if (internal && isInternalHandle(internal, row.phone || row.provider_chat_id)) dto.internal = true;
  if (lidKey && phoneMod) dto.phone = phoneMod.contactPhone({ phone: '', chatId: row.provider_chat_id, lidPhone });
  if (preview != null) dto.lastMessagePreview = preview;
  if (number && blockMod) {
    // "Bloquear a X" en la info del chat: si la línea está conectada y su proveedor bloquea.
    if (blockMod.blockProvider(number)) dto.canBlock = true;
    // Las confirmaciones de lectura de la línea (y, si el dato tiene más de un día, se vuelve a leer después de responder).
    const { readHiddenInWhatsapp, refreshPrivacyIfStale } = await import('./wa-privacy');
    if (readHiddenInWhatsapp(number.read_receipts, false)) dto.readHidden = true;
    if (number.status === 'connected') await refreshPrivacyIfStale('lines', number, () => providerFor(number));
  }
  if (about) dto.about = about;
  if (row.kind === 'group') dto.selfRole = selfRole;
  return dto;
}

export const CHAT_FILTERS = ['all', 'unread', 'unanswered', 'flagged', 'mine', 'unassigned', 'closed'] as const;
export type ChatFilter = (typeof CHAT_FILTERS)[number];

/** Filtro por propiedad propia: `is` (también dentro de multiselección o desplegable dependiente), `set` o `unset`. */
export interface PropertyFilter {
  key: string;
  op: 'is' | 'set' | 'unset';
  value?: string;
}

export interface ChatQuery {
  /** El idioma de la página (cookie NEXT_LOCALE): nombres genéricos de chats sin nombre. Sin él, el de la persona. */
  locale?: string;
  filter?: ChatFilter;
  q?: string;
  labelId?: string;
  teamId?: string;
  /** Cualquiera de estas etiquetas (listas guardadas). */
  labelIds?: string[];
  /** 'me', 'none' o el id de una persona. */
  assignee?: string;
  props?: PropertyFilter[];
  kind?: 'dm' | 'group';
  numberId?: string;
  /** Solo las líneas de este grupo (lib/groups-line-groups.ts). El acceso de quien mira se aplica aparte. */
  lineGroupId?: string;
  /** Carpeta suya o del equipo (incluye sus subcarpetas), o 'none' para los que no están en ninguna (ni suya ni del equipo). */
  folderId?: string;
  /** Líneas de las que esta persona es dueña. */
  ownerId?: string;
  /**
   * Cubrir una línea: los chats de `numberId` que su dueña puso en esa carpeta personal suya. Lo arma solo
   * ownerFolderScope (lib/groups-cover.ts), que antes mira que quien pide vea la línea; nunca sale directo del pedido.
   */
  ownerFolder?: { numberId: string; ownerId: string; folderId: string };
  limit?: number;
  offset?: number;
  /** Quién mira: acceso por etiqueta y teléfonos ocultos (lib/groups-access.ts). */
  viewer?: GroupsViewer;
  /** Solo los archivados (sin esto, la lista los deja afuera salvo al buscar). */
  archived?: boolean;
  /**
   * Solo los chats que quien mira bloqueó (lib/chat-lock.ts). Sin esto, esos chats no salen nunca: ni en la lista,
   * ni al buscar, ni en los filtros. La ruta pide antes que la carpeta esté abierta con el PIN.
   */
  locked?: boolean;
  /**
   * Solo los eliminados con "Eliminar chat" (con historial; los chats nuevos que nacen ocultos y sin mensajes
   * no cuentan): la lista para recuperarlos, dentro de Archivados.
   */
  hidden?: boolean;
  /** Vinculados (o no) a un registro de HubSpot. */
  hubspot?: 'linked' | 'unlinked';
  /**
   * Paginado por cursor (la bandeja): '' pide la primera página y el `next` de
   * una página pide la que sigue. Sin esto, `limit` y `offset` como siempre.
   */
  cursor?: string | null;
  /** false: no cuenta el total (la bandeja no lo usa; contar recorre todos los chats). */
  count?: boolean;
  /** Condiciones sobre propiedades de la empresa de HubSpot vinculada (lib/groups-hubspot-filter.ts). */
  hsProps?: import('./groups-hubspot-shared').HubspotPropFilter[];
  /**
   * Los filtros del panel de la bandeja y de las listas guardadas (lib/groups-filters.ts): varias opciones por
   * campo, sí o no, fechas. Se cruzan con lo demás de esta consulta. Con esto, el estado (abiertos, cerrados) sale de acá.
   */
  filters?: import('./groups-filters').LinesFilters;
  /** Minutos al este de UTC de quien mira: dónde empieza "hoy" en los filtros por fecha. */
  tzOffsetMin?: number;
}

/** Cursor de la bandeja: (orden, id) del último chat de la página. */
export function encodeChatCursor(k: string, id: string): string {
  return Buffer.from(JSON.stringify([k, id]), 'utf8').toString('base64url');
}

export function decodeChatCursor(raw: string | null | undefined): { k: string; id: string } | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as unknown;
    if (Array.isArray(v) && typeof v[0] === 'string' && typeof v[1] === 'string' && v[0].length <= 80 && v[1].length <= 120) return { k: v[0], id: v[1] };
  } catch {
    /* cursor roto: primera página */
  }
  return null;
}

let ftsOk: boolean | null = null;

/** ¿Está el índice de texto completo de los mensajes? (migración 370; sin FTS5 la búsqueda usa LIKE). */
async function hasMessagesFts(): Promise<boolean> {
  if (ftsOk !== null) return ftsOk;
  try {
    await getDb().prepare("SELECT rowid FROM groups_messages_fts WHERE groups_messages_fts MATCH '\"x\"' LIMIT 1").all();
    ftsOk = true;
  } catch {
    ftsOk = false;
  }
  return ftsOk;
}

/** Expresión MATCH: todas las palabras, cada una como prefijo ("fact" encuentra "factura"). '' si no hay palabras. */
export function chatSearchMatch(q: string): string {
  const words = q
    .normalize('NFKC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 8);
  return words.map((w) => `"${w}"*`).join(' ');
}

/** Tope de mensajes que se miran por búsqueda (los más recientes que coinciden). */
const SEARCH_HITS = 400;

/** Un mensaje que coincide con la búsqueda de la bandeja: la lista lo muestra y, al elegirlo, el chat se abre en él. */
export interface ChatMatch {
  id: string;
  /** Fecha del mensaje (ISO). */
  at: string;
  /** Lo mandó la línea. */
  out: boolean;
  /** Es una nota interna del equipo. */
  note: boolean;
  /** Quién lo escribió, en un grupo ('' en un 1:1 y en los propios). */
  sender: string;
  /** El texto alrededor de lo encontrado. */
  text: string;
}

/** Mensajes que se listan por chat en la búsqueda de la bandeja (los más nuevos que coinciden). */
export const SEARCH_HITS_PER_CHAT = 5;

/** Un mensaje que coincide con la búsqueda, como sale de la base. */
interface RawSearchHit {
  id: string;
  body: string;
  at: string;
  direction: string;
  sender: string;
}

/** Lo que encontró la búsqueda en los mensajes: por chat, el texto más nuevo y sus mensajes (del más nuevo al más viejo). */
type MessageSearch = Map<string, { body: string; hits: RawSearchHit[] }>;

/**
 * Chats con algún mensaje que coincide con la búsqueda, con el fragmento más
 * nuevo de cada uno y sus mensajes (hasta SEARCH_HITS_PER_CHAT, la misma
 * consulta de antes con tres columnas más). null: sin índice de texto
 * completo (se busca con LIKE).
 * Siempre dentro del workspace; el acceso por línea y etiqueta lo aplica la
 * lista, que solo usa estos ids para filtrar: un mensaje de un chat que la
 * lista no devuelve no llega a nadie.
 */
async function chatsMatchingMessages(ws: string, q: string): Promise<MessageSearch | null> {
  const match = chatSearchMatch(q);
  if (!match || !(await hasMessagesFts())) return null;
  try {
    const rows = (await getDb()
      .prepare(
        `SELECT m.id, m.chat_id, m.body, m.created_at, m.direction, m.sender_name, m.deleted_at FROM groups_messages_fts f JOIN groups_messages m ON m.rowid = f.rowid
         WHERE groups_messages_fts MATCH ? AND m.user_id = ? ORDER BY f.rowid DESC LIMIT ${SEARCH_HITS}`,
      )
      .all(match, ws)) as Array<{ id: string; chat_id: string; body: string; created_at: string; direction: string; sender_name: string | null; deleted_at: string | null }>;
    return groupSearchHits(rows);
  } catch {
    return null;
  }
}

/** Junta por chat los mensajes encontrados: el texto más nuevo (el fragmento de la fila) y hasta SEARCH_HITS_PER_CHAT mensajes sin borrar. */
export function groupSearchHits(
  rows: ReadonlyArray<{ id: string; chat_id: string; body: string; created_at: string; direction: string; sender_name: string | null; deleted_at: string | null }>,
): MessageSearch {
  const out: MessageSearch = new Map();
  for (const r of [...rows].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))) {
    const entry = out.get(r.chat_id) ?? { body: r.body, hits: [] };
    if (!out.has(r.chat_id)) out.set(r.chat_id, entry);
    if (!r.deleted_at && entry.hits.length < SEARCH_HITS_PER_CHAT) entry.hits.push({ id: r.id, body: r.body, at: r.created_at, direction: r.direction, sender: r.sender_name ?? '' });
  }
  return out;
}

/** El chat tiene un vínculo con HubSpot y el workspace sigue conectado (alias c de groups_chats). */
const HUBSPOT_LINKED_SQL = `EXISTS (SELECT 1 FROM groups_hubspot_links zhl JOIN groups_hubspot zh ON zh.user_id = zhl.user_id AND zh.token != '' WHERE zhl.chat_id = c.id)`;

function likeArg(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export async function listChats(ws: string, me: string, query: ChatQuery = {}): Promise<{ rows: ChatDto[]; total: number; next?: string | null; pinned?: number }> {
  const where: string[] = ['c.user_id = ?', query.hidden ? HIDDEN_WITH_HISTORY_SQL : 'c.hidden_at IS NULL'];
  const args: Array<string | number> = [ws];
  const filter = query.filter ?? 'all';
  // Como WhatsApp: los archivados van aparte, pero la búsqueda los encuentra. Los eliminados, solo en su lista.
  if (query.hidden || query.locked) {
    /* eliminados o bloqueados: abiertos o cerrados, archivados o no */
  } else if (query.archived) where.push('c.archived_at IS NOT NULL');
  else if (!(query.q ?? '').trim()) where.push('c.archived_at IS NULL');
  // Los chats bloqueados de quien mira van solo en su carpeta (como "Chats bloqueados" de WhatsApp).
  {
    const { lockedSql } = await import('./chat-lock');
    const lk = lockedSql('lines', me, 'c', Boolean(query.locked));
    where.push(lk.sql);
    args.push(...lk.args);
  }
  if (query.filters) {
    // Estado, tipo, líneas, asignación, etiquetas, sí o no, fechas y propiedades. El acceso de quien mira va aparte, más abajo.
    const { linesFiltersSql } = await import('./groups-filters');
    // Filtro "interno": los teléfonos internos del workspace (lib/internal-contacts.ts), solo si se pidió.
    const internalPhones = query.filters.internal ? internalPhonesJson(await loadInternalSet(ws)) : undefined;
    const fx = linesFiltersSql(filter === 'closed' ? { ...query.filters, status: ['closed'] } : query.filters, { me, tzOffsetMin: query.tzOffsetMin, internalPhones });
    where.push(...fx.where);
    args.push(...fx.args);
  } else if (filter === 'closed') where.push("c.status = 'closed'");
  else if (!query.hidden) where.push("c.status = 'open'");
  if (filter === 'unread') where.push('c.unread_count > 0');
  if (filter === 'unanswered') where.push('c.awaiting_since IS NOT NULL');
  if (filter === 'flagged') where.push('c.flagged_at IS NOT NULL');
  if (filter === 'mine') {
    where.push('c.assigned_to = ?');
    args.push(me);
  }
  if (filter === 'unassigned') where.push('c.assigned_to IS NULL');
  if (query.kind) {
    where.push('c.kind = ?');
    args.push(query.kind);
  }
  if (query.numberId) {
    where.push('c.number_id = ?');
    args.push(query.numberId);
  }
  if (query.lineGroupId) {
    where.push('c.number_id IN (SELECT zlg.id FROM groups_numbers zlg WHERE zlg.user_id = c.user_id AND zlg.line_group_id = ?)');
    args.push(query.lineGroupId);
  }
  if (query.ownerId) {
    where.push('c.number_id IN (SELECT zo.id FROM groups_numbers zo WHERE zo.user_id = c.user_id AND zo.owner_id = ?)');
    args.push(query.ownerId === 'me' ? me : query.ownerId);
  }
  // Carpetas: las de quien pide (`me`) y lo que esa persona puso en ellas, o las del equipo (lo mismo para todos).
  // Una carpeta de otra persona es como una que no existe: no trae nada. El acceso por línea se aplica igual: una
  // carpeta del equipo nunca trae chats de una línea que la persona no ve.
  if (query.folderId === 'none') {
    where.push('NOT EXISTS (SELECT 1 FROM groups_chat_folders zcf WHERE zcf.chat_id = c.id AND zcf.person_id = ?)');
    where.push('NOT EXISTS (SELECT 1 FROM groups_chat_team_folders ztf WHERE ztf.chat_id = c.id)');
    args.push(me);
  } else if (query.folderId) {
    const { resolveFolderScope } = await import('./groups-lines');
    const scope = await resolveFolderScope(ws, me, query.folderId);
    if (!scope) where.push('0 = 1');
    else if (scope.kind === 'team') {
      where.push(`c.id IN (SELECT ztf.chat_id FROM groups_chat_team_folders ztf WHERE ztf.user_id = ? AND ztf.folder_id IN (${scope.ids.map(() => '?').join(',')}))`);
      args.push(ws, ...scope.ids);
    } else {
      where.push(`c.id IN (SELECT zcf.chat_id FROM groups_chat_folders zcf WHERE zcf.user_id = ? AND zcf.person_id = ? AND zcf.folder_id IN (${scope.ids.map(() => '?').join(',')}))`);
      args.push(ws, me, ...scope.ids);
    }
  }
  if (query.ownerFolder) {
    // Solo los de esa línea: una carpeta de la dueña con chats de otras líneas no los trae.
    where.push('c.number_id = ?', 'c.id IN (SELECT zof.chat_id FROM groups_chat_folders zof WHERE zof.user_id = ? AND zof.person_id = ? AND zof.folder_id = ?)');
    args.push(query.ownerFolder.numberId, ws, query.ownerFolder.ownerId, query.ownerFolder.folderId);
  }
  if (query.teamId) {
    where.push('c.assigned_team_id = ?');
    args.push(query.teamId);
  }
  if (query.labelId) {
    where.push('EXISTS (SELECT 1 FROM groups_chat_labels cl WHERE cl.chat_id = c.id AND cl.label_id = ?)');
    args.push(query.labelId);
  }
  const anyLabels = (query.labelIds ?? []).filter(Boolean).slice(0, 20);
  if (anyLabels.length) {
    where.push(`EXISTS (SELECT 1 FROM groups_chat_labels cl WHERE cl.chat_id = c.id AND cl.label_id IN (${anyLabels.map(() => '?').join(',')}))`);
    args.push(...anyLabels);
  }
  if (query.hubspot === 'linked') where.push(HUBSPOT_LINKED_SQL);
  else if (query.hubspot === 'unlinked') where.push(`NOT ${HUBSPOT_LINKED_SQL}`);
  if (query.hsProps?.length) {
    const { hubspotFilterSql } = await import('./groups-hubspot-filter');
    const hs = await hubspotFilterSql(ws, query.hsProps);
    if (hs) {
      where.push(hs.sql);
      args.push(...hs.args);
    }
  }
  if (query.assignee === 'none') where.push('c.assigned_to IS NULL');
  else if (query.assignee) {
    where.push('c.assigned_to = ?');
    args.push(query.assignee === 'me' ? me : query.assignee);
  }
  for (const pf of (query.props ?? []).slice(0, 10)) {
    if (!/^[a-z0-9_]{1,40}$/.test(pf.key)) continue;
    const path = `$."${pf.key}"`;
    if (pf.op === 'set') {
      where.push('json_extract(c.properties, ?) IS NOT NULL');
      args.push(path);
    } else if (pf.op === 'unset') {
      where.push('json_extract(c.properties, ?) IS NULL');
      args.push(path);
    } else if (pf.value !== undefined && pf.value !== '') {
      // json_each sobre un valor suelto devuelve ese valor: sirve para texto, número, multiselección y dependiente.
      where.push('EXISTS (SELECT 1 FROM json_each(c.properties, ?) je WHERE CAST(je.value AS TEXT) = ?)');
      args.push(path, String(pf.value).slice(0, 200));
    }
  }
  const access = chatAccessSql(query.viewer);
  if (access) {
    where.push(access.sql);
    args.push(...access.args);
  }
  const q = (query.q ?? '').trim().slice(0, 200);
  let matchSelect = 'NULL AS match';
  const matchArgs: string[] = [];
  // Fragmento del mensaje que coincide, por chat (cuando la búsqueda usa el índice de texto completo).
  let snippets: MessageSearch | null = null;
  // Con búsqueda, como en WhatsApp: primero los chats que coinciden por nombre o teléfono, después los que coinciden
  // por mensajes; los fijados no van adelante.
  let rank: SearchRank | null = null;
  if (q) {
    const like = likeArg(q);
    rank = chatNameRank('c.name', 'c.phone', q);
    const byName = chatNameHit('c.name', 'c.phone', q);
    snippets = await chatsMatchingMessages(ws, q);
    if (snippets) {
      const ids = [...snippets.keys()];
      where.push(`(${byName.sql}${ids.length ? ` OR c.id IN (${ids.map(() => '?').join(',')})` : ''})`);
      args.push(...byName.args, ...ids);
    } else {
      where.push(
        `(${byName.sql} OR EXISTS (SELECT 1 FROM groups_messages m WHERE m.chat_id = c.id AND m.body LIKE ? ESCAPE '\\'))`,
      );
      args.push(...byName.args, like);
      matchSelect = `(SELECT body FROM groups_messages m WHERE m.chat_id = c.id AND m.body LIKE ? ESCAPE '\\' ORDER BY m.created_at DESC LIMIT 1) AS match`;
      matchArgs.push(like);
    }
  }
  const keyset = query.cursor !== undefined && query.cursor !== null;
  // Por cursor, la bandeja refresca de una vez todo lo que ya cargó (hasta 1000).
  const limit = Math.min(Math.max(1, query.limit ?? 50), keyset ? 1000 : 500);
  const offset = Math.max(0, query.offset ?? 0);
  const whereSql = where.join(' AND ');
  const db = getDb();
  const total = query.count === false ? { c: 0 } : ((await db.prepare(`SELECT COUNT(*) AS c FROM groups_chats c WHERE ${whereSql}`).get(...args)) as { c: number });
  const select = `SELECT c.*, ${matchSelect}, (c.kind = 'dm' AND c.phone <> '' AND EXISTS (SELECT 1 FROM groups_vips v WHERE v.user_id = c.user_id AND v.phone = c.phone)) AS vip_hit,
         CASE WHEN c.kind = 'dm' AND c.phone <> '' THEN
             (SELECT w.picture FROM wa_contacts w WHERE w.app = 'lines' AND w.account_id = c.number_id AND w.phone = c.phone AND w.picture <> '' LIMIT 1)
           WHEN c.kind = 'dm' AND c.provider_chat_id LIKE '%@lid' THEN
             (SELECT w.picture FROM wa_contacts w WHERE w.app = 'lines' AND w.account_id = c.number_id AND w.lid = substr(c.provider_chat_id, 1, instr(c.provider_chat_id, '@') - 1) AND w.picture <> '' LIMIT 1)
           END AS contact_picture,
         (SELECT m.direction || '|' || m.status || '|' || COALESCE(json_extract(CASE WHEN json_valid(m.meta) THEN m.meta END, '$.media.duration'), '') || '|' || CASE WHEN m.deleted_at IS NOT NULL THEN 'deleted' WHEN json_extract(CASE WHEN json_valid(m.meta) THEN m.meta END, '$.waEvent.name') IS NOT NULL THEN 'event' WHEN COALESCE(m.poll, '') != '' THEN 'poll' WHEN json_extract(CASE WHEN json_valid(m.meta) THEN m.meta END, '$.location') IS NOT NULL THEN 'location' WHEN json_array_length(CASE WHEN json_valid(m.meta) THEN m.meta END, '$.contacts') > 0 THEN 'contact' WHEN json_extract(CASE WHEN json_valid(m.meta) THEN m.meta END, '$.media.round') = 1 AND json_extract(CASE WHEN json_valid(m.meta) THEN m.meta END, '$.media.viewOnce') IS NULL THEN 'videoNote' ELSE COALESCE(json_extract(CASE WHEN json_valid(m.meta) THEN m.meta END, '$.media.kind'), '') END || '|' || CASE WHEN m.sender_name != '' THEN m.sender_name WHEN m.sender_phone != '' THEN '+' || m.sender_phone ELSE '' END FROM groups_messages m WHERE m.chat_id = c.id AND m.direction IN ('in', 'out')
           ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS last_info,
         (SELECT zhl.name FROM groups_hubspot_links zhl JOIN groups_hubspot zh ON zh.user_id = zhl.user_id AND zh.token != ''
           WHERE zhl.chat_id = c.id AND zhl.object_type IN ('company', 'deal') ORDER BY zhl.object_type LIMIT 1) AS hubspot_name`;
  type ListRow = ChatRow & { match: string | null; last_info: string | null; hubspot_name: string | null; sort_key?: string | null };
  let rows: ListRow[];
  let next: string | null = null;
  let pinnedCount = 0;
  if (keyset) {
    // Por cursor: los fijados entran todos en la primera página; el resto va por (orden, id) y cada página lee solo
    // sus filas (idx_groups_chats_list). Una carpeta es un conjunto chico: `+` hace que se filtre por carpeta y se ordene eso.
    // Buscando, la clave es rango + actividad (el cursor sirve igual). Lleva parámetros: se calcula una vez en el
    // SELECT y el filtro y el orden usan su alias.
    const key = rank ? `(${rank.sql} || ${linesSortKey('c')})` : linesSortKey('c');
    const keyRef = rank ? 'sort_key' : key;
    const keyArgs = rank?.args ?? [];
    const cursor = decodeChatCursor(query.cursor);
    const smallSet = Boolean((query.folderId && query.folderId !== 'none') || query.ownerFolder);
    // Los fijados y la página van juntos (no dependen uno del otro): una ida y vuelta menos por cada lista.
    const pinnedRead = cursor || rank
      ? Promise.resolve([] as ListRow[])
      : (db
          // Los fijados son pocos: se leen por su índice (sin él, el motor recorre la bandeja entera buscándolos).
          .prepare(
            `${select}, ${key} AS sort_key FROM groups_chats c INDEXED BY idx_groups_chats_pinned WHERE ${whereSql} AND c.pinned_at IS NOT NULL ORDER BY c.pinned_at DESC, ${key} DESC, c.id DESC LIMIT 100`,
          )
          .all(...matchArgs, ...args) as Promise<ListRow[]>);
    const rest = rank ? [whereSql] : [whereSql, 'c.pinned_at IS NULL'];
    const restArgs: Array<string | number> = [...args];
    if (cursor) {
      // El primer término deja que el índice arranque en la clave del cursor.
      rest.push(`${keyRef} <= ?`, `(${keyRef} < ? OR c.id < ?)`);
      restArgs.push(cursor.k, cursor.k, cursor.id);
    }
    const [pinned, page] = await Promise.all([
      pinnedRead,
      db
        .prepare(`${select}, ${key} AS sort_key FROM groups_chats c WHERE ${rest.join(' AND ')} ORDER BY ${smallSet ? '+' : ''}${keyRef} DESC, c.id DESC LIMIT ?`)
        .all(...matchArgs, ...keyArgs, ...restArgs, limit + 1) as Promise<ListRow[]>,
    ]);
    const more = page.length > limit;
    const shown = more ? page.slice(0, limit) : page;
    const last = shown[shown.length - 1];
    if (more && last && last.sort_key != null) next = encodeChatCursor(String(last.sort_key), last.id);
    rows = [...pinned, ...shown];
    pinnedCount = pinned.length;
  } else {
    rows = (await db
      .prepare(
        `${select}
       FROM groups_chats c WHERE ${whereSql}
       ORDER BY ${rank ? `${rank.sql} DESC` : '(c.pinned_at IS NULL), c.pinned_at DESC'}, COALESCE(c.last_message_at, c.created_at) DESC, c.id LIMIT ? OFFSET ?`,
      )
      .all(...matchArgs, ...args, ...(rank?.args ?? []), limit, offset)) as ListRow[];
  }
  // El mismo chat en varias líneas: una sola fila (la primera en este orden entre las que cumplen los filtros), con
  // los no leídos de todas. La que encabeza puede estar en una página anterior: entonces esta no se repite.
  const merge = !query.numberId && !query.hidden;
  const sameChat = merge ? await siblingsByKey(ws, query.viewer, rows, rank) : new Map<string, SiblingRow[]>();
  if (sameChat.size) {
    const multi = [...sameChat.values()].filter((list) => list.length > 1);
    const ids = multi.flat().map((s) => s.id);
    const matching = new Set(
      ids.length
        ? ((await db.prepare(`SELECT c.id FROM groups_chats c WHERE ${whereSql} AND c.id IN (${ids.map(() => '?').join(',')})`).all(...args, ...ids)) as Array<{ id: string }>).map(
            (r) => r.id,
          )
        : [],
    );
    type Sib = (typeof multi)[number][number];
    // Mismo orden que la lista: fijados primero (el más reciente), después por actividad y por id.
    const before = (a: Sib, b: Sib) => {
      if (rank) {
        // Buscando: por rango de la coincidencia y después por actividad, sin fijados.
        if ((a.rank ?? '') !== (b.rank ?? '')) return (a.rank ?? '') > (b.rank ?? '');
      } else {
        if (Boolean(a.pinned_at) !== Boolean(b.pinned_at)) return Boolean(a.pinned_at);
        if (a.pinned_at && b.pinned_at && a.pinned_at !== b.pinned_at) return a.pinned_at > b.pinned_at;
      }
      if (a.sort_key !== b.sort_key) return (a.sort_key ?? '') > (b.sort_key ?? '');
      return keyset ? a.id > b.id : a.id < b.id;
    };
    const leads = new Map<string, string>();
    for (const list of multi) {
      const lead = firstBy(
        list.filter((s) => matching.has(s.id)),
        before,
      );
      if (lead) leads.set(lead.key, lead.id);
    }
    rows = collapseSameChats(
      rows.map((r) => ({ ...r, key: chatKey(r) })),
      leads,
    );
    if (keyset) pinnedCount = rank ? 0 : rows.filter((r) => r.pinned_at).length;
  }
  // Lo que acompaña a cada fila sale de lecturas que no dependen entre sí: van todas juntas (en Turso cada una es
  // una ida y vuelta; en serie sumaban ocho por página de la lista).
  const ids = rows.map((r) => r.id);
  const [{ receiptsOffIds }, { mentionSelf, resolveTextMentions, someoneWord }, { chatFoldersFor, teamFoldersFor }, { unreadMentionChats }] = await Promise.all([
    import('./wa-privacy'),
    import('./wa-contacts'),
    import('./groups-lines'),
    import('./wa-unread-mentions'),
  ]);
  const texts = rows.flatMap((r) => [r.last_message_preview ?? '', r.match ?? snippets?.get(r.id)?.body ?? '']);
  // Cada mensaje encontrado de los chats de la página (solo esos: el resto no pasó los filtros de acceso de la lista).
  const hitRows = rows.flatMap((r) => (snippets?.get(r.id)?.hits ?? []).map((h) => ({ chat: r, hit: h })));
  const hitTexts = hitRows.map(({ chat, hit }) => ({ accountId: hit.body.includes('@') ? chat.number_id : '', text: hit.body }));
  const [labels, presences, receiptsOff, named, myFolders, teamFolders, locale, internal, mentioned] = await Promise.all([
    labelsFor(ids),
    presenceNames(rows),
    // Líneas con las confirmaciones de lectura apagadas: solo si hay algún 1:1 cuyo último mensaje salió leído.
    receiptsOffIds(
      'lines',
      rows.filter((r) => r.kind === 'dm' && (r.last_info ?? '').startsWith('out|read|')).map((r) => r.number_id),
    ),
    // "@<dígitos>" (teléfono o lid) → "@Nombre" en la vista previa y en el fragmento de la búsqueda, con la libreta de cada número.
    resolveTextMentions(
      'lines',
      [...texts.map((text, i) => ({ accountId: text.includes('@') ? rows[Math.floor(i / 2)].number_id : '', text })), ...hitTexts],
      { someone: () => someoneWord(ws), self: mentionSelf('lines', ws) },
    ).catch(() => [...texts, ...hitTexts.map((h) => h.text)]),
    // En qué carpeta tiene cada chat quien pide (nunca la de otra persona) y en cuál del equipo está.
    rows.length ? chatFoldersFor(ws, me, ids) : Promise.resolve(new Map<string, string>()),
    rows.length ? teamFoldersFor(ws, ids) : Promise.resolve(new Map<string, string>()),
    rows.some(unnamedGroup) ? (query.locale ? Promise.resolve(query.locale) : viewerLocale(me)) : Promise.resolve(undefined),
    // Chats 1:1 con alguien interno (lib/internal-contacts.ts): una lectura para la página.
    rows.some((r) => r.kind === 'dm') ? loadInternalSet(ws) : Promise.resolve(EMPTY_INTERNAL_SET),
    // El "@" de WhatsApp: grupos con un no leído que menciona a la línea o responde a uno de sus mensajes.
    unreadMentionChats(
      'lines',
      rows.filter((r) => r.kind === 'group' && r.unread_count > 0).map((r) => ({ id: r.id, accountId: r.number_id, unread: r.unread_count })),
    ).catch(() => new Set<string>()),
  ]);
  // Los vínculos al CRM, solo los que quien mira ve en el CRM (lib/groups-access.ts scopeChatCrmRefs).
  return {
    rows: await scopeChatCrmRefs(query.viewer, rows.map((r, i) => {
      r.last_message_preview = named[i * 2];
      const [dir, st, dur, lastKind, ...rest] = (r.last_info ?? '').split('|');
      const sender = rest.join('|');
      const match = (r.match ?? snippets?.get(r.id)?.body) ? named[i * 2 + 1] : null;
      const matches = hitRows.flatMap(({ chat, hit }, k): ChatMatch[] =>
        chat.id === r.id ? [{ id: hit.id, at: hit.at, out: hit.direction === 'out', note: hit.direction === 'note', sender: hit.direction === 'in' && r.kind === 'group' ? hit.sender : '', text: excerptAround(named[texts.length + k], q) }] : [],
      );
      return maskChat(query.viewer, {
        ...toChatDto(r, labels.get(r.id) ?? [], locale),
        folderId: myFolders.get(r.id) ?? null,
        teamFolderId: teamFolders.get(r.id) ?? null,
        lastDirection: dir || null,
        lastStatus: st || null,
        ...(r.kind === 'dm' && receiptsOff.has(r.number_id) ? { readHidden: true } : {}),
        lastSender: sender || null,
        lastDuration: Number(dur) || null,
        lastKind: lastKind || null,
        ...lastReactionField(r.last_reaction, r.last_message_at, r.kind === 'group'),
        ...(presences.has(r.id) ? { presence: presences.get(r.id) } : {}),
        ...(match ? { match: excerptAround(match, q) } : {}),
        ...(matches.length ? { matches } : {}),
        ...(r.hubspot_name ? { hubspotName: r.hubspot_name } : {}),
        ...(r.kind === 'dm' && isInternalHandle(internal, r.phone || r.provider_chat_id) ? { internal: true } : {}),
        ...sameChatFields(r.kind, sameChat.get(chatKey(r)), query.viewer),
        ...(mentioned.has(r.id) ? { mentioned: true } : {}),
      });
    })),
    total: Number(total.c),
    ...(keyset ? { next, pinned: pinnedCount } : {}),
  };
}

/** Lo que suma una fila de la bandeja que junta el mismo chat en varias líneas: sus líneas y los no leídos de todas. */
function sameChatFields(kind: string, siblings: SiblingRow[] | undefined, viewer?: GroupsViewer | null): Partial<Pick<ChatDto, 'lines' | 'unread' | 'markedUnread'>> {
  const lines = lineRefs(siblings, viewer);
  if (!lines.length) return {};
  return { lines, unread: mergedUnread(kind, lines), markedUnread: (siblings ?? []).some((s) => Boolean(s.marked_unread)) };
}

/** Quién escribe en los grupos de la página con presencia vigente: una consulta para todos (antes, una por grupo). */
async function presenceNames(rows: ChatRow[]): Promise<Map<string, ChatPresence | null>> {
  const out = new Map<string, ChatPresence | null>();
  for (const r of rows) if (r.kind === 'group' && chatPresence(r)) out.set(r.id, chatPresence(r));
  const live = rows.filter((r) => out.has(r.id) && r.presence_who);
  if (live.length === 0) return out;
  const marks = live.map(() => '?').join(',');
  const names = (await getDb()
    .prepare(`SELECT chat_id, phone, name FROM groups_members WHERE chat_id IN (${marks}) AND phone IN (${marks})`)
    .all(...live.map((r) => r.id), ...live.map((r) => r.presence_who as string))) as Array<{ chat_id: string; phone: string; name: string }>;
  const byKey = new Map(names.map((n) => [`${n.chat_id}|${n.phone}`, n.name]));
  for (const r of live) {
    const p = out.get(r.id);
    if (p) out.set(r.id, { ...p, name: byKey.get(`${r.id}|${r.presence_who}`) ?? '' });
  }
  // Sin nombre entre los miembros (casi siempre: en los grupos escriben por lid, "<dígitos>@lid"): la libreta de la
  // línea por teléfono o lid; si tampoco, el teléfono. Un lid desconocido queda sin nombre ("escribiendo…").
  const missing = live.filter((r) => !out.get(r.id)?.name);
  if (missing.length) {
    const { displayName, lookupContacts } = await import('./wa-contacts');
    const key = (who: string) => who.replace(/@lid$/, '');
    const byNumber = new Map<string, ChatRow[]>();
    for (const r of missing) byNumber.set(r.number_id, [...(byNumber.get(r.number_id) ?? []), r]);
    for (const [numberId, list] of byNumber) {
      const known = await lookupContacts({ app: 'lines', accountId: numberId }, list.map((r) => key(r.presence_who as string))).catch(() => new Map());
      for (const r of list) {
        const who = r.presence_who as string;
        const c = known.get(key(who));
        const phone = c?.phone || (who.endsWith('@lid') ? '' : who);
        const name = displayName(c) || (phone ? `+${phone}` : '');
        const p = out.get(r.id);
        if (p && name) out.set(r.id, { ...p, name });
      }
    }
  }
  return out;
}

/** Chats abiertos con algo sin leer (sin los silenciados), con el mismo acceso que la bandeja. */
export async function countUnreadChats(ws: string, viewer?: GroupsViewer): Promise<number> {
  const where = ["c.user_id = ?", "c.status = 'open'", 'c.unread_count > 0', '(c.muted_until IS NULL OR c.muted_until < ?)', 'c.hidden_at IS NULL', 'c.archived_at IS NULL'];
  const args: Array<string | number> = [ws, nowIso()];
  if (viewer?.me) {
    const { lockedSql } = await import('./chat-lock');
    const lk = lockedSql('lines', viewer.me, 'c', false);
    where.push(lk.sql);
    args.push(...lk.args);
  }
  const access = chatAccessSql(viewer);
  if (access) {
    where.push(access.sql);
    args.push(...access.args);
  }
  const r = (await getDb().prepare(`SELECT COUNT(*) AS n FROM groups_chats c WHERE ${where.join(' AND ')}`).get(...args)) as { n: number };
  return Number(r.n);
}

/** Eliminados con "Eliminar chat" que todavía tienen historial (alias c de groups_chats). */
const HIDDEN_WITH_HISTORY_SQL = 'c.hidden_at IS NOT NULL AND c.last_message_at IS NOT NULL';

/** Eliminados que ve quien mira (la fila "Eliminados" dentro de Archivados). */
export async function countHiddenChats(ws: string, viewer?: GroupsViewer): Promise<number> {
  const where = ['c.user_id = ?', HIDDEN_WITH_HISTORY_SQL];
  const args: Array<string | number> = [ws];
  const access = chatAccessSql(viewer);
  if (access) {
    where.push(access.sql);
    args.push(...access.args);
  }
  const r = (await getDb().prepare(`SELECT COUNT(*) AS n FROM groups_chats c WHERE ${where.join(' AND ')}`).get(...args)) as { n: number };
  return Number(r.n);
}

/** Archivados que ve quien mira: cuántos hay y cuántos tienen algo sin leer (la fila "Archivados"). */
export async function countArchivedChats(ws: string, viewer?: GroupsViewer): Promise<{ total: number; unread: number }> {
  const where = ['c.user_id = ?', 'c.archived_at IS NOT NULL', 'c.hidden_at IS NULL'];
  const args: Array<string | number> = [ws];
  if (viewer?.me) {
    const { lockedSql } = await import('./chat-lock');
    const lk = lockedSql('lines', viewer.me, 'c', false);
    where.push(lk.sql);
    args.push(...lk.args);
  }
  const access = chatAccessSql(viewer);
  if (access) {
    where.push(access.sql);
    args.push(...access.args);
  }
  const r = (await getDb()
    .prepare(`SELECT COUNT(*) AS n, SUM(CASE WHEN c.unread_count > 0 THEN 1 ELSE 0 END) AS u FROM groups_chats c WHERE ${where.join(' AND ')}`)
    .get(...args)) as { n: number; u: number | null };
  return { total: Number(r.n), unread: Number(r.u ?? 0) };
}

/** Busca o crea el chat de un número (por id del proveedor). */
export async function upsertChat(
  number: Pick<NumberRow, 'id' | 'user_id'>,
  input: { providerChatId: string; kind: 'dm' | 'group'; name?: string; phone?: string },
  /**
   * `silent`: sin evento de "chat nuevo". `hiddenAt` y `assignedTo` valen solo
   * si el chat se crea acá (uno que ya existía no se toca): un chat que abre
   * una persona nace fuera de la lista hasta su primer mensaje (lib/groups-new-chat.ts).
   */
  opts: { silent?: boolean; hiddenAt?: string; assignedTo?: string } = {},
): Promise<ChatRow> {
  const db = getDb();
  const insert = chatInsert(number, input, opts);
  const inserted = await db.prepare(insert.sql).run(...insert.args);
  const row = (await db
    .prepare('SELECT * FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?')
    .get(number.id, input.providerChatId)) as ChatRow;
  return finishChat(number, row, input, inserted.changes > 0, opts);
}

type ChatInput = { providerChatId: string; kind: 'dm' | 'group'; name?: string; phone?: string };

/** El INSERT de un chat que puede existir (no pisa nada si ya está). */
function chatInsert(number: Pick<NumberRow, 'id' | 'user_id'>, input: ChatInput, opts: { hiddenAt?: string; assignedTo?: string } = {}): BatchStatement {
  const now = nowIso();
  return {
    sql: `INSERT OR IGNORE INTO groups_chats (id, user_id, number_id, provider_chat_id, kind, name, phone, hidden_at, assigned_to, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [newId(), number.user_id, number.id, input.providerChatId, input.kind, (input.name ?? '').slice(0, 200), input.phone ?? '', opts.hiddenAt ?? null, opts.assignedTo ?? null, now, now],
  };
}

/** Lo que sigue a tener la fila del chat: completar el nombre y avisar si es nuevo. */
async function finishChat(number: Pick<NumberRow, 'id' | 'user_id'>, row: ChatRow, input: ChatInput, created: boolean, opts: { silent?: boolean } = {}): Promise<ChatRow> {
  const db = getDb();
  // El nombre de un 1:1 viene del perfil del contacto: se completa si faltaba.
  if (input.name && !row.name) {
    await db.prepare('UPDATE groups_chats SET name = ? WHERE id = ?').run(input.name.slice(0, 200), row.id);
    row.name = input.name.slice(0, 200);
  }
  // Un 1:1 sin nombre (lo abrió el número, o llegó sin perfil) o con el genérico del lid: el de la libreta, si lo tiene.
  if (input.kind === 'dm' && (!row.name || Object.values(LID_CHAT_NAME).includes(row.name))) {
    const key = row.phone || lidDigits(row.provider_chat_id);
    if (key) {
      const { displayName, lookupContacts } = await import('./wa-contacts');
      const known = displayName((await lookupContacts({ app: 'lines', accountId: number.id }, [key]).catch(() => new Map())).get(key));
      if (known && known !== row.name) {
        await db.prepare('UPDATE groups_chats SET name = ? WHERE id = ?').run(known.slice(0, 200), row.id);
        row.name = known.slice(0, 200);
      }
    }
  }
  // Una línea que entra a un grupo: el grupo es uno solo y, si ya tiene empresa de HubSpot, la hereda (lib/groups-identity.ts).
  if (created && input.kind === 'group') {
    const { attachGroupIdentity } = await import('./groups-identity');
    // Que falle la copia de la empresa no frena la llegada del mensaje.
    await attachGroupIdentity(number.user_id, row.id).catch((err: unknown) => console.error('[groups] identidad del grupo', err instanceof Error ? err.message : 'error'));
  }
  // Importados del historial: no disparan flujos ni webhooks de "chat nuevo".
  if (created && !opts.silent) await emitEventSoon(number.user_id, 'groups.chat.created', { chat: chatEventInfo(row) });
  return row;
}

/** Datos del chat en los eventos (webhooks, Flow, integraciones). */
export function chatEventInfo(chat: Pick<ChatRow, 'id' | 'kind' | 'name' | 'phone' | 'provider_chat_id' | 'crm_company_id' | 'crm_contact_id'>) {
  return { id: chat.id, kind: chat.kind, name: chatDisplayName(chat), crmCompanyId: chat.crm_company_id ?? null, crmContactId: chat.crm_contact_id ?? null };
}

export interface ChatPatch {
  name?: string;
  description?: string;
  assignedTo?: string | null;
  assignedTeamId?: string | null;
  pinned?: boolean;
  /** Sumar a Favoritos o sacar (la lista de WhatsApp). */
  favorite?: boolean;
  /** false: marcar como no leído (queda con 1 sin leer si no tenía). */
  read?: boolean;
  status?: 'open' | 'closed';
  crmContactId?: string | null;
  crmCompanyId?: string | null;
  agentId?: string | null;
  properties?: Record<string, unknown>;
  labelIds?: string[];
  flagged?: boolean;
  /** Silenciar para siempre (sin push) o volver a avisar. */
  muted?: boolean;
  /** Silenciar hasta esa fecha (8 horas, 1 semana, o MUTE_ALWAYS); null vuelve a avisar. Gana sobre `muted`. */
  mutedUntil?: string | null;
  /** Archivar o desarchivar (como WhatsApp). Desarchivar cancela el pospuesto. */
  archived?: boolean;
  /** "Mantener archivado": prenderlo archiva el chat; desarchivar lo apaga. */
  keepArchived?: boolean;
  /**
   * Posponer hasta esa fecha (ISO, en el futuro): el chat queda archivado, acá y en WhatsApp, hasta que vuelve.
   * null cancela el pospuesto y deja el chat como estaba antes de posponerlo.
   */
  snoozedUntil?: string | null;
  /** "Eliminar chat": sale de la lista hasta que llegue o salga un mensaje nuevo. */
  hidden?: boolean;
}

async function assertWorkspacePerson(ws: string, personId: string): Promise<void> {
  const { isWorkspacePerson } = await import('./crm-refs');
  if (!(await isWorkspacePerson(ws, personId))) throw new GroupsError('invalid_assignee');
}

/**
 * Cambia un chat. `actor` (la persona que lo hace, o null si es el sistema)
 * queda en el historial de asignación y cierre, y decide a quién se avisa.
 */
export async function updateChat(ws: string, id: string, patch: ChatPatch, actor: string | null = null): Promise<ChatDto> {
  const row = await getChatRow(ws, id);
  if (!row) throw new GroupsError('not_found', 404);
  const db = getDb();
  const sets: string[] = [];
  const args: Array<string | number | null> = [];
  const set = (col: string, v: string | number | null) => {
    sets.push(`${col} = ?`);
    args.push(v);
  };

  // Nombre y descripción de un grupo se cambian también en WhatsApp.
  if (patch.name !== undefined || patch.description !== undefined) {
    // Como Inbox y WhatsApp: los espacios de más se juntan.
    const name = patch.name !== undefined ? patch.name.replace(/\s+/g, ' ').trim().slice(0, 100) : undefined;
    const description = patch.description !== undefined ? patch.description.trim().slice(0, 2000) : undefined;
    if (name !== undefined && !name) throw new GroupsError('invalid_name');
    const changes = (name !== undefined && name !== row.name) || (description !== undefined && description !== (row.description ?? ''));
    // La línea ya salió del grupo: el nombre y la descripción no se cambian (en WhatsApp ya no puede). Vale para la app,
    // la API y el MCP, que pasan todos por acá. Mandar los mismos de siempre (un cliente que devuelve el chat entero
    // junto con otro cambio) no es un error: no se toca WhatsApp y el resto del pedido sigue.
    if (row.kind === 'group' && row.left_at && changes) throw new GroupsError('group_left', 409);
    if (row.kind === 'group' && !row.left_at) {
      const number = await getNumberRow(ws, row.number_id);
      if (!number) throw new GroupsError('not_found', 404);
      // Ya se sabe que el grupo solo deja editar la info a los admins y la línea es miembro: el motivo claro, sin ir a
      // WhatsApp (los gateways de verdad contestan esto como un 401/403 que no se distingue de una clave mal puesta).
      if (row.locked && (await selfGroupRole(ws, row.id)) === 'member') throw new GroupsError('not_group_admin', 403);
      try {
        await providerFor(number).updateGroup(row.provider_chat_id, { name, description });
      } catch (err) {
        // La línea no es admin de un grupo que solo deja editar a los admins: 403 con el motivo (no un error del proveedor).
        const code = providerErrorCode(err);
        throw new GroupsError(code, code === 'not_group_admin' ? 403 : code === 'not_connected' ? 409 : code === 'unsupported' ? 400 : 502);
      }
      // "Cambiaste el nombre/la descripción del grupo" en el chat (WhatsApp no nos avisa estos cambios).
      const { linesOwnGroupEvent } = await import('./wa-group-system');
      if (name !== undefined && name !== row.name) await linesOwnGroupEvent(row, { t: 'subject', by: { p: 'me' }, subject: name }).catch(() => false);
      if (description !== undefined && description !== row.description) await linesOwnGroupEvent(row, { t: 'description', by: { p: 'me' } }).catch(() => false);
    }
    if (name !== undefined) set('name', name);
    if (description !== undefined) set('description', description);
  }
  if (patch.assignedTo !== undefined) {
    if (patch.assignedTo) await assertWorkspacePerson(ws, patch.assignedTo);
    set('assigned_to', patch.assignedTo || null);
  }
  if (patch.assignedTeamId !== undefined) {
    if (patch.assignedTeamId) {
      const ok = await db.prepare('SELECT 1 AS x FROM groups_teams WHERE id = ? AND user_id = ?').get(patch.assignedTeamId, ws);
      if (!ok) throw new GroupsError('invalid_team');
    }
    set('assigned_team_id', patch.assignedTeamId || null);
  }
  if (patch.pinned !== undefined) set('pinned_at', patch.pinned ? row.pinned_at || nowIso() : null);
  if (patch.favorite !== undefined) set('favorite_at', patch.favorite ? row.favorite_at || nowIso() : null);
  if (patch.status) set('status', patch.status);
  if (patch.mutedUntil !== undefined) {
    const until = patch.mutedUntil === null ? null : parseMuteUntil(patch.mutedUntil);
    if (patch.mutedUntil !== null && !until) throw new GroupsError('invalid_input');
    set('muted_until', until);
  } else if (patch.muted !== undefined) set('muted_until', patch.muted ? MUTE_ALWAYS : null);
  // "Mantener archivado" implica archivado; desarchivar a mano lo apaga (en el mismo UPDATE: el trigger lo deja pasar).
  if (patch.keepArchived === true) patch = { ...patch, archived: patch.archived ?? true };
  if (patch.keepArchived !== undefined && patch.archived !== false) set('keep_archived', patch.keepArchived ? 1 : 0);
  // Cómo queda el archivado (undefined: no cambia). Posponer archiva; cancelar el pospuesto desarchiva solo lo que
  // archivó el pospuesto; desarchivar a mano cancela el pospuesto.
  let archivedNext: boolean | undefined = patch.archived;
  const snoozeArchived = Boolean(row.snoozed_until && row.snooze_archived);
  let snoozeNext: { until: string | null; archived: boolean } | undefined;
  if (patch.archived === false && row.snoozed_until) snoozeNext = { until: null, archived: false };
  if (patch.snoozedUntil !== undefined) {
    if (patch.snoozedUntil) {
      const t = Date.parse(patch.snoozedUntil);
      if (!Number.isFinite(t) || t <= Date.now() + 30_000) throw new GroupsError('date_in_past');
      if (t > Date.now() + 3 * 365 * 86_400_000) throw new GroupsError('invalid_input');
      const wasArchived = archivedNext ?? !!row.archived_at;
      snoozeNext = { until: new Date(t).toISOString(), archived: snoozeArchived || !wasArchived };
      archivedNext = true;
    } else {
      snoozeNext = { until: null, archived: false };
      if (snoozeArchived && archivedNext === undefined) archivedNext = false;
    }
  }
  if (archivedNext !== undefined) set('archived_at', archivedNext ? row.archived_at || nowIso() : null);
  if (archivedNext === false) set('keep_archived', 0);
  if (patch.hidden !== undefined) {
    set('hidden_at', patch.hidden ? nowIso() : null);
    // Oculto no queda fijado, archivado ni pospuesto (como "Eliminar chat" en WhatsApp).
    if (patch.hidden) {
      set('pinned_at', null);
      set('archived_at', null);
      set('keep_archived', 0);
      snoozeNext = { until: null, archived: false };
    }
  }
  if (snoozeNext) {
    set('snoozed_until', snoozeNext.until);
    set('snooze_archived', snoozeNext.archived ? 1 : 0);
  }
  if (patch.crmContactId !== undefined) {
    if (patch.crmContactId) {
      const ok = await db.prepare('SELECT 1 AS x FROM crm_contacts WHERE id = ? AND user_id = ?').get(patch.crmContactId, ws);
      if (!ok) throw new GroupsError('invalid_contact');
    }
    set('crm_contact_id', patch.crmContactId || null);
  }
  if (patch.crmCompanyId !== undefined) {
    if (patch.crmCompanyId) {
      const ok = await db.prepare('SELECT 1 AS x FROM crm_companies WHERE id = ? AND user_id = ?').get(patch.crmCompanyId, ws);
      if (!ok) throw new GroupsError('invalid_company');
    }
    set('crm_company_id', patch.crmCompanyId || null);
  }
  if (patch.agentId !== undefined) {
    if (patch.agentId) {
      const ok = await db.prepare('SELECT 1 AS x FROM agents WHERE id = ? AND user_id = ?').get(patch.agentId, ws);
      if (!ok) throw new GroupsError('invalid_agent');
    }
    set('agent_id', patch.agentId || null);
    if (patch.agentId !== row.agent_id) set('agent_conversation_id', null);
  }
  if (patch.properties !== undefined) set('properties', JSON.stringify(await cleanProperties(ws, patch.properties)));
  if (patch.read === true) {
    set('unread_count', 0);
    set('marked_unread', 0);
    // Tildes azules en WhatsApp (opcional en Ajustes > Tickets y SLA): después de responder.
    if (row.unread_count > 0) await runAfter(() => sendReadReceipts(ws, row));
  }
  if (patch.read === false && row.unread_count === 0) {
    set('unread_count', 1);
    set('marked_unread', 1);
  }
  if (patch.flagged === false) {
    set('flagged_at', null);
    set('awaiting_since', null);
  }
  if (patch.flagged === true) set('flagged_at', nowIso());
  if (sets.length) {
    await db.prepare(`UPDATE groups_chats SET ${sets.join(', ')}, updated_at = ? WHERE id = ? AND user_id = ?`).run(...args, nowIso(), id, ws);
  }
  if (patch.labelIds !== undefined) await setChatLabels(ws, id, patch.labelIds);
  // Archivar o desarchivar también se manda a WhatsApp (después de responder, con reintentos: lib/wa-archive-sync.ts).
  // "Eliminar chat" (hidden) saca el archivado solo acá: en el teléfono el chat queda como estaba.
  if (archivedNext !== undefined && patch.hidden === undefined && archivedNext !== !!row.archived_at) {
    const { requestArchivePush } = await import('./wa-archive-sync');
    await requestArchivePush('lines', ws, [id], archivedNext);
  }
  const { afterChatChange } = await import('./groups-inbox');
  await afterChatChange(ws, actor, row, patch);
  return (await getChat(ws, id)) as ChatDto;
}

/**
 * Marca leídos en WhatsApp los últimos recibidos de un chat (lo que estaba sin
 * leer, hasta 50) si el workspace activó las tildes azules y el proveedor puede.
 */
export async function sendReadReceipts(ws: string, chat: ChatRow): Promise<void> {
  try {
    if (!(await getSettings(ws)).readReceipts) return;
    const number = await getNumberRow(ws, chat.number_id);
    if (!number) return;
    const provider = providerFor(number);
    if (!provider.markRead) return;
    const n = Math.min(50, Math.max(1, chat.unread_count));
    const rows = (await getDb()
      .prepare(
        `SELECT provider_message_id AS pid FROM groups_messages WHERE chat_id = ? AND direction = 'in' AND provider_message_id IS NOT NULL
         ORDER BY created_at DESC LIMIT ?`,
      )
      .all(chat.id, n)) as Array<{ pid: string }>;
    // Solo por markRead (el "marcar leído" del servidor): con las confirmaciones de lectura apagadas en el
    // teléfono, Baileys manda 'read-self' y el otro no ve tildes azules. Nunca un recibo 'read' a mano.
    if (rows.length) await provider.markRead(chat.provider_chat_id, rows.map((r) => r.pid));
  } catch {
    // Best effort: si WhatsApp no lo toma, el chat igual queda leído en Groups.
  }
}

/**
 * Saca el chat de Groups (no borra el grupo en WhatsApp: no se puede). Si
 * llega un mensaje nuevo, vuelve a aparecer.
 */
export async function deleteChat(ws: string, id: string): Promise<boolean> {
  const files = await inboundUploads('m.chat_id = ? AND m.user_id = ?', [id, ws]);
  const r = await getDb().prepare('DELETE FROM groups_chats WHERE id = ? AND user_id = ?').run(id, ws);
  if (r.changes > 0) await deleteStoredFiles(files);
  return r.changes > 0;
}

// ======================================================================
// Mensajes
// ======================================================================

export interface MessageRow {
  id: string;
  user_id: string;
  chat_id: string;
  number_id: string;
  provider_message_id: string | null;
  direction: 'in' | 'out' | 'note' | 'system';
  sender_phone: string;
  sender_name: string;
  author_id: string | null;
  author_kind: string;
  body: string;
  media_url: string;
  media_type: string;
  media_name: string;
  reply_to_id: string | null;
  reactions: string;
  status: string;
  error: string;
  /** Encuesta (JSON PollInput) o ''. */
  poll?: string;
  created_at: string;
  edited_at?: string | null;
  /** Ediciones anteriores (JSON, lib/wa-edit-history.ts). */
  edit_history?: string | null;
  deleted_at?: string | null;
  pinned_at?: string | null;
  pinned_until?: string | null;
  pinned_by?: string | null;
  forwarded?: number;
  translations?: string;
  meta?: string;
  /** Modo "preguntas": 1 pide respuesta, 0 es un comentario, null sin clasificar. */
  needs_reply?: number | null;
}

/** Traducciones cacheadas: idioma → texto ('' = ya estaba en ese idioma). `_lang` = idioma detectado. */
export type MessageTranslations = Record<string, string>;

export interface Reaction {
  emoji: string;
  by: string;
  fromMe: boolean;
  /** Cuándo (si el proveedor lo dijo): una más vieja no pisa una más nueva. */
  at?: string;
}

export interface MessageDto {
  id: string;
  chatId: string;
  direction: MessageRow['direction'];
  senderPhone: string;
  senderName: string;
  /** Quien lo mandó es interno: del equipo o de la empresa (lib/internal-contacts.ts). Solo si lo es. */
  senderInternal?: boolean;
  authorId: string | null;
  authorKind: string;
  body: string;
  media: MessageMediaDto | null;
  /** Ubicación compartida (lat/lng, nombre, dirección). */
  location?: LocationInfo;
  /** Tarjetas de contacto (nombre, teléfonos). */
  contacts?: ContactCard[];
  replyToId: string | null;
  /** Respuesta en privado: el mensaje citado es de otro chat de la línea (el grupo), con lo necesario para mostrarlo. */
  replyQuote?: ReplyQuote | null;
  reactions: Reaction[];
  status: string;
  error: string;
  createdAt: string;
  ticketId?: string | null;
  editedAt: string | null;
  /** Los textos que tuvo antes de cada edición, del más viejo al más nuevo (solo si hay; lib/wa-edit-history.ts). */
  editHistory?: EditVersion[];
  /** Borrado para todos (el texto queda para el equipo). */
  deletedAt: string | null;
  pinnedAt: string | null;
  /** Cuándo vence el pin (null: no vence o no está fijado). */
  pinnedUntil?: string | null;
  forwarded: boolean;
  translations: MessageTranslations;
  /** Llamadas (author_kind 'call'), eventos ('event') y menciones de notas. */
  meta: Record<string, unknown>;
  needsReply?: boolean | null;
  /** Encuesta con sus resultados (votos por webhook). */
  poll?: PollDto | null;
  /** Quién va a un evento de WhatsApp (meta.waEvent), si alguien respondió (lib/wa-event-rsvps.ts). */
  eventRsvps?: WaEventRsvps;
  /** Orden de llegada (solo al listar): con createdAt arma el cursor para pedir los anteriores ("<createdAt>~<seq>"). */
  seq?: number;
  /** A quién son las menciones del texto ("@<dígitos>" → nombre y teléfono, de la libreta del número). */
  mentionNames?: MentionMap;
}

/** Un mensaje citado de otro chat (respuesta en privado a un mensaje de un grupo). */
export interface ReplyQuote {
  id: string;
  chatId: string;
  chatName: string;
  direction: MessageRow['direction'];
  senderName: string;
  senderPhone: string;
  body: string;
  mediaType: string;
  deleted: boolean;
}

/**
 * Un archivo del mensaje como lo dibuja la interfaz. `url` vacía: no hay
 * archivo para abrir (más grande que el tope, "ver una vez" o no se pudo
 * bajar); `pending`: todavía no se bajó del proveedor (abrir la URL lo baja).
 */
export interface MessageMediaDto extends Omit<MediaInfo, 'kind'> {
  url: string;
  /** Mimetype. */
  type: string;
  /** Nombre del archivo (el original en documentos). */
  name: string;
  kind: MediaKind;
  pending?: boolean;
}

interface StoredMeta {
  media?: MediaInfo;
  location?: LocationInfo;
  contacts?: ContactCard[];
  [k: string]: unknown;
}

function mediaDtoFor(row: MessageRow, stored: MediaInfo | undefined): MessageMediaDto | null {
  if (!row.media_type) return null;
  const { kind: storedKind, ...rest } = stored && typeof stored === 'object' ? stored : ({} as Partial<MediaInfo>);
  return {
    ...rest,
    url: mediaUrlFor(row),
    type: row.media_type,
    name: row.media_name,
    kind: storedKind ?? kindFromMime(row.media_type),
    ...(row.media_url.startsWith('evo:') ? { pending: true } : {}),
  };
}

/**
 * URL de la media para el navegador: siempre la ruta del mensaje, que chequea
 * el acceso al chat (la del proveedor, la guardada por nosotros y las de
 * antes). Nunca la del storage ni la del proveedor.
 */
function mediaUrlFor(row: MessageRow): string {
  if (!row.media_url) return '';
  // Públicos por diseño (los datos de ejemplo: una imagen inline o un archivo estático de public/): tal cual.
  if (/^data:image\/(png|jpeg|gif|webp|svg\+xml);/.test(row.media_url) || /^\/groups-sample\/[\w.-]+$/.test(row.media_url)) return row.media_url;
  return `/api/groups/media/${row.id}`;
}

export function toMessageDto(row: MessageRow & { ticket_id?: string | null; poll_votes?: string | null; rn?: number }): MessageDto {
  const poll = parsePoll(row.poll);
  // mediaWire (la clave del archivo en WhatsApp) no sale del servidor.
  const { media: storedMedia, location, contacts, ...meta } = parseJson<StoredMeta>(row.meta ?? '', {});
  delete meta.mediaWire;
  // La imagen grande del link va por la ruta del mensaje: sin la clave ni los bytes.
  if (meta.link) meta.link = publicLink(meta.link as StoredLink, `/api/groups/media/${row.id}?link=1`);
  // Quién va a un evento: sus respuestas vienen con los votos (lib/wa-event-rsvps.ts).
  const rsvps = !poll && meta.waEvent && row.poll_votes ? eventRsvpsFrom(parseJson<PollVoteRow[]>(row.poll_votes, []).filter((v) => v && typeof v.voter === 'string')) : null;
  return {
    id: row.id,
    chatId: row.chat_id,
    direction: row.direction,
    senderPhone: row.sender_phone,
    senderName: row.sender_name,
    authorId: row.author_id,
    authorKind: row.author_kind,
    body: row.body,
    media: mediaDtoFor(row, storedMedia),
    ...(location ? { location } : {}),
    ...(Array.isArray(contacts) && contacts.length ? { contacts } : {}),
    replyToId: row.reply_to_id,
    reactions: parseJson<Reaction[]>(row.reactions, []),
    status: row.status,
    error: row.error,
    createdAt: row.created_at,
    ticketId: row.ticket_id ?? null,
    editedAt: row.edited_at ?? null,
    ...(row.edited_at && row.edit_history ? { editHistory: parseEditHistory(row.edit_history) } : {}),
    deletedAt: row.deleted_at ?? null,
    // Un pin vencido (24 horas, 7 o 30 días, como WhatsApp) ya no está fijado.
    pinnedAt: pinActive(row.pinned_at, row.pinned_until) ? (row.pinned_at ?? null) : null,
    pinnedUntil: pinActive(row.pinned_at, row.pinned_until) ? (row.pinned_until ?? null) : null,
    forwarded: Boolean(row.forwarded),
    translations: parseJson<MessageTranslations>(row.translations, {}),
    meta,
    needsReply: row.needs_reply == null ? null : Boolean(row.needs_reply),
    // Los votos vienen como [{ voter, voter_name, options, pending, updated_at }] (listMessages); sin ellos, sin votos.
    ...(poll ? { poll: pollWithVotes(poll, parseJson<PollVoteRow[]>(row.poll_votes, []).filter((v) => v && typeof v.voter === 'string')) } : {}),
    ...(rsvps ? { eventRsvps: rsvps } : {}),
    ...(typeof row.rn === 'number' ? { seq: row.rn } : {}),
  };
}

export async function listMessages(
  ws: string,
  chatId: string,
  opts: {
    after?: string;
    before?: string;
    limit?: number;
    /**
     * El mismo chat en otras líneas (lib/groups-same-chat.ts, ya filtradas por acceso): el hilo junta los mensajes de
     * todas, en orden y sin repetidos (cada `MessageDto.chatId` dice por qué línea entró o salió).
     */
    chatIds?: string[];
    /** Quien mira: lo que borró para sí ("Borrar para mí", groups_message_hidden) no vuelve en la página. */
    hiddenFor?: string;
  } = {},
): Promise<MessageDto[]> {
  const limit = Math.min(Math.max(1, opts.limit ?? 200), 500);
  // `before`: los anteriores (cargar más al subir en el hilo). Con "<createdAt>~<seq>" el corte es exacto: los
  // mensajes de la misma hora que el más viejo no se saltean. Con una fecha sola, los estrictamente anteriores.
  const [beforeAt, beforeSeq] = (opts.before ?? '').split('~');
  const seq = beforeSeq && /^\d{1,15}$/.test(beforeSeq) ? Number(beforeSeq) : null;
  const ids = [chatId, ...(opts.chatIds ?? []).filter((x) => x && x !== chatId)].slice(0, 20);
  const where = ['m.user_id = ?'];
  const args: Array<string | number> = [ws];
  if (opts.after) {
    where.push('m.created_at > ?');
    args.push(opts.after);
  }
  if (beforeAt && seq !== null) {
    where.push('m.created_at <= ?', '(m.created_at < ? OR m.rowid < ?)');
    args.push(beforeAt, beforeAt, seq);
  } else if (beforeAt) {
    where.push('m.created_at < ?');
    args.push(beforeAt);
  }
  if (opts.hiddenFor) {
    where.push('NOT EXISTS (SELECT 1 FROM groups_message_hidden h WHERE h.member_id = ? AND h.message_id = m.id)');
    args.push(opts.hiddenFor);
  }
  // Cada chat por su índice (idx_groups_messages_chat: chat_id, created_at). Sin forzarlo, SQLite elegía el del
  // workspace (idx_groups_messages_user) y recorría todos los mensajes del workspace por fecha hasta juntar la página:
  // en un chat quieto de un workspace con mucho movimiento, cientos de miles de filas. Varias líneas: la página de
  // cada una y después la de todas (lo mismo que ordenar todo junto).
  const one = `SELECT m.*, m.rowid AS rn, (SELECT t.id FROM groups_tickets t WHERE t.message_id = m.id) AS ticket_id,
           CASE WHEN m.poll != '' OR m.meta LIKE '%"waEvent"%' THEN (SELECT json_group_array(json_object('voter', v.voter, 'voter_name', v.voter_name, 'options', v.options, 'pending', v.pending, 'updated_at', v.updated_at)) FROM groups_poll_votes v WHERE v.message_id = m.id) END AS poll_votes
         FROM groups_messages m INDEXED BY idx_groups_messages_chat WHERE m.chat_id = ? AND ${where.join(' AND ')}
         ORDER BY m.created_at DESC, m.rowid DESC LIMIT ?`;
  const page =
    ids.length > 1 ? `SELECT * FROM (${ids.map(() => `SELECT * FROM (${one})`).join(' UNION ALL ')}) ORDER BY created_at DESC, rn DESC LIMIT ?` : one;
  const rows = (await getDb()
    .prepare(`SELECT * FROM (${page}) ORDER BY created_at ASC, rn ASC`)
    .all(...ids.flatMap((id) => [id, ...args, limit]), ...(ids.length > 1 ? [limit] : []))) as Array<MessageRow & { ticket_id: string | null; rn: number }>;
  // Varias líneas en el mismo grupo: cada una recibe el mensaje (mismo id de WhatsApp). Queda uno, el propio si hay.
  const kept =
    ids.length > 1
      ? dedupeLineMessages(
          rows,
          (m) => (m.direction === 'in' || m.direction === 'out' ? m.provider_message_id : null),
          (m) => m.direction === 'out',
        )
      : rows;
  const out = kept.map(toMessageDto);
  // Lo que se le suma a la página va junto (en Turso cada consulta es una ida y vuelta): cada paso toca un campo
  // distinto de los mensajes.
  const jobs: Array<Promise<unknown>> = [];
  // Quién votó o respondió a un evento sin nombre de perfil (el agregado de Evolution no lo trae): la libreta de la línea.
  if (out.some((m) => m.poll?.votes?.some((v) => !v.name && v.phone) || m.eventRsvps?.people.some((v) => !v.name && v.phone))) {
    jobs.push(
      import('./groups-poll-votes')
        .then(({ withLinesVoterNames }) => withLinesVoterNames(kept, out))
        .catch(() => null),
    );
  }
  // Quién escribió es interno (lib/internal-contacts.ts): "Interno" al lado de su nombre.
  if (out.some((m) => m.direction === 'in' && m.senderPhone)) {
    jobs.push(
      loadInternalSet(ws).then((internal) => {
        for (const m of out) if (m.direction === 'in' && m.senderPhone && isInternalHandle(internal, m.senderPhone)) m.senderInternal = true;
      }),
    );
  }
  // "@<dígitos>" → "@Nombre" con la libreta de cada número (los mensajes de un chat son de un solo número).
  for (const cid of ids) {
    const own = kept.filter((r) => r.chat_id === cid);
    if (own.length) {
      const dtos = out.filter((m) => m.chatId === cid);
      jobs.push(withLinesMentions(own[0].number_id, dtos, cid).catch(() => null));
    }
  }
  jobs.push(withReplyQuotes(ws, out).catch(() => null));
  // Tarjetas de contacto: la foto de cada persona, si está guardada en la libreta del número.
  if (rows.length && out.some((m) => m.contacts?.length)) {
    jobs.push(
      import('./wa-contact-pictures')
        .then(({ withCardPictures }) => withCardPictures({ app: 'lines', accountId: rows[0].number_id }, out.map((m) => m.contacts)))
        .catch(() => null),
    );
  }
  await Promise.all(jobs);
  return out;
}

/** Respuestas que citan un mensaje de otro chat (en privado, desde un grupo): el citado va en replyQuote. */
export async function withReplyQuotes(ws: string, messages: MessageDto[]): Promise<void> {
  const ids = [...new Set(messages.filter((m) => m.replyToId).map((m) => m.replyToId!))].filter((id) => !messages.some((m) => m.id === id)).slice(0, 200);
  if (!ids.length) return;
  const rows = (await getDb()
    .prepare(
      `SELECT m.id, m.chat_id, m.direction, m.sender_name, m.sender_phone, m.body, m.media_type, m.deleted_at, c.name AS chat_name
       FROM groups_messages m JOIN groups_chats c ON c.id = m.chat_id
       WHERE m.user_id = ? AND m.id IN (${ids.map(() => '?').join(',')})`,
    )
    .all(ws, ...ids)) as Array<{ id: string; chat_id: string; direction: MessageRow['direction']; sender_name: string; sender_phone: string; body: string; media_type: string; deleted_at: string | null; chat_name: string }>;
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const m of messages) {
    const q = m.replyToId ? byId.get(m.replyToId) : undefined;
    if (!q || q.chat_id === m.chatId) continue;
    m.replyQuote = {
      id: q.id,
      chatId: q.chat_id,
      chatName: q.chat_name,
      direction: q.direction,
      senderName: q.sender_name,
      senderPhone: q.sender_phone,
      body: q.deleted_at ? '' : q.body.slice(0, 300),
      mediaType: q.media_type,
      deleted: !!q.deleted_at,
    };
  }
}

export async function getMessageRow(ws: string, id: string): Promise<MessageRow | null> {
  return ((await getDb().prepare('SELECT * FROM groups_messages WHERE id = ? AND user_id = ?').get(id, ws)) as MessageRow) ?? null;
}

/**
 * Vista previa de la lista: el texto, o el nombre del archivo, o un marcador
 * neutro ([image], [audio], [video], [file]) que la interfaz traduce.
 */
export function previewOf(body: string, mediaType: string, mediaName = '', meta: StoredMeta = {}): string {
  const text = body.replace(/\s+/g, ' ').trim();
  if (text) return text.slice(0, 140);
  if (meta.media?.viewOnce) return '[viewOnce]';
  if (meta.media?.kind === 'voice' || meta.media?.ptt) return '[voice]';
  if (meta.media?.kind === 'sticker') return '[sticker]';
  if (meta.media?.kind === 'video' && meta.media.animated) return '[gif]';
  // Una foto o un video sin texto: "Foto" / "Video" con su ícono, como WhatsApp e Inbox. El nombre del archivo
  // ("IMG_2231.jpg") no dice nada; el de un documento o un audio sí.
  const kind = mediaType ? mediaKind(mediaType) : '';
  if (mediaName.trim() && kind !== 'image' && kind !== 'video') return mediaName.trim().slice(0, 140);
  if (mediaType) return `[${kind}]`;
  if (meta.location) return '[location]';
  if (meta.contacts?.length) return '[contact]';
  return '';
}

/** Vista previa de una fila guardada (con los datos de media del meta). */
function previewOfRow(row: Pick<MessageRow, 'body' | 'media_type' | 'media_name' | 'meta'>): string {
  return previewOf(row.body, row.media_type, row.media_name, parseJson<StoredMeta>(row.meta ?? '', {}));
}

export interface InsertMessage {
  ws: string;
  chatId: string;
  numberId: string;
  providerMessageId: string | null;
  direction: MessageRow['direction'];
  senderPhone?: string;
  senderName?: string;
  authorId?: string | null;
  authorKind?: string;
  body: string;
  media?: { url: string; type: string; name: string } | null;
  replyToId?: string | null;
  status: string;
  error?: string;
  createdAt?: string;
  forwarded?: boolean;
  meta?: Record<string, unknown>;
  poll?: PollInput | null;
  /** Id que puso la pantalla al mandar (único por chat): un reintento del mismo envío devuelve este mensaje. */
  clientId?: string | null;
  /** Mensaje temporal de WhatsApp: cuándo desaparece (lib/wa-ephemeral.ts). */
  expiresAt?: string | null;
}

const MESSAGE_COLS = `id, user_id, chat_id, number_id, provider_message_id, direction, sender_phone, sender_name,
         author_id, author_kind, body, media_url, media_type, media_name, reply_to_id, status, error, created_at, forwarded, meta, poll, client_id, expires_at`;

/** Los valores de un mensaje nuevo, en el orden de MESSAGE_COLS menos chat_id y reply_to_id (que pueden salir de una subconsulta). */
function messageValues(id: string, m: Omit<InsertMessage, 'chatId' | 'replyToId'>) {
  return {
    head: [id, m.ws] as Array<string | number | null>,
    mid: [
      m.numberId,
      m.providerMessageId,
      m.direction,
      m.senderPhone ?? '',
      (m.senderName ?? '').slice(0, 120),
      m.authorId ?? null,
      m.authorKind ?? 'person',
      m.body.slice(0, 8000),
      m.media?.url ?? '',
      m.media?.type ?? '',
      (m.media?.name ?? '').slice(0, 200),
    ] as Array<string | number | null>,
    tail: [m.status, m.error ?? '', m.createdAt ?? nowIso(), m.forwarded ? 1 : 0, JSON.stringify(m.meta ?? {}), m.poll ? JSON.stringify(m.poll) : '', m.clientId ?? null, m.expiresAt ?? null] as Array<string | number | null>,
  };
}

/** El INSERT de un mensaje (devuelve la fila; ninguna si ya existía ese id del proveedor en el número). */
function messageInsert(id: string, m: InsertMessage): BatchStatement {
  const v = messageValues(id, m);
  return {
    sql: `INSERT OR IGNORE INTO groups_messages (${MESSAGE_COLS})
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    args: [...v.head, m.chatId, ...v.mid, m.replyToId ?? null, ...v.tail],
  };
}

/** El mensaje que se mandó a este chat con este clientId, si ya está guardado (índice único por chat y clientId). */
export async function messageByClientId(chatId: string, clientId: string): Promise<MessageRow | null> {
  return ((await getDb().prepare('SELECT * FROM groups_messages WHERE chat_id = ? AND client_id = ?').get(chatId, clientId)) as MessageRow | undefined) ?? null;
}

/** Inserta un mensaje. null si ya existía (mismo id del proveedor en el número). Una sola ida a la base. */
export async function insertMessage(m: InsertMessage): Promise<MessageRow | null> {
  const stmt = messageInsert(newId(), m);
  const row = (await getDb()
    .prepare(stmt.sql)
    .get(...stmt.args)) as MessageRow | undefined;
  return row ?? null;
}

/**
 * Después de responder: el chat deja de esperar y los tickets abiertos toman su primera respuesta. `fromWebhook`: la
 * respuesta llegó de WhatsApp con su hora (desde el teléfono o de alguien del equipo); si es más vieja que el mensaje
 * del cliente que hace esperar al chat (un eco que llegó tarde), no responde a ese mensaje y el chat sigue esperando.
 */
export async function markAnswered(chatId: string, at: string, opts: { fromWebhook?: boolean } = {}): Promise<void> {
  await dbBatch(answeredStatements(chatId, at, opts.fromWebhook));
}

function answeredStatements(chatId: string, at: string, onlyIfAfterWait = false): BatchStatement[] {
  return [
    onlyIfAfterWait
      ? {
          sql: 'UPDATE groups_chats SET awaiting_since = NULL, flagged_at = NULL, updated_at = ? WHERE id = ? AND (awaiting_since IS NULL OR awaiting_since <= ?)',
          args: [at, chatId, at],
        }
      : { sql: 'UPDATE groups_chats SET awaiting_since = NULL, flagged_at = NULL, updated_at = ? WHERE id = ?', args: [at, chatId] },
    {
      sql: "UPDATE groups_tickets SET first_response_at = ?, updated_at = ? WHERE chat_id = ? AND first_response_at IS NULL AND status IN ('open', 'in_progress')",
      args: [at, at, chatId],
    },
  ];
}

/**
 * Lo que un mensaje nuevo le cambia a su chat en la lista (`where` elige el chat). Uno que sale (`unarchive`: mandado
 * desde acá o desde el teléfono, no uno que falló ni una llamada) saca el chat de Archivados, como WhatsApp.
 */
function chatTouch(at: string, preview: string, incoming: boolean | 'internal', where: string, whereArgs: string[], unarchive: boolean | 'newest' = !incoming): BatchStatement {
  // De alguien interno (lib/internal-contacts.ts): es el equipo, no un cliente. Sube y queda sin leer, pero no espera
  // respuesta, no reabre un chat cerrado ni lo saca de pospuesto o de Archivados.
  if (incoming === 'internal') {
    return {
      sql: `UPDATE groups_chats SET last_message_at = ?, last_message_preview = ?, unread_count = unread_count + 1 - COALESCE(marked_unread, 0), marked_unread = 0,
           hidden_at = NULL, presence = NULL, updated_at = ? WHERE ${where}`,
      args: [at, preview, at, ...whereArgs],
    };
  }
  if (!incoming && unarchive) {
    // 'newest': lo que llega del teléfono desarchiva solo si es lo más nuevo del chat (uno viejo que llega tarde no).
    const sure = unarchive === 'newest' ? 0 : 1;
    return {
      // El pospuesto termina cuando el chat sale de Archivados. Y como WhatsApp (y Inbox), una respuesta tuya, desde acá
      // o desde el teléfono, deja el chat leído: sin globito ni "N mensajes no leídos" arriba de lo que ya contestaste.
      sql: `UPDATE groups_chats SET archived_at = CASE WHEN ? = 1 OR last_message_at IS NULL OR last_message_at <= ? THEN NULL ELSE archived_at END,
           snoozed_until = CASE WHEN ? = 1 OR last_message_at IS NULL OR last_message_at <= ? THEN NULL ELSE snoozed_until END,
           snooze_archived = CASE WHEN ? = 1 OR last_message_at IS NULL OR last_message_at <= ? THEN 0 ELSE snooze_archived END,
           unread_count = CASE WHEN ? = 1 OR last_message_at IS NULL OR last_message_at <= ? THEN 0 ELSE unread_count END,
           marked_unread = CASE WHEN ? = 1 OR last_message_at IS NULL OR last_message_at <= ? THEN 0 ELSE marked_unread END,
           last_message_at = ?, last_message_preview = ?, hidden_at = NULL, updated_at = ? WHERE ${where}`,
      args: [sure, at, sure, at, sure, at, sure, at, sure, at, at, preview, at, ...whereArgs],
    };
  }
  return incoming
    ? {
        // Un mensaje que llega a un chat pospuesto lo trae de vuelta: termina el pospuesto y, si fue el que lo archivó,
        // sale de Archivados (aunque el workspace mantenga archivados los que archivó a mano).
        sql: `UPDATE groups_chats SET last_message_at = ?, last_message_preview = ?, unread_count = unread_count + 1 - COALESCE(marked_unread, 0), marked_unread = 0,
           awaiting_since = COALESCE(awaiting_since, ?), status = 'open', hidden_at = NULL, presence = NULL,
           archived_at = CASE WHEN snoozed_until IS NOT NULL AND snooze_archived = 1 THEN NULL ELSE archived_at END, snoozed_until = NULL, snooze_archived = 0,
           updated_at = ? WHERE ${where}`,
        args: [at, preview, at, at, ...whereArgs],
      }
    : {
        sql: `UPDATE groups_chats SET last_message_at = ?, last_message_preview = ?, hidden_at = NULL, updated_at = ? WHERE ${where}`,
        args: [at, preview, at, ...whereArgs],
      };
}

/**
 * Antes de tocar el chat: si está archivado y el mensaje que sale lo va a desarchivar, queda anotado para el eco del
 * teléfono y para no mandarle nada a WhatsApp (lib/wa-archive-sync.ts). `where` elige el chat (alias c).
 */
function unarchiveMark(at: string, where: string, whereArgs: string[], newest = false): BatchStatement {
  return newest ? sendUnarchiveMark('lines', `${where} AND (c.last_message_at IS NULL OR c.last_message_at <= ?)`, [...whereArgs, at]) : sendUnarchiveMark('lines', where, whereArgs);
}

export async function touchChat(chatId: string, at: string, preview: string, incoming: boolean, unarchive = !incoming): Promise<void> {
  const stmt = chatTouch(at, preview, incoming, 'id = ?', [chatId], unarchive);
  if (!incoming && unarchive) {
    await dbBatch([unarchiveMark(at, 'c.id = ?', [chatId]), stmt]);
    // Un chat con "Mantener archivado": lo que sale lo desarchiva en el teléfono; se vuelve a archivar (lib/wa-archive-sync.ts).
    await reArchiveKept('lines', chatId);
    return;
  }
  if (incoming) {
    await dbBatch([snoozeWakeMark('lines', 'c.id = ?', [chatId]), stmt]);
    return;
  }
  await getDb()
    .prepare(stmt.sql)
    .run(...stmt.args);
}

/**
 * Un mensaje que llega por webhook, en una sola ida a la base: el chat (se
 * crea si no estaba), el mensaje y lo que le cambia al chat en la lista (que
 * es lo que avisa a las pantallas abiertas). Todo o nada. Un mensaje repetido
 * (mismo id del proveedor) no toca el chat. `withSettings` trae en la misma
 * ida los ajustes del workspace.
 */
async function saveInbound(
  number: Pick<NumberRow, 'id' | 'user_id'>,
  chat: ChatInput,
  m: Omit<InsertMessage, 'chatId' | 'replyToId'> & { replyToProviderId?: string },
  preview: string,
  withSettings: boolean,
  /** El lid (dígitos) de quien escribe, si vino con él: su teléfono sale de la libreta de la línea para saber si es interno. */
  senderLid = '',
): Promise<{ chat: ChatRow; created: boolean; row: MessageRow | null; settings: GroupsSettings | null; internal: boolean }> {
  const id = newId();
  const v = messageValues(id, m);
  const at = m.createdAt ?? nowIso();
  // Quien escribe es interno (lib/internal-contacts.ts): se decide en la misma ida, sin leer nada antes. Lo de alguien
  // interno no hace esperar al chat, no lo reabre, no lo despierta del pospuesto ni lo saca de Archivados.
  const inbound = m.direction === 'in';
  const internalSql = inbound
    ? internalPhoneSql(number.user_id, phoneDigits(m.senderPhone ?? '') || chat.phone || '', senderLid ? { accountId: number.id, lid: senderLid } : undefined)
    : null;
  const stmts: BatchStatement[] = [
    chatInsert(number, chat),
    {
      sql: `SELECT *, ${internalSql ? internalSql.sql : '0'} AS sender_internal FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?`,
      args: [...(internalSql?.args ?? []), number.id, chat.providerChatId],
    },
    {
      sql: `INSERT OR IGNORE INTO groups_messages (${MESSAGE_COLS})
       VALUES (?, ?, (SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
         ${m.replyToProviderId ? '(SELECT id FROM groups_messages WHERE number_id = ? AND provider_message_id = ?)' : 'NULL'}, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      args: [...v.head, number.id, chat.providerChatId, ...v.mid, ...(m.replyToProviderId ? [number.id, m.replyToProviderId] : []), ...v.tail],
    },
    ...(m.direction === 'out' ? [unarchiveMark(at, 'c.id = (SELECT chat_id FROM groups_messages WHERE id = ?)', [id], true)] : []),
    // Uno que llega a un chat pospuesto lo despierta: el desarchivado va también al teléfono (lib/wa-archive-sync.ts).
    // Lo de alguien interno no lo despierta.
    ...(internalSql ? [snoozeWakeMark('lines', `c.id = (SELECT chat_id FROM groups_messages WHERE id = ?) AND NOT ${internalSql.sql}`, [id, ...internalSql.args])] : []),
    // Solo si el mensaje entró: uno repetido no existe con este id. Lo que llega va por una de las dos sentencias.
    ...(internalSql
      ? [
          chatTouch(at, preview, true, `id = (SELECT chat_id FROM groups_messages WHERE id = ?) AND NOT ${internalSql.sql}`, [id, ...internalSql.args], false),
          chatTouch(at, preview, 'internal', `id = (SELECT chat_id FROM groups_messages WHERE id = ?) AND ${internalSql.sql}`, [id, ...internalSql.args], false),
        ]
      : [chatTouch(at, preview, false, 'id = (SELECT chat_id FROM groups_messages WHERE id = ?)', [id], 'newest')]),
  ];
  if (withSettings) stmts.push({ sql: 'SELECT data FROM groups_settings WHERE user_id = ?', args: [number.user_id] });
  const res = await dbBatch(stmts);
  const data = withSettings ? (res[res.length - 1].rows[0] as { data: string } | undefined) : undefined;
  const chatRow = res[1].rows[0] as unknown as ChatRow & { sender_internal?: number };
  return {
    chat: chatRow,
    created: res[0].changes > 0,
    row: (res[2].rows[0] as unknown as MessageRow | undefined) ?? null,
    settings: withSettings ? (data ? normalizeSettings(parseJson(data.data, {})) : { ...DEFAULT_SETTINGS }) : null,
    internal: Boolean(chatRow?.sender_internal),
  };
}

/**
 * Tras editar o borrar un mensaje (desde Groups o desde el teléfono): si era
 * el último del chat, la vista previa de la lista pasa a mostrar el texto
 * nuevo o el marcador [deleted]. No toca la hora ni los no leídos.
 */
export async function refreshChatPreview(messageId: string): Promise<void> {
  const db = getDb();
  const msg = (await db.prepare('SELECT * FROM groups_messages WHERE id = ?').get(messageId)) as MessageRow | undefined;
  if (!msg || (msg.direction !== 'in' && msg.direction !== 'out')) return;
  const last = (await db
    .prepare("SELECT id FROM groups_messages WHERE chat_id = ? AND direction IN ('in', 'out') ORDER BY created_at DESC, rowid DESC LIMIT 1")
    .get(msg.chat_id)) as { id: string } | undefined;
  if (last?.id !== msg.id) return;
  const preview = msg.deleted_at ? '[deleted]' : previewOfRow(msg);
  await db.prepare('UPDATE groups_chats SET last_message_preview = ? WHERE id = ?').run(preview, msg.chat_id);
}

/**
 * Archivo a mandar: subido a zerosoft (/uploads/... o Blob) o una URL https.
 * `kind` pide el tipo de mensaje ("voice" para nota de voz, "sticker",
 * "document" para mandar como archivo); sin él, sale del mimetype.
 */
export interface SendMedia {
  url: string;
  mimetype: string;
  filename: string;
  size?: number;
  kind?: MediaKind | null;
  width?: number;
  height?: number;
  duration?: number;
  /** Forma de onda de una nota de voz (al reenviarla, para que se vea igual). */
  waveform?: number[];
  /** Video que WhatsApp reproduce como GIF (gifPlayback); se guarda como animated. */
  gif?: boolean;
}

export interface SendInput {
  body: string;
  replyToId?: string | null;
  media?: SendMedia | null;
  note?: boolean;
  authorKind?: 'person' | 'agent' | 'broadcast' | 'scheduled' | 'flow' | 'api';
  /** Reenvío por copia (el proveedor no reenvía nativo). */
  forwarded?: boolean;
  /**
   * La marca de reenvío para WhatsApp (score y, si es de la misma línea, el original): sale "Reenviado" en el
   * teléfono de quien lo recibe. Solo con `forwarded`; el score queda en meta.fwd.
   */
  forward?: ForwardFlag;
  /** Encuesta nativa (WAHA y Evolution; la Cloud API de Meta no tiene). */
  poll?: PollInput | null;
  /** Tarjetas de contacto (vCard) para mandar. */
  contacts?: Array<{ name: string; phone: string }> | null;
  /** Evento de WhatsApp (ya revisado con normalizeEventDraft, lib/wa-event.ts). Evolution con el parche 0015. */
  event?: WaEventInfo | null;
  /** false: el texto sale sin vista previa del link (la persona la sacó en el composer). */
  linkPreview?: boolean;
  /** Id que puso la pantalla al mandar: vuelve en meta.cid y reemplaza su burbuja provisoria (lib/optimistic-send.ts). */
  clientId?: string;
  /** Grupos: teléfonos mencionados como "@<teléfono>" en el texto (WhatsApp avisa a esas personas). */
  mentions?: string[] | null;
}

/**
 * Menciones a mandar: teléfonos (o "<lid>@lid", quien en el grupo solo se ve
 * por su lid) que de verdad aparecen como "@<dígitos>" en el texto, sin
 * repetir y hasta 50. Solo en grupos: en un 1 a 1 no hay a quién mencionar.
 */
export function cleanMentions(raw: unknown, body: string, kind: 'dm' | 'group' | string): string[] {
  if (kind !== 'group' || !Array.isArray(raw) || !body.includes('@')) return [];
  // "@all" (o "@todos") en el texto: menciona a todo el grupo (lib/wa-mention-all.ts). Va primero.
  const out: string[] = keepMentionAll(raw, body, true) ? [MENTION_ALL] : [];
  return [...out, ...writtenMentions(raw, body, 50 - out.length)];
}

/** Tope de envíos por número: WhatsApp bloquea líneas que mandan en ráfaga. Los envíos masivos llevan su propio ritmo. */
export const SEND_RATE = { limit: 40, windowSec: 60 };

export async function sendGate(numberId: string, authorKind?: string): Promise<void> {
  if (authorKind === 'broadcast' || process.env.RATE_LIMIT_DISABLED === 'true') return;
  const { rateLimit } = await import('./rate-limit');
  const r = await rateLimit(`groups-send:${numberId}`, SEND_RATE.limit, SEND_RATE.windowSec);
  if (!r.ok) throw new GroupsError('send_rate_limited', 429);
}

/** Contactos a mandar → válidos (nombre corto y teléfono con dígitos suficientes), hasta 10. */
export function cleanContacts(raw: unknown): Array<{ name: string; phone: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ name: string; phone: string }> = [];
  for (const c of raw.slice(0, 10)) {
    const o = (c ?? {}) as Record<string, unknown>;
    const phone = phoneDigits(String(o.phone ?? ''));
    if (!isValidPhone(phone)) continue;
    out.push({ name: String(o.name ?? '').trim().slice(0, 100), phone });
  }
  return out;
}

/**
 * `known`: lo que quien llama ya leyó (la ruta del composer lee el chat y la línea junto con el chequeo de acceso,
 * en vez de una ida a la base por cada cosa) y si ya pasó el tope de envíos de la línea.
 */
export async function sendMessage(
  ws: string,
  actor: string | null,
  chatId: string,
  input: SendInput,
  known: { chat?: ChatRow | null; number?: NumberRow | null; gated?: boolean; existing?: MessageRow | null } = {},
): Promise<MessageDto> {
  const chat = known.chat !== undefined ? known.chat : await getChatRow(ws, chatId);
  if (!chat || chat.id !== chatId || chat.user_id !== ws) throw new GroupsError('not_found', 404);
  // El mismo envío otra vez (se perdió la respuesta y la pantalla reintenta con el mismo clientId): es el que ya está
  // guardado. No sale dos veces a WhatsApp.
  const existing = known.existing !== undefined ? known.existing : input.clientId ? await messageByClientId(chatId, input.clientId) : null;
  if (existing && existing.chat_id === chatId) return toMessageDto(existing);
  const poll = input.poll ?? null;
  const contacts = input.contacts ? cleanContacts(input.contacts) : [];
  if (input.contacts && contacts.length === 0) throw new GroupsError('invalid_contact_card');
  // Un evento de WhatsApp: su nombre es el texto del mensaje, como los que llegan (lib/wa-event.ts).
  const waEvent = !poll && !contacts.length ? (input.event ?? null) : null;
  const body = poll ? poll.question : waEvent ? waEvent.name : contacts.length ? '' : (input.body ?? '').slice(0, 4096);
  if (!body.trim() && !input.media && !contacts.length) throw new GroupsError('empty_message');
  if ((poll || contacts.length || waEvent) && input.note) throw new GroupsError('invalid_poll');

  if (input.note) {
    const row = await insertMessage({
      ws,
      chatId,
      numberId: chat.number_id,
      providerMessageId: null,
      direction: 'note',
      authorId: actor,
      body,
      status: 'sent',
    });
    const { afterNoteSaved } = await import('./groups-inbox');
    const saved = await afterNoteSaved(ws, actor, chat, row as MessageRow, '');
    return toMessageDto(saved);
  }

  const number = known.number !== undefined && known.number?.id === chat.number_id ? known.number : await getNumberRow(ws, chat.number_id);
  if (!number || number.user_id !== ws) throw new GroupsError('not_found', 404);
  let replyProviderId: string | undefined;
  if (input.replyToId) {
    const target = await getMessageRow(ws, input.replyToId);
    if (!target) throw new GroupsError('invalid_reply');
    if (target.chat_id !== chatId) {
      // "Responder en privado": un mensaje de esta persona en un grupo de la misma línea, citado en su chat 1:1.
      const from = await getChatRow(ws, target.chat_id);
      const ok =
        !!from &&
        privateQuoteAllowed(
          { accountId: from.number_id, groupKind: from.kind, fromMe: target.direction !== 'in', senderPhone: phoneDigits(target.sender_phone), deleted: !!target.deleted_at },
          { accountId: chat.number_id, kind: chat.kind, phone: chat.phone || phoneDigits(chat.provider_chat_id) },
        );
      if (!ok) throw new GroupsError('invalid_reply');
    }
    replyProviderId = target.provider_message_id ?? undefined;
  }
  const provider = providerFor(number);
  if (poll && (!provider.caps.polls || !provider.sendPoll)) throw new GroupsError('polls_unsupported');
  if (contacts.length && !provider.sendContact) throw new GroupsError('contacts_unsupported');
  if (waEvent && (!provider.caps.events || !provider.sendEvent)) throw new GroupsError('events_unsupported');
  if (!known.gated) await sendGate(number.id, input.authorKind);
  if (input.media && !poll && !contacts.length && !waEvent) return sendMediaMessage(ws, actor, chat, provider, input, body, replyProviderId);
  let providerId: string | null = null;
  let status = 'sent';
  let error = '';
  const mentions = poll || contacts.length || waEvent ? [] : cleanMentions(input.mentions, body, chat.kind);
  const forward = input.forwarded && input.forward ? input.forward : undefined;
  try {
    const res = poll
      ? await provider.sendPoll!(chat.provider_chat_id, poll)
      : waEvent
        ? await provider.sendEvent!(chat.provider_chat_id, waEvent)
        : contacts.length
        ? await provider.sendContact!(chat.provider_chat_id, contacts)
        : await provider.sendText(chat.provider_chat_id, body, {
            replyTo: replyProviderId,
            ...(input.linkPreview === false ? { linkPreview: false } : {}),
            ...mentionSendOpts(mentions, provider.caps),
            ...(forward ? { forward } : {}),
          });
    providerId = res.id || null;
  } catch (err) {
    // El servidor de WhatsApp todavía no manda eventos (sin el parche 0015): se avisa y no queda un mensaje fallido.
    if (waEvent && err instanceof ProviderError && err.code === 'unsupported') throw new GroupsError('events_unsupported');
    status = 'failed';
    error = providerErrorCode(err);
  }
  const at = nowIso();
  const meta: Record<string, unknown> = {
    ...(waEvent ? { waEvent } : {}),
    ...(contacts.length ? { contacts: contacts.map((c) => ({ name: c.name || `+${c.phone}`, phones: [c.phone] })) } : {}),
    ...(input.clientId ? { cid: input.clientId } : {}),
    // Sin vista previa: la conversación tampoco la muestra.
    ...(input.linkPreview === false && !poll && !contacts.length && !waEvent ? { noPreview: true } : {}),
    // Como las que llegan (contextInfo.mentionedJid): el hilo muestra "@Nombre" y los reintentos vuelven a mencionar.
    ...(mentions.length ? { mentions } : {}),
    // Reenvío: cuántas veces (WhatsApp dice "Reenviado muchas veces" desde 5); un reintento vuelve a mandar la marca.
    ...(forward ? { fwd: forward.score } : {}),
  };
  const preview = poll ? pollPreview(poll) : contacts.length ? '[contact]' : previewOf(body, input.media?.mimetype ?? '', input.media?.filename ?? '');
  // Una sola ida a la base: el mensaje, el chat al tope de la lista y, si salió, el chat deja de esperar.
  const stmts: BatchStatement[] = [
    messageInsert(newId(), {
      ws,
      chatId,
      numberId: chat.number_id,
      providerMessageId: providerId,
      direction: 'out',
      authorId: actor,
      authorKind: input.authorKind ?? 'person',
      body,
      replyToId: input.replyToId ?? null,
      status,
      error,
      createdAt: at,
      forwarded: input.forwarded,
      poll,
      clientId: input.clientId || null,
      // Con los mensajes temporales prendidos en el chat, desaparece como en WhatsApp (lib/wa-ephemeral.ts).
      expiresAt: status === 'failed' ? null : (expiryAt(at, chat.ephemeral) ?? null),
      ...(Object.keys(meta).length ? { meta } : {}),
    }),
    // Si el eco del webhook (el mismo id del proveedor) llegó antes, ya guardó este mensaje como mandado "desde el
    // teléfono" y el INSERT de arriba no entró: esa fila pasa a ser de quien lo mandó desde acá (autor y clientId).
    // Si el INSERT entró, la fila no es 'phone' y esto no toca nada.
    ...(providerId
      ? [
          {
            sql: `UPDATE groups_messages SET author_id = ?, author_kind = ?, client_id = COALESCE(client_id, ?),
                    meta = CASE WHEN ? = '' THEN meta ELSE json_set(CASE WHEN json_valid(meta) THEN meta ELSE '{}' END, '$.cid', ?) END
                  WHERE number_id = ? AND provider_message_id = ? AND direction = 'out' AND author_kind = 'phone' RETURNING *`,
            args: [actor, input.authorKind ?? 'person', input.clientId || null, input.clientId ?? '', input.clientId ?? '', chat.number_id, providerId],
          },
        ]
      : []),
    // Lo que salió desarchiva el chat (lo que falló no).
    ...(status === 'sent' ? [unarchiveMark(at, 'c.id = ?', [chatId])] : []),
    chatTouch(at, preview, false, 'id = ?', [chatId], status === 'sent'),
    // Un envío masivo no es una respuesta: el chat sigue esperando y el ticket sin primera respuesta.
    ...(status === 'sent' && input.authorKind !== 'broadcast' ? answeredStatements(chatId, at) : []),
  ];
  const res = await dbBatch(stmts);
  const inserted = (res[0].rows[0] as unknown as MessageRow | undefined) ?? null;
  // Ganó el eco: la fila es la que guardó el webhook, ya con su autor (y él ya emitió el evento de "enviado").
  const row = inserted ?? (providerId ? ((res[1].rows[0] as unknown as MessageRow | undefined) ?? null) : null);
  if (!row) throw new GroupsError('send_failed', 502);
  // "Mantener archivado": lo que sale lo desarchiva en el teléfono; se vuelve a archivar (lib/wa-archive-sync.ts).
  if (status === 'sent' && chat.keep_archived === 1) await reArchiveKept('lines', chatId);
  // Quien tenga el chat abierto en esta instancia (otra pestaña, otra persona) lo ve ya.
  pokeLive('lines', ws);
  if (status === 'sent' && inserted) {
    await emitEventSoon(ws, 'groups.message.sent', {
      message: { id: row.id, body: row.body, authorId: actor, authorKind: input.authorKind ?? 'person', status, createdAt: at, ...(poll ? { poll } : {}) },
      chat: chatEventInfo(chat),
      ...sentOriginFields(),
    });
  }
  return toMessageDto(row);
}

/**
 * Una subida local (/uploads/chat/... de este mismo servidor, sin Blob): el
 * proveedor no la puede bajar por URL (localhost, o detrás de la sesión), así
 * que se lee del disco y se manda en base64. null si no es una subida local.
 */
async function localChatUpload(ws: string, url: string): Promise<{ path: string; size: number } | null> {
  let pathname = url;
  if (!url.startsWith('/')) {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return null;
    }
    let own = '';
    try {
      own = process.env.NEXTAUTH_URL ? new URL(process.env.NEXTAUTH_URL).host : '';
    } catch {
      own = '';
    }
    if (u.host !== own && !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(u.host)) return null;
    pathname = u.pathname;
  }
  const { localUploadPath } = await import('./uploads');
  const file = localUploadPath(pathname, 'chat');
  if (!file) return null;
  // Solo si la migración lo registró como de este workspace: sin registro no se sabe de quién es (volvé a adjuntarlo).
  const { ownedLegacyRow } = await import('./files/store');
  if (!(await ownedLegacyRow(pathname, { workspaceId: ws }))) throw new GroupsError('media_reattach', 400);
  const { stat } = await import('fs/promises');
  const st = await stat(file).catch(() => null);
  return st?.isFile() ? { path: file, size: st.size } : null;
}

/**
 * La forma de un archivo de antes para buscar su registro: la ruta "/uploads/…" (también la absoluta de este servidor)
 * o la URL pública de Blob tal cual. null si no es un archivo de antes (una URL https cualquiera o /api/files).
 */
function legacyPathOf(url: string): string | null {
  if (url.startsWith('/uploads/')) return url;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (/\.public\.blob\.vercel-storage\.com$/i.test(u.hostname)) return url;
  let own = '';
  try {
    own = process.env.NEXTAUTH_URL ? new URL(process.env.NEXTAUTH_URL).host : '';
  } catch {
    own = '';
  }
  if (u.pathname.startsWith('/uploads/') && (u.host === own || /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(u.host))) return u.pathname;
  return null;
}

async function ownedLegacyRowFor(ws: string, legacy: string) {
  const { ownedLegacyRow } = await import('./files/store');
  return ownedLegacyRow(legacy, { workspaceId: ws });
}

/** Hasta acá un archivo propio sale en base64; más grande, el proveedor lo baja de una URL firmada nuestra. */
const INLINE_SEND_MAX = 16 * 1024 * 1024;

/**
 * De dónde saca el proveedor el archivo a mandar. Un archivo de /api/files
 * tiene que ser de este workspace (la URL la manda el cliente): se manda en
 * base64 o, si es grande, con una URL firmada de nuestro dominio que vence en
 * minutos. Lo de antes, como antes (disco local en base64 a los bridged; la
 * URL de Blob tal cual).
 */
async function outgoingMedia(ws: string, url: string, bridged: boolean): Promise<{ url: string; base64?: string; size?: number }> {
  const { fileIdFromUrl, ownedFileRow, readFileBytes, signedFileUrl } = await import('./files/store');
  if (fileIdFromUrl(url)) {
    const row = await ownedFileRow(url, { workspaceId: ws });
    if (!row) throw new GroupsError('invalid_media', 400);
    // En base64 solo a los proveedores que lo aceptan (Evolution y el administrado); la Cloud API y WAHA
    // bajan el archivo de una URL: la firmada de nuestro dominio, que vence.
    if (bridged && row.size <= INLINE_SEND_MAX) {
      const data = await readFileBytes(row, INLINE_SEND_MAX);
      if (!data) throw new GroupsError('invalid_media', 400);
      return { url: '', base64: data.toString('base64'), size: row.size };
    }
    const origin = (process.env.NEXTAUTH_URL || 'https://zerosoft.ai').replace(/\/$/, '');
    return { url: signedFileUrl(row, origin, 30 * 60), size: row.size };
  }
  // Un archivo de antes (Blob público o /uploads de este servidor): solo si la migración lo registró como de este
  // workspace, con cualquier proveedor. Sin registro no se sabe de quién es: volvé a adjuntarlo.
  const legacy = legacyPathOf(url);
  if (legacy && !(await ownedLegacyRowFor(ws, legacy))) throw new GroupsError('media_reattach', 400);
  const local = bridged ? await localChatUpload(ws, url) : null;
  if (local) return { url, base64: (await (await import('fs/promises')).readFile(local.path)).toString('base64'), size: local.size };
  return { url };
}

/** URL de la media para un webhook o la API (afuera no hay sesión): firmada y absoluta si es de /api/files. */
async function externalMediaUrl(url: string): Promise<string> {
  const { fileRowForUrl, signedFileUrl } = await import('./files/store');
  const row = await fileRowForUrl(url).catch(() => null);
  if (!row) return url;
  return signedFileUrl(row, (process.env.NEXTAUTH_URL || 'https://zerosoft.ai').replace(/\/$/, ''), 60 * 60);
}

const posNum = (v: unknown, max: number): number | undefined => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n <= max ? Math.round(n) : undefined;
};

/** Tipos de mensaje que WhatsApp muestra con texto abajo; en los demás el texto sale aparte. */
const CAPTIONED: ReadonlySet<MediaKind> = new Set<MediaKind>(['image', 'video', 'document']);

/**
 * Manda un archivo. El mensaje se guarda antes de mandarlo (con la URL, el
 * tipo, el nombre, el tamaño y el mimetype) para que el chat lo muestre ya
 * (status "pending"); después toma el id del proveedor y el estado (sent o
 * failed; las tildes llegan por webhook). Si el tipo no lleva texto (audio,
 * nota de voz, sticker), el texto sale como un mensaje aparte.
 */
async function sendMediaMessage(
  ws: string,
  actor: string | null,
  chat: ChatRow,
  provider: GroupsProvider,
  input: SendInput,
  body: string,
  replyProviderId: string | undefined,
): Promise<MessageDto> {
  // Cualquier tipo sale, como en WhatsApp: lo que el navegador ejecutaría (o un tipo vacío) va como documento genérico.
  const media = { ...input.media!, mimetype: wireMimetype(input.media!.mimetype) };
  const bridged = provider.kind === 'evolution' || provider.kind === 'managed';
  const source = await outgoingMedia(ws, media.url, bridged);
  const size = source.size ?? posNum(media.size, 2 ** 40);
  let kind: MediaKind;
  try {
    kind = planOutboundKind(media.mimetype, size, media.kind ?? null);
  } catch (err) {
    if (err instanceof MediaPlanError) throw new GroupsError(err.code, err.code === 'media_too_large' ? 413 : 400);
    throw err;
  }
  const captioned = CAPTIONED.has(kind);
  const caption = captioned ? body : '';
  // Menciones en el pie (grupos), como en un texto: WhatsApp avisa a esas personas y el hilo muestra "@Nombre".
  const mentions = caption ? cleanMentions(input.mentions, caption, chat.kind) : [];
  const visual =kind === 'image' || kind === 'video' || kind === 'sticker';
  const info = compactInfo<MediaInfo>({
    kind,
    size,
    mimetype: baseMime(media.mimetype) || undefined,
    width: visual ? posNum(media.width, 20_000) : undefined,
    height: visual ? posNum(media.height, 20_000) : undefined,
    duration: kind === 'audio' || kind === 'voice' || kind === 'video' ? posNum(media.duration, 86_400) : undefined,
    ptt: kind === 'voice' || undefined,
    animated: (kind === 'video' && media.gif === true) || undefined,
    waveform: kind === 'voice' && Array.isArray(media.waveform) ? media.waveform.slice(0, 64).map((v) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)))) : undefined,
  });
  const authorKind = input.authorKind ?? 'person';
  const forward = input.forwarded && input.forward ? input.forward : undefined;
  const at = nowIso();
  // La fila se guarda antes de mandar ("enviando"), con el clientId: si otro pedido con el mismo clientId ya la
  // guardó (un reintento, aun desde otra instancia), el INSERT no entra y no se manda el archivo otra vez.
  const reserved = await insertMessage({
    ws,
    chatId: chat.id,
    numberId: chat.number_id,
    providerMessageId: null,
    direction: 'out',
    authorId: actor,
    authorKind,
    body: caption,
    media: { url: media.url, type: media.mimetype, name: media.filename },
    replyToId: input.replyToId ?? null,
    status: 'pending',
    createdAt: at,
    forwarded: input.forwarded,
    clientId: input.clientId || null,
    expiresAt: expiryAt(at, chat.ephemeral) ?? null,
    meta: { media: info, ...(input.clientId ? { cid: input.clientId } : {}), ...(forward ? { fwd: forward.score } : {}), ...(mentions.length ? { mentions } : {}) },
  });
  if (!reserved) {
    const already = input.clientId ? await messageByClientId(chat.id, input.clientId) : null;
    if (already) return toMessageDto(already);
    throw new GroupsError('send_failed', 502);
  }
  const row = reserved;

  let providerId: string | null = null;
  let status = 'sent';
  let error = '';
  try {
    // Un sticker guardado aparte (Blob) también va en bytes: así Evolution lo manda tal cual (animado) en vez de convertirlo.
    const sticker = !source.base64 && kind === 'sticker' && bridged ? await (await import('./wa-stickers')).readStoredUpload(media.url, { workspaceId: ws }).catch(() => null) : null;
    const base64 = source.base64 ?? (sticker ? sticker.toString('base64') : undefined);
    const res = await provider.sendMedia(chat.provider_chat_id, {
      url: source.url,
      mimetype: media.mimetype,
      filename: media.filename,
      caption,
      kind,
      ...(base64 ? { base64 } : {}),
      ...(replyProviderId ? { replyTo: replyProviderId } : {}),
      ...(info.animated && kind === 'video' ? { gifPlayback: true } : {}),
      ...(forward ? { forward } : {}),
      ...mentionSendOpts(mentions, provider.caps),
    });
    providerId = res.id || null;
  } catch (err) {
    status = 'failed';
    error = providerErrorCode(err);
  }
  await settleOutgoing(row.id, chat.number_id, providerId, status, error);
  const saved = ((await getDb().prepare('SELECT * FROM groups_messages WHERE id = ?').get(row.id)) as MessageRow | undefined) ?? row;
  if (status === 'failed') await touchChat(chat.id, at, previewOfRow(saved), false, false);
  if (status === 'sent') {
    await touchChat(chat.id, at, previewOfRow(saved), false);
    // Un envío masivo no es una respuesta: el chat sigue esperando.
    if (authorKind !== 'broadcast') await markAnswered(chat.id, at);
    await emitEventSoon(ws, 'groups.message.sent', {
      message: {
        id: saved.id,
        body: saved.body,
        authorId: actor,
        authorKind,
        status,
        createdAt: at,
        media: { url: await externalMediaUrl(media.url), type: media.mimetype, name: media.filename, kind },
      },
      chat: chatEventInfo(chat),
      ...sentOriginFields(),
    });
    // Audio, nota de voz y sticker no llevan texto en WhatsApp: va aparte, después del archivo.
    if (!captioned && body.trim()) {
      // El texto aparte también es parte del reenvío (sin el original: ese era el archivo).
      await sendMessage(ws, actor, chat.id, { body, authorKind, forwarded: input.forwarded, ...(forward ? { forward: { score: forward.score } } : {}) }).catch(() => null);
    }
  }
  return toMessageDto(saved);
}

/**
 * Vuelve a mandar un mensaje propio que no salió, en la misma fila (no crea
 * otra burbuja): pasa a "pending" y después a sent o failed.
 */
export async function retryMessage(ws: string, actor: string | null, messageId: string, isAdmin = false): Promise<MessageDto> {
  const row = await getMessageRow(ws, messageId);
  if (!row || row.direction !== 'out') throw new GroupsError('not_found', 404);
  if (!isAdmin && row.author_id !== actor) throw new GroupsError('forbidden', 403);
  if (row.status !== 'failed') return toMessageDto(row);
  const chat = await getChatRow(ws, row.chat_id);
  const number = chat ? await getNumberRow(ws, chat.number_id) : null;
  if (!chat || !number) throw new GroupsError('not_found', 404);
  await sendGate(number.id);
  // Claim: si dos clics llegan juntos, solo uno reintenta.
  const claimed = await getDb().prepare("UPDATE groups_messages SET status = 'pending', error = '' WHERE id = ? AND status = 'failed'").run(row.id);
  if (claimed.changes === 0) return toMessageDto((await getMessageRow(ws, row.id)) as MessageRow);
  const provider = providerFor(number);
  let replyProviderId: string | undefined;
  if (row.reply_to_id) replyProviderId = (await getMessageRow(ws, row.reply_to_id))?.provider_message_id ?? undefined;
  let providerId: string | null = null;
  let status = 'sent';
  let error = '';
  // Un reenvío que falló vuelve a salir marcado como reenviado (el de un mensaje propio, sin marca: no tiene meta.fwd).
  const fwdScore = row.forwarded ? storedForwardScore(parseJson<StoredMeta>(row.meta ?? '', {})) : 0;
  const forward: ForwardFlag | undefined = fwdScore ? { score: fwdScore } : undefined;
  try {
    const poll = parsePoll(row.poll);
    const cards = parseJson<StoredMeta>(row.meta ?? '', {}).contacts ?? [];
    if (poll && provider.sendPoll) providerId = (await provider.sendPoll(chat.provider_chat_id, poll)).id || null;
    else if (cards.length && provider.sendContact) {
      providerId = (await provider.sendContact(chat.provider_chat_id, cards.map((c) => ({ name: c.name, phone: c.phones[0] ?? '' })))).id || null;
    } else if (row.media_url) {
      const storedMeta = parseJson<StoredMeta>(row.meta ?? '', {});
      const stored = storedMeta.media;
      // El pie vuelve a mencionar a las mismas personas.
      const mentions = row.body ? cleanMentions(storedMeta.mentions, row.body, chat.kind) : [];
      const bridged = provider.kind === 'evolution' || provider.kind === 'managed';
      const source = await outgoingMedia(ws, row.media_url, bridged);
      const kind = stored?.kind ?? planOutboundKind(row.media_type, source.size ?? stored?.size, null);
      // Un sticker guardado aparte (Blob) también va en bytes: así Evolution lo manda tal cual (animado) en vez de convertirlo.
      const sticker = !source.base64 && kind === 'sticker' && bridged ? await (await import('./wa-stickers')).readStoredUpload(row.media_url, { workspaceId: ws }).catch(() => null) : null;
      const base64 = source.base64 ?? (sticker ? sticker.toString('base64') : undefined);
      providerId =
        (
          await provider.sendMedia(chat.provider_chat_id, {
            url: source.url,
            mimetype: row.media_type,
            filename: row.media_name,
            caption: row.body,
            kind,
            ...(base64 ? { base64 } : {}),
            ...(replyProviderId ? { replyTo: replyProviderId } : {}),
            ...(stored?.animated && kind === 'video' ? { gifPlayback: true } : {}),
            ...(forward ? { forward } : {}),
            ...mentionSendOpts(mentions, provider.caps),
          })
        ).id || null;
    } else {
      const stored = parseJson<StoredMeta & { noPreview?: boolean }>(row.meta ?? '', {});
      const noPreview = stored.noPreview === true;
      const mentions = cleanMentions(stored.mentions, row.body, chat.kind);
      providerId = (
        await provider.sendText(chat.provider_chat_id, row.body, {
          replyTo: replyProviderId,
          ...(noPreview ? { linkPreview: false } : {}),
          ...mentionSendOpts(mentions, provider.caps),
          ...(forward ? { forward } : {}),
        })
      ).id || null;
    }
  } catch (err) {
    status = 'failed';
    error = providerErrorCode(err);
  }
  await settleOutgoing(row.id, chat.number_id, providerId, status, error);
  const saved = (await getMessageRow(ws, row.id)) as MessageRow;
  if (status === 'sent') {
    const at = nowIso();
    await touchChat(chat.id, at, previewOfRow(saved), false);
    await markAnswered(chat.id, at);
    await emitEventSoon(ws, 'groups.message.sent', {
      message: { id: saved.id, body: saved.body, authorId: actor, authorKind: saved.author_kind, status, createdAt: saved.created_at },
      chat: chatEventInfo(chat),
      ...sentOriginFields(),
    });
  }
  return toMessageDto(saved);
}

/**
 * Guarda el id del proveedor y el estado de un mensaje que mandamos. Si el eco
 * del webhook llegó a guardarse antes con ese id, se queda la fila nuestra.
 */
async function settleOutgoing(rowId: string, numberId: string, providerId: string | null, status: string, error: string): Promise<void> {
  const db = getDb();
  const run = () =>
    db.prepare('UPDATE groups_messages SET provider_message_id = ?, status = ?, error = ? WHERE id = ?').run(providerId, status, error, rowId);
  try {
    await run();
  } catch {
    await db.prepare('DELETE FROM groups_messages WHERE number_id = ? AND provider_message_id = ? AND id != ?').run(numberId, providerId, rowId);
    await run();
  }
}

/**
 * Desde dónde salió lo propio, para groups.message.sent y groups.reaction.sent (lib/send-origin.ts): la app, la API
 * (con qué key), el MCP, el asistente o el teléfono. Un bot lo usa para no contestarse a sí mismo.
 */
function sentOriginFields(o: SendOrigin = currentSendOrigin()): { direction: 'out'; sentVia: SendOrigin['via']; apiKeyId: string | null; client?: string } {
  return { direction: 'out', sentVia: o.via, apiKeyId: o.key ?? null, ...(o.client ? { client: o.client } : {}) };
}

function reactionEvent(
  msg: MessageRow,
  chat: ChatRow,
  r: { emoji: string; fromMe: boolean; by: string | null; byName: string | null; at: string },
  extra: Record<string, unknown>,
) {
  return {
    reaction: { ...r, removed: r.emoji === '' },
    message: { id: msg.id, direction: msg.direction },
    direction: r.fromMe ? 'out' : 'in',
    ...extra,
    chat: chatEventInfo(chat),
  };
}

export async function reactToMessage(ws: string, actor: string, messageId: string, emoji: string): Promise<MessageDto> {
  const msg = await getMessageRow(ws, messageId);
  if (!msg || msg.direction === 'note' || msg.direction === 'system') throw new GroupsError('not_found', 404);
  if (!msg.provider_message_id) throw new GroupsError('not_sent');
  const chat = await getChatRow(ws, msg.chat_id);
  const number = chat ? await getNumberRow(ws, chat.number_id) : null;
  if (!chat || !number) throw new GroupsError('not_found', 404);
  const clean = String(emoji ?? '').trim().slice(0, 16);
  try {
    await providerFor(number).react(chat.provider_chat_id, msg.provider_message_id, clean, msg.direction === 'out');
  } catch (err) {
    throw new GroupsError(providerErrorCode(err), 502);
  }
  const at = new Date().toISOString();
  if (await applyReaction(msg, { emoji: clean, by: actor, fromMe: true, at })) {
    await recordLastReaction(msg, { emoji: clean, by: 'me', name: '', at });
    // Una vez por cambio: el eco del teléfono deja la misma y applyReaction no la vuelve a contar.
    await emitEventSoon(ws, 'groups.reaction.sent', reactionEvent(msg, chat, { emoji: clean, fromMe: true, by: null, byName: null, at }, { authorId: actor, ...sentOriginFields() }));
  }
  if (clean) await maybeTicketFromReaction(ws, msg, clean, actor);
  return toMessageDto((await getMessageRow(ws, messageId)) as MessageRow);
}

/** Aplica una reacción. false si no cambió nada: la misma otra vez, o una más vieja que la que ya hay de esa persona. */
export async function applyReaction(msg: MessageRow, r: Reaction): Promise<boolean> {
  const current = parseJson<Reaction[]>(msg.reactions, []);
  // El número reacciona una sola vez (como cualquier cuenta de WhatsApp): desde la app, por cualquier
  // persona del equipo, o desde el teléfono. La nueva pisa a la anterior y sacarla saca la del número.
  const same = (x: Reaction) => (r.fromMe ? x.fromMe : !x.fromMe && x.by === r.by);
  const prev = current.find(same);
  if (prev && r.at && prev.at && prev.at > r.at) return false;
  // La misma reacción otra vez, o sacar una que no está.
  if ((prev?.emoji ?? '') === r.emoji && current.filter(same).length <= 1) return false;
  const list = current.filter((x) => !same(x));
  if (r.emoji) list.push(r);
  await getDb().prepare('UPDATE groups_messages SET reactions = ? WHERE id = ?').run(JSON.stringify(list.slice(-50)), msg.id);
  return true;
}

/**
 * La reacción pasa a la fila de la lista si es lo último del chat (lib/wa-reaction-preview.ts). Compare-and-set
 * sobre el valor leído: dos reacciones a la vez no se pisan (la que pierde no cambia nada). `by`: "me" para la
 * línea (desde la app o el teléfono), si no el teléfono de quien reaccionó.
 */
async function recordLastReaction(msg: MessageRow, r: { emoji: string; by: string; name: string; at: string }): Promise<void> {
  const db = getDb();
  const chat = (await db.prepare('SELECT last_reaction, last_message_at FROM groups_chats WHERE id = ?').get(msg.chat_id)) as
    | { last_reaction: string | null; last_message_at: string | null }
    | undefined;
  if (!chat) return;
  // Sin texto: el tipo ("[image]" → image) o el nombre del documento, como la vista previa de la lista.
  const p = msg.body.trim() ? '' : previewOfRow(msg);
  const token = /^\[([a-zA-Z]+)\]$/.exec(p);
  const next = nextLastReaction(
    chat.last_reaction,
    { ...r, target: { body: msg.deleted_at ? '' : msg.body.trim() || (token ? '' : p), kind: msg.deleted_at ? 'deleted' : (token?.[1] ?? ''), fromMe: msg.direction === 'out' } },
    chat.last_message_at,
  );
  if (next === undefined) return;
  await db.prepare('UPDATE groups_chats SET last_reaction = ? WHERE id = ? AND last_reaction IS ?').run(next, msg.chat_id, chat.last_reaction);
}

async function maybeTicketFromReaction(ws: string, msg: MessageRow, emoji: string, actor: string | null): Promise<void> {
  const settings = await getSettings(ws);
  if (!reactionCreatesTicket(settings, emoji)) return;
  const { createTicket } = await import('./groups-tickets');
  await createTicket(ws, actor, { chatId: msg.chat_id, messageId: msg.id, source: 'reaction' }).catch(() => null);
}

// ======================================================================
// Webhook: eventos del proveedor
// ======================================================================

const LID_CHAT_NAME: Record<string, string> = { es: 'Contacto de WhatsApp', en: 'WhatsApp contact', pt: 'Contato do WhatsApp' };

export async function lidChatName(ws: string): Promise<string> {
  const row = (await getDb().prepare('SELECT locale FROM users WHERE id = ?').get(ws)) as { locale?: string | null } | undefined;
  return LID_CHAT_NAME[String(row?.locale ?? '').slice(0, 2)] ?? LID_CHAT_NAME.es;
}

/** Datos del archivo, la ubicación y los contactos de un mensaje recibido (van en meta). */
export function inboundMeta(ev: Extract<InboundEvent, { type: 'message' }>): StoredMeta | undefined {
  const meta: StoredMeta = {};
  if (ev.media?.info) meta.media = compactInfo(ev.media.info);
  // La clave del archivo (nunca va al navegador): para volver a bajarlo aunque el gateway no tenga el mensaje.
  if (ev.media?.fetchRef?.wire) meta.mediaWire = sealWire(ev.media.fetchRef.wire);
  if (ev.location) meta.location = ev.location;
  if (ev.contacts?.length) meta.contacts = ev.contacts.slice(0, 20);
  // Evento de WhatsApp: se revisa otra vez (el proveedor falso y el historial lo pasan tal cual).
  const waEvent = ev.waEvent ? cleanEvent(ev.waEvent) : null;
  if (waEvent) meta.waEvent = waEvent;
  // La vista previa del link que mandó WhatsApp (título, descripción, miniatura y la referencia a la imagen grande).
  if (ev.link) {
    const l = ev.link;
    meta.link = { url: l.url, title: l.title, ...(l.description ? { description: l.description } : {}), ...(l.thumbnail ? { thumb: l.thumbnail } : {}), ...(l.hq ? { hqRef: l.hq } : {}) } satisfies StoredLink;
  }
  // A quién menciona (teléfono o "<lid>@lid"): con eso "@<dígitos>" se muestra con el nombre.
  const mentions = (ev.mentions ?? []).filter((m) => typeof m === 'string' && /^\d{5,20}(@lid)?$/.test(m)).slice(0, 50);
  if (mentions.length) meta.mentions = mentions;
  // Cuántas veces se reenvió (WhatsApp: "Reenviado muchas veces" desde 5): al reenviarlo, la copia suma uno.
  if (ev.forwarded && ev.forwardingScore) meta.fwd = ev.forwardingScore;
  return Object.keys(meta).length ? meta : undefined;
}

/** Archivos recibidos que se bajan por webhook: de a uno y con un total por webhook. */
export const INBOUND_MEDIA_PER_WEBHOOK = 10;
export const INBOUND_MEDIA_BUDGET = 25 * 1024 * 1024;

/** Corre el trabajo después de la respuesta (next/server after); fuera de un request, acá mismo. */
async function runAfter(job: () => Promise<unknown>): Promise<void> {
  try {
    after(() => job().catch(logAfterError));
  } catch {
    await job().catch(logAfterError);
  }
}

/** Lo que corre después de responder no puede fallar en silencio: queda el nombre del error (nunca el contenido). */
function logAfterError(err: unknown): null {
  // eslint-disable-next-line no-console
  console.error('[groups] after-response job failed', (err as Error)?.name ?? 'error');
  return null;
}

/** Los archivos de un webhook, en orden, hasta el tope de cantidad y de bytes. */
async function storeInboundBatch(number: NumberRow, items: Array<{ messageId: string; ref: MediaRef }>): Promise<void> {
  // Todo queda en la cola antes de empezar (lib/wa-media-jobs.ts): si esta tanda se corta, o algo no se baja (falla
  // pasajera, la línea caída, pasó el tope de la tanda), se reintenta solo. Lo que acá sí se baja, o falla para
  // siempre, la cola lo descarta al mirarlo.
  const { dropMediaJob, queueMediaJob } = await import('./wa-media-jobs');
  for (const it of items) await queueMediaJob('lines', number.id, it.messageId, 90_000).catch(() => null);
  let budget = INBOUND_MEDIA_BUDGET;
  for (const it of items.slice(0, INBOUND_MEDIA_PER_WEBHOOK)) {
    if (budget <= 0) break;
    const res = await storeInboundMedia(number, it.messageId, it.ref, { budget, retry: true }).catch(() => null);
    if (res) {
      budget -= res.bytes;
      await dropMediaJob('lines', it.messageId).catch(() => null);
    }
  }
}

/** Fallas que no se arreglan reintentando: tipo no permitido, más grande que el tope, el gateway no lo tiene. */
function permanentMediaError(err: unknown, withWire = false): boolean {
  // Lo que dijo el gateway: la misma clasificación que ve la pantalla (lib/wa-media-wire.ts). La sesión cerrada, un
  // pedido que tardó de más o un 400 sin motivo con clave no son definitivos: se reintenta al abrirlo.
  if (err instanceof ProviderError) return ['gone', 'too_big'].includes(mediaErrorKind(err, withWire));
  const code = (err as { code?: string })?.code;
  return code === 'file_type_not_allowed';
}

/** La referencia para bajar el archivo de un mensaje guardado (con la clave de WhatsApp si se guardó). */
export function mediaRefFor(msg: MessageRow, providerChatId: string): MediaRef | null {
  if (!msg.provider_message_id) return null;
  const wire = openWire(parseJson<StoredMeta>(msg.meta ?? '', {}).mediaWire);
  return { providerMessageId: msg.provider_message_id, chatId: providerChatId, fromMe: msg.direction === 'out', ...(wire ? { wire } : {}) };
}

/** Lo que responde "bajar de nuevo": la URL (ya está), o por qué no (lib/wa-media-wire.ts, MediaFetchState). */
export type MediaRetryOutcome = { url: string } | { gone: true } | { offline: true } | { pending: true };

/**
 * "Bajar de nuevo" un archivo recibido que quedó sin archivo (o pendiente): lo
 * vuelve a pedir al gateway, que con la clave del archivo lo baja de WhatsApp
 * y, si el enlace venció, le pide al teléfono que lo vuelva a subir. `url`: ya
 * está; `gone`: WhatsApp ya no lo tiene; `offline`: la línea no está
 * conectada (se puede pedir al volver a vincularla); `pending`: falla
 * pasajera, queda para el próximo intento. Nunca deja el mensaje peor que
 * antes: sin conexión no se marca nada como perdido.
 */
export async function retryInboundMedia(number: NumberRow, msg: MessageRow, providerChatId: string): Promise<MediaRetryOutcome> {
  if (msg.media_url && !msg.media_url.startsWith('evo:')) return { url: mediaUrlFor(msg) };
  const ref = mediaRefFor(msg, providerChatId);
  if (!ref || !msg.media_type) return { gone: true };
  if (number.status !== 'connected') return { offline: true };
  await getDb()
    .prepare(
      "UPDATE groups_messages SET media_url = ?, meta = CASE WHEN json_valid(meta) THEN json_remove(meta, '$.mediaGone') ELSE meta END WHERE id = ? AND number_id = ? AND media_url = ''",
    )
    .run(`evo:${ref.providerMessageId}`, msg.id, number.id);
  try {
    const stored = await storeInboundMedia(number, msg.id, ref, { retry: true });
    // Al navegador, la ruta del mensaje (chequea el acceso al chat): el archivo guardado es 'internal'.
    if (stored) return { url: `/api/groups/media/${msg.id}` };
    const row = await getMessageRow(msg.user_id, msg.id);
    return row?.media_url && !row.media_url.startsWith('evo:') ? { url: mediaUrlFor(row) } : { pending: true };
  } catch (err) {
    const state = fetchStateOf(mediaErrorKind(err, !!ref.wire));
    return state === 'gone' ? { gone: true } : state === 'offline' ? { offline: true } : { pending: true };
  }
}

/**
 * Un mensaje repetido (el historial que WhatsApp vuelve a mandar al vincular la línea) que trae la clave del
 * archivo: si el guardado no la tenía, se completa. Nada más del mensaje se toca. Con la clave, un archivo que
 * había quedado "ya no está" se puede volver a pedir.
 */
export async function completeMediaWire(numberId: string, providerMessageId: string, wire: NonNullable<MediaRef['wire']>): Promise<void> {
  await getDb()
    .prepare(
      `UPDATE groups_messages SET meta = json_remove(json_set(CASE WHEN json_valid(meta) THEN meta ELSE '{}' END, '$.mediaWire', json(?)), '$.mediaGone')
       WHERE number_id = ? AND provider_message_id = ? AND media_type <> ''
         AND json_extract(CASE WHEN json_valid(meta) THEN meta ELSE '{}' END, '$.mediaWire') IS NULL`,
    )
    .run(JSON.stringify(sealWire(wire)), numberId, providerMessageId);
}

/**
 * Baja un archivo recibido por el gateway (Evolution) y lo guarda en nuestro
 * storage, como los adjuntos que se mandan. Respeta el tope de tamaño (y el
 * presupuesto que quede del webhook) y los tipos permitidos. Si la falla es
 * pasajera, el mensaje queda con "evo:<id>" y la ruta de media reintenta al
 * abrirlo; si es definitiva, queda sin archivo (con tipo y nombre) y no se
 * vuelve a pedir.
 */
export async function storeInboundMedia(
  number: NumberRow,
  messageId: string,
  ref: MediaRef,
  opts: { budget?: number; retry?: boolean } = {},
): Promise<{ url: string; bytes: number } | null> {
  let provider: GroupsProvider;
  try {
    provider = providerFor(number);
  } catch {
    return null;
  }
  if (!provider.fetchMedia) return null;
  const { saveUpload } = await import('./uploads');
  const max = Math.max(0, Math.min(MAX_INBOUND_MEDIA, opts.budget ?? MAX_INBOUND_MEDIA));
  // Definitiva: queda sin archivo. Si WhatsApp ya no lo tiene ("gone"), la pantalla lo dice así (y se puede volver a pedir).
  const markFailed = (gone: boolean) =>
    getDb()
      .prepare(
        gone
          ? "UPDATE groups_messages SET media_url = '', meta = json_set(CASE WHEN json_valid(meta) THEN meta ELSE '{}' END, '$.mediaGone', json('true')) WHERE id = ? AND number_id = ? AND media_url LIKE 'evo:%'"
          : "UPDATE groups_messages SET media_url = '' WHERE id = ? AND number_id = ? AND media_url LIKE 'evo:%'",
      )
      .run(messageId, number.id);
  try {
    let file;
    try {
      file = await provider.fetchMedia(ref, max);
    } catch (err) {
      // El gateway puede guardar el mensaje un instante después de avisarlo: un reintento corto.
      // Si ya esperó al teléfono (tardó de más), no se vuelve a esperar acá: queda para cuando se abra.
      if (!opts.retry || permanentMediaError(err, !!ref.wire) || (err instanceof ProviderError && (err.reason === 'timeout' || err.reason === 'offline'))) throw err;
      await new Promise((r) => setTimeout(r, 2000));
      file = await provider.fetchMedia(ref, max);
    }
    const mimetype = file.mimetype.split(';')[0].trim() || 'application/octet-stream';
    const filename = file.filename || `whatsapp-${ref.providerMessageId.slice(0, 24)}`;
    // 'internal': se ve solo por /api/groups/media/<mensaje>, con el acceso al chat. Cualquier tipo (un ".gs", un
    // ".exe"), como WhatsApp: lo que no es de la lista queda como application/octet-stream y solo se baja.
    const url = await saveUpload('chat', filename, mimetype, file.data, { workspaceId: number.user_id, userId: null, app: 'groups', access: 'internal', anyType: true });
    const r = await getDb()
      .prepare("UPDATE groups_messages SET media_url = ?, media_type = CASE WHEN media_type = '' THEN ? ELSE media_type END WHERE id = ? AND number_id = ? AND media_url LIKE 'evo:%'")
      .run(url, mimetype, messageId, number.id);
    if (r.changes === 0) {
      // Otro pedido lo guardó primero: el archivo de más se borra.
      const { deleteUploads } = await import('./uploads');
      await deleteUploads([url]);
      return null;
    }
    await completeMediaInfo(messageId, file.data, mimetype).catch(() => null);
    return { url, bytes: file.data.length };
  } catch (err) {
    // Más grande que lo que quedaba del presupuesto del webhook (no del tope): queda para cuando se abra.
    const overBudget = err instanceof ProviderError && err.httpStatus === 413 && max < MAX_INBOUND_MEDIA;
    // Lo que dijo el gateway con la línea desvinculada no es definitivo (no puede pedirle nada al teléfono). Lo que
    // no depende del gateway (un tipo de archivo que no se guarda) sí.
    const fromGateway = err instanceof ProviderError;
    const kind = logMediaFailure('lines', err, !!ref.wire, !fromGateway || number.status === 'connected');
    // Sin conexión o pasajera: queda pendiente (se reintenta). Solo lo definitivo deja el mensaje sin archivo.
    if (permanentMediaError(err, !!ref.wire) && !overBudget && kind !== 'offline') await markFailed(kind === 'gone');
    throw err;
  }
}

/** Con el archivo ya bajado: tamaño real, mimetype y medidas de la imagen si el webhook no las traía. */
async function completeMediaInfo(messageId: string, data: Buffer, mimetype: string): Promise<void> {
  const db = getDb();
  const row = (await db.prepare('SELECT meta, media_type FROM groups_messages WHERE id = ?').get(messageId)) as { meta: string; media_type: string } | undefined;
  if (!row) return;
  const meta = parseJson<StoredMeta>(row.meta, {});
  const info: MediaInfo = { kind: kindFromMime(row.media_type || mimetype), ...(meta.media ?? {}) };
  info.size = data.length;
  info.mimetype ??= mimetype;
  if ((info.kind === 'image' || info.kind === 'sticker') && !(info.width && info.height)) {
    const dims = imageSize(data);
    if (dims && dims.width > 0 && dims.height > 0) Object.assign(info, dims);
  }
  await db.prepare('UPDATE groups_messages SET meta = ? WHERE id = ?').run(JSON.stringify({ ...meta, media: compactInfo(info) }), messageId);
}

export interface IngestResult {
  messages: number;
  duplicates: number;
  ignored: number;
  /** Mensajes que no se pudieron guardar (un error, no un repetido): el webhook responde 500 y el proveedor reintenta. */
  failed?: number;
}

export async function ingestEvents(number: NumberRow, events: InboundEvent[], opts: { history?: boolean } = {}): Promise<IngestResult> {
  // Historial (messages.set al vincular, o la importación): se guarda sin avisos, reglas ni SLA.
  if (opts.history || events.some((e) => e.type === 'message' && e.history)) {
    const { ingestHistory } = await import('./groups-import');
    const live = opts.history ? [] : events.filter((e) => !(e.type === 'message' && e.history));
    const past = opts.history ? events : events.filter((e) => e.type === 'message' && e.history);
    const h = await ingestHistory(number, past);
    // El historial que se pidió por un mensaje que faltaba (lib/wa-history-gaps.ts): si lo trajo, el hueco se cierra.
    if (h.messages > 0) await import('./wa-history-gaps').then((g) => g.resolveGaps('lines', { accountId: number.id })).catch(() => 0);
    if (live.length === 0) return h;
    const r = await ingestEvents(number, live);
    // Solo lo en vivo puede pedir un reintento: el historial nunca (un mensaje roto del historial no hace que el
    // proveedor reenvíe la tanda entera una y otra vez).
    return { messages: h.messages + r.messages, duplicates: h.duplicates + r.duplicates, ignored: h.ignored + r.ignored, ...(r.failed ? { failed: r.failed } : {}) };
  }
  const res: IngestResult = { messages: 0, duplicates: 0, ignored: 0 };
  const ws = number.user_id;
  const later: Array<{ messageId: string; ref: MediaRef }> = [];
  // Lo que sigue a guardar un mensaje (miembros del grupo, asignación, avisos, eventos, agente) corre después de
  // responder el webhook, en orden: el mensaje ya está guardado y a la vista, y el que sigue no espera.
  const post: Array<() => Promise<unknown>> = [];
  // Los ajustes del workspace llegan con el primer mensaje de la tanda (en la misma ida a la base).
  let settings: GroupsSettings | null = null;
  const batchSettings = async () => (settings ??= await getSettings(ws));
  // Lo que llega con el id de la línea y no es del chat con uno mismo (Meta AI, un lid con el teléfono propio) va a su chat.
  const slice = routeSelfChat(events.slice(0, 200), number.phone);
  // La libreta del número (nombres de perfil, lid ↔ teléfono). Si la tanda trae a alguien solo con su lid, primero:
  // así sale con teléfono. Si no, la libreta no cambia cómo se guarda nada y se aprende mientras se guarda el mensaje.
  let batch = slice;
  let learning: Promise<unknown> | null = null;
  if (slice.some(needsBookFirst)) batch = await learnLinesEvents(number, slice);
  else learning = learnLinesEvents(number, slice).catch(() => null);
  // Un chat 1:1 que llegó por lid y cuyo teléfono ya se conoce va al chat del teléfono (no abre otro).
  batch = await resolveLidChats({ app: 'lines', accountId: number.id }, batch).catch(() => batch);
  // Sin par en la libreta: un mensaje por lid que ya está en el chat de un teléfono (el eco de lo que mandé) va a ese
  // chat, y no abre uno vacío por lid (lib/wa-dedupe-run.ts).
  {
    const resolved = batch;
    const { routeLidByKnownMessages } = await import('./wa-dedupe-run');
    batch = await routeLidByKnownMessages('lines', { app: 'lines', accountId: number.id, userId: number.user_id }, batch).catch(() => resolved);
  }
  // Mensajes repetidos que querían entrar a otro chat (uno por lid y otro por teléfono): la misma persona.
  const dups: Array<{ key: string; chatId: string; jid: string; dm: boolean }> = [];
  for (const ev of batch) {
    // El mensaje ya quedó guardado: lo que falle después se loguea, no pide reintento (el reintento no lo rehace).
    let saved = false;
    try {
      if (ev.type === 'message') {
        const isGroup = ev.isGroup || isGroupJid(ev.chatId);
        // El chat de Meta AI ("@bot") trae su nombre también en lo propio (lib/wa-self-chat.ts).
        let dmName = isGroup ? ev.chatName : ev.fromMe ? (isBotJid(ev.chatId) ? ev.chatName : undefined) : ev.senderName || ev.chatName;
        // 1:1 con id "@lid" y sin nombre de perfil: un nombre legible en el idioma del workspace (nunca el lid).
        if (!isGroup && !dmName && isLidJid(ev.chatId)) dmName = await lidChatName(ws);
        const at = ev.timestamp && Number.isFinite(Date.parse(ev.timestamp)) ? new Date(ev.timestamp).toISOString() : nowIso();
        const meta = inboundMeta(ev);
        // Un evento sin texto (el proveedor falso): su nombre, como lo arma el puente (lib/wa-event.ts).
        const body = ev.body || String((meta?.waEvent as { name?: string } | undefined)?.name ?? '');
        const media = ev.media && (ev.media.type || ev.media.url) ? ev.media : null;
        const chatInput: ChatInput = { providerChatId: ev.chatId, kind: isGroup ? 'group' : 'dm', name: dmName, phone: isGroup ? '' : phoneDigits(ev.chatId) };
        // Una sola ida a la base: el chat, el mensaje y el chat al tope de la lista (lo que avisa a las pantallas).
        // También dice si quien escribe es interno (lib/internal-contacts.ts).
        const stored = await saveInbound(
          number,
          chatInput,
          {
            ws,
            numberId: number.id,
            providerMessageId: ev.providerMessageId,
            direction: ev.fromMe ? 'out' : 'in',
            senderPhone: ev.senderPhone,
            senderName: ev.senderName,
            authorKind: ev.fromMe ? 'phone' : 'person',
            body,
            media,
            replyToProviderId: ev.replyToProviderId || undefined,
            status: ev.fromMe ? (ev.status ?? 'sent') : 'received',
            createdAt: at,
            forwarded: ev.forwarded,
            meta,
            poll: ev.poll && ev.poll.options.length >= 2 ? ev.poll : null,
            // Mensaje temporal: desaparece a la hora que dice WhatsApp (lib/wa-ephemeral.ts).
            expiresAt: expiryAt(at, ev.expiresIn) ?? null,
          },
          // Una encuesta que llega de WhatsApp: "📊 Pregunta", como la que se manda desde Lines (antes quedaba vacía).
          ev.poll && ev.poll.options.length >= 2 ? pollPreview(ev.poll) : previewOf(body.slice(0, 8000), media?.type ?? '', (media?.name ?? '').slice(0, 200), meta ?? {}),
          settings === null,
          // Quien escribe con su lid (en un grupo, o el chat 1:1 que llegó como "@lid").
          ev.fromMe ? '' : isGroup ? (ev.senderLid ?? '') : (lidOf(ev.chatId) ?? ev.chatLid ?? ev.senderLid ?? ''),
        );
        const fromInternal = !ev.fromMe && stored.internal;
        saved = true;
        settings ??= stored.settings;
        const row = stored.row;
        // Quien tenga el chat abierto en esta instancia se entera ya (lib/wa-live.ts).
        if (row) pokeLive('lines', ws);
        if (!row) {
          res.duplicates++;
          if (ev.media?.fetchRef?.wire) await completeMediaWire(number.id, ev.providerMessageId, ev.media.fetchRef.wire).catch(logAfterError);
          if (!isGroup) dups.push({ key: ev.providerMessageId, chatId: stored.chat.id, jid: stored.chat.provider_chat_id, dm: true });
          // Repetido (un reintento del proveedor): lo de antes de responder se vuelve a aplicar, porque todo es
          // idempotente; lo de después (asignación, avisos) ya corrió la primera vez.
          await finishChat(number, stored.chat, chatInput, false).catch(logAfterError);
          continue;
        }
        res.messages++;
        // "Mantener archivado": WhatsApp lo saca de Archivados en el teléfono con este mensaje; se vuelve a archivar
        // (una vez por chat cada 20 s, después de responder; lib/wa-archive-sync.ts). Nunca falla.
        if (stored.chat.keep_archived === 1 && stored.chat.archived_at) await reArchiveKept('lines', stored.chat.id);
        const chat = await finishChat(number, stored.chat, chatInput, stored.created).catch((err) => {
          logAfterError(err);
          return stored.chat;
        });
        // Archivo que el gateway baja aparte (Evolution): se guarda después de responder el webhook.
        if (ev.media?.fetchRef && row.media_url.startsWith('evo:')) {
          const ref = ev.media.fetchRef;
          later.push({ messageId: row.id, ref });
        }
        // La imagen grande de la vista previa del link (Maps, notas): se baja una vez, después de responder.
        if (ev.link?.hq) {
          const hq = ev.link.hq;
          post.push(async () => {
            if (await storeLinkHq('groups_messages', row.id, hq)) pokeLive('lines', ws);
          });
        }
        // Lo de antes de responder. Si algo de esto falla, el mensaje ya está guardado: se loguea y se sigue.
        let internal = false;
        await (async () => {
          if (!ev.fromMe) {
            const st = await batchSettings();
            // Alguien interno (del equipo o de la empresa; lib/internal-contacts.ts) escribe como el equipo: su mensaje
            // cuenta como respuesta (el chat deja de esperar y los tickets abiertos toman su primera respuesta), y no
            // abre tickets ni pasa por el modo "preguntas".
            internal = fromInternal;
            if (internal) await markAnswered(chat.id, at, { fromWebhook: true });
            // Modo "preguntas": el chat espera recién cuando la AI dice que el mensaje pide respuesta (lib/groups-flag.ts).
            else if (st.flagMode === 'questions') {
              await getDb().prepare('UPDATE groups_chats SET awaiting_since = NULL WHERE id = ? AND awaiting_since = ?').run(chat.id, at);
            }
            // Archivado: vuelve a la lista con un mensaje nuevo, salvo que el workspace pida mantenerlos archivados (o el
            // chat tenga "Mantener archivado": el trigger de la base lo deja como estaba). Lo interno no lo saca.
            if (chat.archived_at && !st.keepArchived && !internal) await getDb().prepare('UPDATE groups_chats SET archived_at = NULL WHERE id = ?').run(chat.id);
            // Ticket por palabra clave: antes de responder.
            if (!internal && matchKeyword(st.ticketKeywords, row.body)) {
              const { createTicket } = await import('./groups-tickets');
              await createTicket(ws, null, { chatId: chat.id, messageId: row.id, source: 'keyword' });
            }
          } else {
            // Respondido desde el teléfono (o desde otra app con el mismo número): el chat deja de esperar. Antes de
            // responder, por lo mismo.
            await markAnswered(chat.id, at, { fromWebhook: true });
          }
        })().catch(logAfterError);
        post.push(async () => {
          // Grupo que no conocíamos: se traen sus miembros una vez (best effort). Como mucho una vez cada
          // MEMBERS_RETRY_SEC por chat: si WhatsApp no los da (límite, grupo con solo lids), el conteo sigue en 0
          // y sin este tope se pedían en cada mensaje del grupo (cientos de groupMetadata, 429 de WhatsApp).
          if (chat.kind === 'group' && chat.member_count === 0 && PROVIDER_CAPS[number.provider].groups) {
            if (await membersFetchAllowed(chat.id)) await syncMembers(ws, chat.id).catch(() => null);
          }
          // Grupo sin asunto (llegó del historial o sin el nombre): se pide a WhatsApp ya, como en Inbox, en vez de
          // esperar al repaso de contactos. Una vez cada MEMBERS_RETRY_SEC por chat, como los miembros.
          if (chat.kind === 'group' && !chat.name) await fillGroupSubject(number, chat.id, chat.provider_chat_id).catch(() => null);
          // Quien escribe en un grupo es miembro: se guarda (o completa) su nombre de perfil.
          if (chat.kind === 'group' && !ev.fromMe && ev.senderPhone) {
            const r = await getDb()
              .prepare(
                `INSERT INTO groups_members (chat_id, phone, name, role, created_at) VALUES (?, ?, ?, 'member', ?)
               ON CONFLICT(chat_id, phone) DO UPDATE SET name = excluded.name WHERE excluded.name != '' AND groups_members.name != excluded.name`,
              )
              .run(chat.id, phoneDigits(ev.senderPhone), (ev.senderName ?? '').slice(0, 120), at);
            if (r.changes > 0) await refreshMemberCount(chat.id);
          }
          if (ev.fromMe) {
            await emitEventSoon(ws, 'groups.message.sent', {
              message: { id: row.id, body: row.body, authorId: null, authorKind: 'phone', status: row.status, createdAt: at },
              chat: chatEventInfo(chat),
              ...sentOriginFields({ via: 'phone' }),
            });
            return;
          }
          await afterInbound(ws, chat, row, await batchSettings(), true, internal);
        });
      } else if (ev.type === 'reaction') {
        const msg = (await getDb()
          .prepare('SELECT * FROM groups_messages WHERE number_id = ? AND provider_message_id = ?')
          .get(number.id, ev.targetProviderMessageId)) as MessageRow | undefined;
        if (!msg) {
          res.ignored++;
          continue;
        }
        // Una reacción más vieja que la que ya está (un reintento que llega tarde) no la pisa.
        if (!(await applyReaction(msg, { emoji: ev.emoji, by: ev.fromMe ? 'phone' : ev.senderPhone, fromMe: ev.fromMe, ...(ev.at ? { at: ev.at } : {}) }))) {
          res.ignored++;
          continue;
        }
        await recordLastReaction(msg, { emoji: ev.emoji, by: ev.fromMe ? 'me' : ev.senderPhone || ev.senderName || '?', name: ev.fromMe ? '' : ev.senderName ?? '', at: ev.at || new Date().toISOString() });
        // Una reacción nueva, cambiada o sacada (applyReaction ya descartó el eco y los reintentos). La propia que
        // llega acá salió del teléfono.
        {
          const chat = await getChatRow(ws, msg.chat_id);
          const reaction = { emoji: ev.emoji, fromMe: ev.fromMe, by: ev.fromMe ? null : ev.senderPhone || null, byName: ev.fromMe ? null : ev.senderName || null, at: ev.at || new Date().toISOString() };
          if (chat) {
            await emitEventSoon(
              ws,
              ev.fromMe ? 'groups.reaction.sent' : 'groups.reaction.received',
              reactionEvent(msg, chat, reaction, ev.fromMe ? { authorId: null, ...sentOriginFields({ via: 'phone' }) } : {}),
            );
          }
        }
        if (ev.emoji) await maybeTicketFromReaction(ws, msg, ev.emoji, null);
      } else if (ev.type === 'poll_vote') {
        // Un voto por persona (el último reemplaza al anterior); el de la línea, también el eco de uno mandado desde
        // la app, va como el voto propio y no cuenta dos veces (lib/groups-poll-votes.ts). El mismo voto otra vez
        // (un reintento del proveedor) no cambia nada ni vuelve a avisar.
        const { ingestLinesVote } = await import('./groups-poll-votes');
        const out = await ingestLinesVote(number, ev);
        if (out === 'ignored') res.ignored++;
        else if (out === 'duplicate') res.duplicates++;
      } else if (ev.type === 'event_response') {
        // Quién va a un evento: una respuesta por persona, guardada como un voto (lib/wa-event-rsvps.ts).
        const { ingestLinesEventResponse } = await import('./groups-poll-votes');
        // Si el evento todavía no llegó, la respuesta espera (lib/wa-event-waiting.ts) y entra con él.
        const out = await ingestLinesEventResponse(number, ev);
        if (out === 'ignored' || out === 'waiting') res.ignored++;
        else if (out === 'duplicate') res.duplicates++;
      } else if (ev.type === 'event_edit') {
        // Un evento cambiado o cancelado en el teléfono: la tarjeta pasa a ser el evento de ahora (lib/wa-event-edit.ts).
        const { applyLinesEventEdit } = await import('./wa-event-edit');
        const changed = await applyLinesEventEdit(number, ev);
        if (changed) await refreshChatPreview(changed);
        else res.ignored++;
      } else if (ev.type === 'status') {
        // Nunca vuelve atrás (read no pasa a delivered).
        const rank: Record<string, number> = { sent: 1, delivered: 2, read: 3, failed: 4 };
        const row = (await getDb()
          .prepare('SELECT id, status, direction, chat_id, created_at FROM groups_messages WHERE number_id = ? AND provider_message_id = ?')
          .get(number.id, ev.providerMessageId)) as { id: string; status: string; direction: string; chat_id: string; created_at: string } | undefined;
        if (row && row.direction === 'in') {
          // "Leído" de un mensaje recibido: lo leyeron en el teléfono. El chat queda leído hasta ahí (lib/wa-phone-read.ts).
          if (ev.status === 'read') {
            const { linesPhoneReadUpTo } = await import('./wa-phone-read');
            if (!(await linesPhoneReadUpTo(row.chat_id, row.created_at))) res.ignored++;
          }
        } else if (row && ackApplies(row.status, ev.status, rank)) {
          // La hora de cada estado queda en meta.ack (Info del mensaje de un 1:1, lib/groups-receipts.ts).
          await getDb()
            .prepare("UPDATE groups_messages SET status = ?, meta = json_set(CASE WHEN json_valid(meta) THEN meta ELSE '{}' END, '$.ack.' || ?, ?) WHERE id = ?")
            .run(ev.status, ev.status, nowIso(), row.id);
        }
        // Un audio escuchado (llega como 'read' después de "leído"): su hora, una sola vez.
        if (row && ev.played) {
          await getDb()
            .prepare(
              "UPDATE groups_messages SET meta = json_set(CASE WHEN json_valid(meta) THEN meta ELSE '{}' END, '$.ack.played', ?) WHERE id = ? AND json_extract(CASE WHEN json_valid(meta) THEN meta ELSE '{}' END, '$.ack.played') IS NULL",
            )
            .run(nowIso(), row.id);
        }
      } else if (ev.type === 'edit' || ev.type === 'revoke') {
        const msg = (await getDb()
          .prepare('SELECT id FROM groups_messages WHERE number_id = ? AND provider_message_id = ?')
          .get(number.id, ev.providerMessageId)) as { id: string } | undefined;
        if (!msg) {
          res.ignored++;
          continue;
        }
        if (ev.type === 'edit') {
          // Con la hora de la edición: una más vieja que la que ya está (un reintento que llega tarde) no la pisa.
          const when = ev.at && Number.isFinite(Date.parse(ev.at)) ? new Date(ev.at).toISOString() : nowIso();
          const r = await getDb()
            .prepare(`UPDATE groups_messages SET edit_history = ${appendEditHistorySql('COALESCE(edited_at, created_at)')}, body = ?, edited_at = ? WHERE id = ? AND (edited_at IS NULL OR edited_at <= ?) AND body IS NOT ?`)
            .run(ev.body.slice(0, 8000), when, msg.id, when, ev.body.slice(0, 8000));
          if (r.changes === 0) {
            res.ignored++;
            continue;
          }
        } else {
          await getDb().prepare('UPDATE groups_messages SET deleted_at = COALESCE(deleted_at, ?), pinned_at = NULL WHERE id = ?').run(nowIso(), msg.id);
        }
        await refreshChatPreview(msg.id);
      } else if (ev.type === 'pin') {
        // Fijado o desfijado en WhatsApp (el teléfono o alguien del chat): lo mismo en Lines.
        const { ingestPin } = await import('./groups-inbox');
        if (!(await ingestPin(number, ev))) res.ignored++;
        else {
          // Y el aviso en el chat, como en WhatsApp: "Ana fijó un mensaje".
          const { linesNotice, pinNotice } = await import('./wa-group-system');
          const n = pinNotice(ev);
          if (n) await linesNotice(number, n).catch((err: unknown) => console.error('[groups] aviso de pin', err instanceof Error ? err.name : 'error'));
        }
      } else if (ev.type === 'notice') {
        // Un mensaje de sistema de WhatsApp (código de seguridad, mensajes temporales, link de invitación…): lib/wa-group-system.ts.
        const { linesNotice } = await import('./wa-group-system');
        if (!(await linesNotice(number, ev))) res.ignored++;
      } else if (ev.type === 'call') {
        const { ingestCall } = await import('./groups-inbox');
        await ingestCall(number, ev);
        res.messages++;
      } else if (ev.type === 'participants' || ev.type === 'group') {
        // El aviso en el chat ("Ana te agregó", "Beto salió") y, si me agregaron a un grupo nuevo, el chat (lib/wa-group-system.ts).
        const { linesGroupEvent } = await import('./wa-group-system');
        await linesGroupEvent(number, ev).catch((err: unknown) => console.error('[groups] aviso del grupo', err instanceof Error ? err.name : 'error'));
        if (ev.type === 'group') continue;
        const chat = (await getDb()
          .prepare('SELECT * FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?')
          .get(number.id, ev.chatId)) as ChatRow | undefined;
        if (!chat) {
          res.ignored++;
          continue;
        }
        await applyMemberChange(chat.id, ev.action, ev.phones);
      } else if (ev.type === 'session') {
        await saveState(number, { status: ev.status, phone: ev.phone });
      } else if (ev.type === 'contact') {
        const { applyContact } = await import('./groups-import');
        await applyContact(number, ev);
      } else if (ev.type === 'archive') {
        if (!(await applyPhoneArchive(number, ev.chatId, ev.archived))) res.ignored++;
      } else if (ev.type === 'read') {
        // Marcado como leído o no leído en el teléfono (lib/wa-phone-read.ts). No crea chats.
        const chat = await findPhoneChat(number, ev.chatId);
        const { linesPhoneRead } = await import('./wa-phone-read');
        if (!chat || chat.hidden_at || !(await linesPhoneRead(chat.id, ev.read))) res.ignored++;
      } else if (ev.type === 'missing') {
        // WhatsApp entregó un mensaje que no se pudo descifrar: hueco en el chat y pedido de historial (lib/wa-history-gaps.ts).
        const chat = await findPhoneChat(number, ev.chatId);
        const { recordMissing } = await import('./wa-history-gaps');
        if (!chat || chat.hidden_at || (await recordMissing('lines', { chatId: chat.id, accountId: number.id, scopeId: ws }, ev)) !== 'recorded') res.ignored++;
      } else if (ev.type === 'presence') {
        // Solo los chats que ya existen: la presencia no crea chats. El mismo aviso repetido (WhatsApp lo manda cada
        // pocos segundos) no se reescribe hasta que su hora queda vieja (lib/wa-presence-write.ts).
        const state = ev.state === 'paused' || ev.state === 'unavailable' ? null : ev.state;
        const who = ev.who.slice(0, 30);
        const now = new Date();
        if (ev.state === 'unavailable' && !who) {
          // Un 1:1 que se fue: además guarda la hora para "últ. vez", como Inbox (lib/inbox/wa-meta.ts). El mismo aviso
          // repetido dentro del minuto no se reescribe.
          const at = now.toISOString();
          await getDb()
            .prepare(
              `UPDATE groups_chats SET presence = NULL, presence_who = '', presence_at = ?, last_seen_at = ?
               WHERE number_id = ? AND provider_chat_id = ? AND kind = 'dm' AND (presence IS NOT NULL OR last_seen_at IS NULL OR last_seen_at < ?)`,
            )
            .run(at, at, number.id, ev.chatId, presenceRefreshCutoff('unavailable', now));
          continue;
        }
        await getDb()
          .prepare(`UPDATE groups_chats SET presence = ?, presence_who = ?, presence_at = ? WHERE number_id = ? AND provider_chat_id = ? AND ${PRESENCE_CHANGED_SQL}`)
          .run(state, who, now.toISOString(), number.id, ev.chatId, state, who, presenceRefreshCutoff(state, now));
      }
    } catch (err) {
      res.ignored++;
      // Un mensaje que no se pudo guardar por algo pasajero (la base, la red): el webhook responde 500 y el proveedor
      // lo reintenta. Si es algo permanente (un evento con forma inesperada), reintentar no lo arregla: se loguea.
      if (ev.type === 'message' && !saved && transientError(err)) res.failed = (res.failed ?? 0) + 1;
      // eslint-disable-next-line no-console
      console.error('[groups] webhook event failed', ev.type, (err as Error)?.name ?? 'error');
    }
  }
  if (learning) await learning;
  // Respuestas a eventos que llegaron antes que su evento (lib/wa-event-waiting.ts): si la tanda guardó el evento, entran.
  // Solo si la tanda trajo un evento: el resto de los mensajes no paga ni una consulta más.
  if (res.messages > 0 && events.some((e) => e.type === 'message' && e.waEvent)) await import('./groups-poll-votes').then((m) => m.adoptWaitingLinesResponses(number)).catch(() => 0);
  // La misma persona con dos chats (lid y teléfono): se juntan cuando la tanda enseñó el par o trajo un mensaje
  // recibido que ya estaba en el otro (lib/wa-dedupe.ts). Nunca frena la tanda: corre después de responder.
  await runAfter(() => dedupeLinesBatch(number, batch, dups));
  // Estados, reacciones, ediciones, escribiendo: quien mira en esta instancia se entera ya.
  pokeLive('lines', ws);
  if (post.length) {
    await runAfter(async () => {
      for (const job of post) await job().catch(logAfterError);
      pokeLive('lines', ws);
    });
  }
  if (later.length) await runAfter(() => storeInboundBatch(number, later));
  return res;
}

/** Después de una tanda: juntar los chats por lid con el del teléfono que esta tanda dejó a la vista. */
export async function dedupeLinesBatch(
  number: Pick<NumberRow, 'id' | 'user_id'>,
  events: InboundEvent[],
  dups: Array<{ key: string; chatId: string; jid: string; dm: boolean }>,
): Promise<void> {
  const { contactsFromMessage, lidPhonePairs } = await import('./wa-contacts');
  const { linesTwinsFromDuplicates, mergeLidChats } = await import('./wa-dedupe-run');
  const items = events.flatMap((e) => (e.type === 'message' ? contactsFromMessage(e) : e.type === 'contact' && e.lid && e.phone ? [{ lid: e.lid, phone: e.phone }] : []));
  const lids = lidPhonePairs(items).map((p) => p.lid);
  const pairs = await linesTwinsFromDuplicates(number, dups).catch(() => []);
  if (lids.length || pairs.length) await mergeLidChats('lines', number.id, { lids, pairs });
}

/** ¿La tanda trae a alguien solo con su lid? Entonces la libreta va antes: el mensaje se guarda con el teléfono si ya se conoce. */
function needsBookFirst(ev: InboundEvent): boolean {
  if (ev.type !== 'message') return ev.type === 'contact' || ev.type === 'archive' || ev.type === 'read';
  const m = ev as { chatId: string; senderPhone?: string; senderLid?: string; chatLid?: string };
  return isLidJid(m.chatId) || Boolean(m.chatLid) || (Boolean(m.senderLid) && !m.senderPhone);
}

/**
 * Archivar o desarchivar desde el teléfono (WhatsApp avisa con el id del chat,
 * que puede ser su lid). Un chat que no existe no se crea; uno que ya está así
 * no se toca; el eco viejo de un pedido nuestro se ignora
 * (lib/wa-archive-sync.ts). Nunca manda nada de vuelta a WhatsApp.
 */
export async function applyPhoneArchive(number: Pick<NumberRow, 'id' | 'user_id'>, chatId: string, archived: boolean): Promise<boolean> {
  const db = getDb();
  const chat = await findPhoneChat(number, chatId);
  const { isArchiveEcho, isStaleUnarchive, keptUnarchiveCause, noteArchiveConfirmed, releaseKeptLater, traceArchive } = await import('./wa-archive-sync');
  if (chat?.hidden_at) return traceArchive('lines', chatId, archived, 'hidden');
  if (!chat) {
    // El chat todavía no está o vino por un lid sin teléfono conocido: se aplica cuando aparece (lib/wa-archive-pending.ts).
    await import('./wa-archive-pending').then((m) => m.rememberPhoneArchive('lines', number.id, chatId, archived)).catch(() => null);
    return traceArchive('lines', chatId, archived, 'not_found');
  }
  if (!!chat.archived_at === archived) {
    // El teléfono quedó igual que acá: si fue por un envío nuestro, quedó tomado (verifyArchivePushes no lo reintenta).
    await noteArchiveConfirmed('lines', chat.id, archived);
    return traceArchive('lines', chatId, archived, 'same');
  }
  if (await isStaleUnarchive('lines', number.id, archived)) return traceArchive('lines', chatId, archived, 'stale');
  // "Mantener archivado": el desarchivado que WhatsApp hace por un mensaje se ignora (lo re-archivamos); el que hizo la
  // persona en el teléfono apaga la marca, pasados unos segundos (lib/wa-archive-sync.ts, keptUnarchiveCause).
  if (!archived && chat.keep_archived === 1) {
    if ((await keptUnarchiveCause('lines', chat)) === 'message') return traceArchive('lines', chatId, archived, 'kept');
    if (await isArchiveEcho('lines', chat.id, archived)) return traceArchive('lines', chatId, archived, 'echo');
    await releaseKeptLater('lines', chat.id, () => pokeLive('lines', number.user_id));
    return traceArchive('lines', chatId, archived, 'deferred');
  }
  if (await isArchiveEcho('lines', chat.id, archived)) return traceArchive('lines', chatId, archived, 'echo');
  traceArchive('lines', chatId, archived, 'applied');
  const now = nowIso();
  await db
    .prepare(
      `UPDATE groups_chats SET archived_at = ?, pinned_at = CASE WHEN ? THEN NULL ELSE pinned_at END,
         snoozed_until = CASE WHEN ? THEN snoozed_until ELSE NULL END, snooze_archived = CASE WHEN ? THEN snooze_archived ELSE 0 END, updated_at = ? WHERE id = ?`,
    )
    // Desarchivarlo desde el teléfono cancela el pospuesto, como desarchivarlo acá.
    .run(archived ? now : null, archived ? 1 : 0, archived ? 1 : 0, archived ? 1 : 0, now, chat.id);
  return true;
}

/** El chat de un aviso de WhatsApp, que puede venir con el otro sufijo o con el lid (no crea nada). */
export async function findPhoneChat(number: Pick<NumberRow, 'id'>, chatId: string): Promise<ChatRow | undefined> {
  const db = getDb();
  const find = (jid: string) =>
    db.prepare('SELECT * FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?').get(number.id, jid) as Promise<ChatRow | undefined>;
  let chat = await find(chatId);
  // El mismo chat con el otro sufijo o id que conoce WhatsApp (teléfono ↔ lid).
  if (!chat && /@(s\.whatsapp\.net|c\.us)$/.test(chatId)) chat = await find(chatId.endsWith('@c.us') ? chatId.replace(/@c\.us$/, '@s.whatsapp.net') : chatId.replace(/@s\.whatsapp\.net$/, '@c.us'));
  if (!chat && isLidJid(chatId)) {
    const { phoneForLid } = await import('./wa-contacts');
    const phone = await phoneForLid({ app: 'lines', accountId: number.id }, lidDigits(chatId)).catch(() => '');
    if (phone) chat = (await find(`${phone}@s.whatsapp.net`)) ?? (await find(`${phone}@c.us`));
  }
  return chat;
}

/** Mensaje de cliente nuevo: ticket por palabra clave, eventos (Flow/webhooks) y agente. */
/** `internal`: lo mandó alguien interno (lib/internal-contacts.ts): sin ticket por palabra clave, modo "preguntas" ni agente por defecto. */
async function afterInbound(ws: string, chatRow: ChatRow, msg: MessageRow, known?: Awaited<ReturnType<typeof getSettings>>, ticketDone = false, internal = false): Promise<void> {
  let chat = chatRow;
  const settings = known ?? (await getSettings(ws));
  const keyword = !ticketDone && !internal && matchKeyword(settings.ticketKeywords, msg.body);
  if (keyword) {
    const { createTicket } = await import('./groups-tickets');
    await createTicket(ws, null, { chatId: chat.id, messageId: msg.id, source: 'keyword' }).catch(() => null);
  }
  const { autoAssignChat } = await import('./groups-inbox');
  await autoAssignChat(ws, chat.id).catch(() => null);
  // Silenciado: sin push (el chat igual se marca sin leer).
  const muted = Boolean(chat.muted_until && chat.muted_until > nowIso());
  if (chat.assigned_to && !muted) {
    const { notifyPerson } = await import('./groups-push');
    await notifyPerson(ws, chat.assigned_to, {
      chatId: chat.id,
      title: chatDisplayName(chat),
      // "@<dígitos>" → "@Nombre" también en el aviso.
      body:
        (msg.sender_name ? `${msg.sender_name}: ` : '') +
        (await import('./wa-contacts')
          .then((m) =>
            m.resolveTextMentions(
              'lines',
              [{ accountId: msg.number_id, text: previewOf(msg.body, msg.media_type, msg.media_name), mentions: parseJson<StoredMeta>(msg.meta ?? '', {}).mentions }],
              { someone: () => m.someoneWord(ws) },
            ),
          )
          .then((t) => t[0])
          .catch(() => previewOf(msg.body, msg.media_type, msg.media_name))),
    }).catch(() => null);
  }
  await emitEventSoon(ws, 'groups.message.received', {
    message: { id: msg.id, body: msg.body, senderPhone: msg.sender_phone, senderName: msg.sender_name, createdAt: msg.created_at },
    chat: { id: chat.id, kind: chat.kind, name: chatDisplayName(chat), crmCompanyId: chat.crm_company_id, crmContactId: chat.crm_contact_id },
  });
  if (settings.flagMode === 'questions' && !internal) {
    const flag = async () => {
      const { flagInbound } = await import('./groups-flag');
      await flagInbound(ws, chat.id, msg).catch(() => null);
    };
    try {
      const { after } = await import('next/server');
      after(flag);
    } catch {
      await flag();
    }
  }
  // Agente por defecto (Agents > Canales): toma los chats 1 a 1 sin agente ni persona asignada.
  if (!internal && !chat.agent_id && !chat.assigned_to && chat.kind !== 'group' && settings.defaultAgentId) {
    const agent = (await getDb().prepare('SELECT id FROM agents WHERE id = ? AND user_id = ? AND enabled = 1').get(settings.defaultAgentId, ws)) as { id: string } | undefined;
    if (agent) {
      await getDb().prepare('UPDATE groups_chats SET agent_id = ?, agent_conversation_id = NULL WHERE id = ? AND agent_id IS NULL').run(agent.id, chat.id);
      chat = { ...chat, agent_id: agent.id, agent_conversation_id: null };
    }
  }
  if (chat.agent_id && msg.body.trim()) {
    // El agente puede tardar (modelo, herramientas): contesta después de responderle al webhook.
    const job = async () => {
      const { replyWithAgent } = await import('./groups-agent');
      await replyWithAgent(ws, chat.id, msg.id).catch(() => null);
    };
    try {
      const { after } = await import('next/server');
      after(job);
    } catch {
      await job();
    }
  }
}

// ======================================================================
// Miembros y grupos
// ======================================================================

export interface MemberDto {
  phone: string;
  name: string;
  role: MemberRole;
  /** Foto de perfil guardada ('' si no tiene o todavía no se pidió; lib/wa-contact-pictures.ts). */
  picture?: string;
  /** Es el número de la línea (la cuenta conectada): "Vos" en la lista, y su rol dice si puede administrar el grupo. */
  me?: boolean;
  /** Es interno: del equipo o de la empresa (lib/internal-contacts.ts). Solo si lo es. */
  internal?: boolean;
  /**
   * El nombre es el de perfil (no está en la libreta del número ni se le puso nombre a su chat 1:1): WhatsApp lo
   * muestra con "~" adelante. Solo si lo es.
   */
  pushName?: true;
}

export async function listMembers(ws: string, chatId: string): Promise<MemberDto[]> {
  const rows = (await getDb()
    .prepare(
      // Sin nombre guardado en el grupo: el de la libreta del número (contactos y nombres de perfil de todos sus chats).
      // saved: el nombre agendado (la libreta del teléfono, o el que se le puso a su chat 1:1), que WhatsApp muestra
      // tal cual y antes que el de perfil (lib/wa-reactions.ts, reactorName).
      `SELECT m.phone, CASE WHEN m.name <> '' THEN m.name ELSE COALESCE((
           SELECT CASE WHEN w.saved_name <> '' THEN w.saved_name ELSE w.push_name END FROM wa_contacts w
           WHERE w.app = 'lines' AND w.account_id = c.number_id AND w.phone = m.phone LIMIT 1), '') END AS name, m.role,
         COALESCE((SELECT w.saved_name FROM wa_contacts w WHERE w.app = 'lines' AND w.account_id = c.number_id AND w.phone = m.phone AND w.saved_name <> '' LIMIT 1),
           (SELECT d.name FROM groups_chats d WHERE d.number_id = c.number_id AND d.user_id = c.user_id AND d.kind = 'dm' AND d.phone = m.phone
              AND d.name <> '' AND d.name <> d.phone LIMIT 1), '') AS saved,
         COALESCE((SELECT w.picture FROM wa_contacts w WHERE w.app = 'lines' AND w.account_id = c.number_id AND w.phone = m.phone LIMIT 1), '') AS picture,
         CASE WHEN n.phone IS NOT NULL AND n.phone <> '' AND n.phone = m.phone THEN 1 ELSE 0 END AS me
       FROM groups_members m JOIN groups_chats c ON c.id = m.chat_id LEFT JOIN groups_numbers n ON n.id = c.number_id
       WHERE m.chat_id = ? AND c.user_id = ? ORDER BY me DESC, CASE m.role WHEN 'superadmin' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, m.phone`,
    )
    .all(chatId, ws)) as Array<MemberDto & { me: number | boolean; saved: string }>;
  // Quién es interno (lib/internal-contacts.ts): "Interno" en la lista. La línea misma no (es "Vos").
  const internal = rows.length ? await loadInternalSet(ws) : EMPTY_INTERNAL_SET;
  return rows.map(({ me, saved, ...row }) => {
    if (me) return { ...row, me: true };
    const { name, pushName } = reactorName({ saved: [saved], push: [row.name] });
    const m: MemberDto = { ...row, name, ...(pushName ? { pushName: true as const } : {}) };
    return isInternalHandle(internal, m.phone) ? { ...m, internal: true } : m;
  });
}

/**
 * El rol del número de la línea en el grupo: 'member' quiere decir que
 * WhatsApp no le deja agregar, quitar ni cambiar admins. null si no se sabe
 * (no está en la lista guardada, o la línea no dio su teléfono): ahí decide WhatsApp.
 */
export async function selfGroupRole(ws: string, chatId: string): Promise<MemberRole | null> {
  const row = (await getDb()
    .prepare(
      `SELECT m.role FROM groups_chats c JOIN groups_numbers n ON n.id = c.number_id JOIN groups_members m ON m.chat_id = c.id AND m.phone = n.phone
       WHERE c.id = ? AND c.user_id = ? AND n.phone <> '' LIMIT 1`,
    )
    .get(chatId, ws)) as { role: MemberRole } | undefined;
  return row?.role ?? null;
}

export async function refreshMemberCount(chatId: string): Promise<void> {
  await getDb()
    .prepare('UPDATE groups_chats SET member_count = (SELECT COUNT(*) FROM groups_members WHERE chat_id = ?) WHERE id = ?')
    .run(chatId, chatId);
}

export async function applyMemberChange(chatId: string, action: ParticipantAction, phones: string[]): Promise<void> {
  const db = getDb();
  const now = nowIso();
  if ((action === 'add' || action === 'remove') && phones.length) {
    const chat = (await db.prepare('SELECT * FROM groups_chats WHERE id = ?').get(chatId)) as ChatRow | undefined;
    if (chat) {
      await emitEventSoon(chat.user_id, action === 'add' ? 'groups.member.joined' : 'groups.member.left', {
        phones: phones.map(phoneDigits).filter(Boolean),
        chat: chatEventInfo(chat),
      });
    }
  }
  for (const raw of phones) {
    const phone = phoneDigits(raw);
    if (!phone) continue;
    if (action === 'add') {
      await db.prepare('INSERT OR IGNORE INTO groups_members (chat_id, phone, role, created_at) VALUES (?, ?, ?, ?)').run(chatId, phone, 'member', now);
    } else if (action === 'remove') {
      await db.prepare('DELETE FROM groups_members WHERE chat_id = ? AND phone = ?').run(chatId, phone);
    } else {
      await db
        .prepare("UPDATE groups_members SET role = ? WHERE chat_id = ? AND phone = ? AND role != 'superadmin'")
        .run(action === 'promote' ? 'admin' : 'member', chatId, phone);
    }
  }
  await refreshMemberCount(chatId);
}

export async function groupContext(ws: string, chatId: string): Promise<{ chat: ChatRow; provider: GroupsProvider }> {
  const chat = await getChatRow(ws, chatId);
  if (!chat) throw new GroupsError('not_found', 404);
  if (chat.kind !== 'group') throw new GroupsError('not_a_group');
  const number = await getNumberRow(ws, chat.number_id);
  if (!number) throw new GroupsError('not_found', 404);
  const provider = providerFor(number);
  if (!provider.caps.groups) throw new GroupsError('groups_unsupported');
  return { chat, provider };
}

/** Cada cuánto, como mucho, se piden solos los miembros de un grupo que todavía no tiene ninguno. */
export const MEMBERS_RETRY_SEC = 6 * 3600;
/** Pausa entre pedidos de miembros de varios grupos seguidos. */
export const MEMBERS_GAP_MS = 400;

/** ¿Se pueden pedir ya los miembros de este chat sin que nadie lo pidiera? Cuenta el intento (compartido entre instancias). */
export async function membersFetchAllowed(chatId: string): Promise<boolean> {
  const { rateLimit } = await import('./rate-limit');
  return (await rateLimit(`groups-members:${chatId}`, 1, MEMBERS_RETRY_SEC)).ok;
}

/**
 * El asunto de un grupo que llegó sin él, desde WhatsApp. Solo completa un
 * nombre vacío (nunca pisa uno que llegó mientras tanto). Devuelve si lo puso.
 */
export async function fillGroupSubject(number: NumberRow, chatId: string, providerChatId: string): Promise<boolean> {
  const provider = providerFor(number);
  if (!provider.chatInfo) return false;
  // Solo un grupo sin nombre de esta línea (nunca un chat de otra línea o de otro workspace).
  const own = await getDb()
    .prepare("SELECT 1 FROM groups_chats WHERE id = ? AND number_id = ? AND provider_chat_id = ? AND kind = 'group' AND name = ''")
    .get(chatId, number.id, providerChatId);
  if (!own) return false;
  const { rateLimit } = await import('./rate-limit');
  if (!(await rateLimit(`groups-subject:${chatId}`, 1, MEMBERS_RETRY_SEC)).ok) return false;
  const info = await provider.chatInfo(providerChatId);
  const name = (info?.name ?? '').trim().slice(0, 200);
  if (!name) return false;
  const r = await getDb().prepare("UPDATE groups_chats SET name = ? WHERE id = ? AND number_id = ? AND name = ''").run(name, chatId, number.id);
  if (r.changes > 0) pokeLive('lines', number.user_id);
  return r.changes > 0;
}

/** Vuelve a leer los miembros desde WhatsApp. */
export async function syncMembers(ws: string, chatId: string): Promise<MemberDto[]> {
  const { chat, provider } = await groupContext(ws, chatId);
  let list;
  try {
    list = await provider.participants(chat.provider_chat_id);
  } catch (err) {
    throw new GroupsError(providerErrorCode(err), 502);
  }
  await storeMembers(chatId, list);
  // Quienes solo se ven por su lid (sin teléfono) no vienen en la lista: los dan los datos del grupo. No son miembros
  // por teléfono, pero se pueden mencionar (lib/wa-lid-members.ts).
  const info = provider.chatInfo ? await provider.chatInfo(chat.provider_chat_id).catch(() => null) : null;
  const { lidsFromParticipants, reportedLids } = await import('./wa-lid-members');
  // Sin datos del grupo (WAHA no los da), los que la lista de participantes trae solo con su lid.
  const lids = reportedLids(info) ?? (provider.chatInfo ? null : lidsFromParticipants(list));
  if (lids) await storeLidMembers(chatId, lids);
  // El lid de cada participante (y su nombre, si vino) va a la libreta: con eso las menciones "@<lid>" llevan nombre.
  if (list.some((p) => p.lid) || info?.lidParticipants?.some((p) => p.name)) {
    const { learnLinesChatInfo } = await import('./groups-wa-names');
    await learnLinesChatInfo({ id: chat.number_id, user_id: chat.user_id }, chat.provider_chat_id, {
      name: '',
      about: '',
      pictureUrl: '',
      participants: list,
      ...(info?.lidParticipants ? { lidParticipants: info.lidParticipants } : {}),
    }).catch(() => null);
  }
  return listMembers(ws, chatId);
}

/**
 * Reemplaza los participantes por lid de un grupo (los que WhatsApp da sin teléfono; lib/wa-lid-members.ts), en una
 * sola escritura: quien lee nunca ve la lista a medias.
 */
export async function storeLidMembers(chatId: string, lids: ReadonlyArray<string>): Promise<void> {
  const { cleanLids } = await import('./wa-lid-members');
  const list = cleanLids([...lids]);
  const now = nowIso();
  const stmts: BatchStatement[] = [{ sql: 'DELETE FROM groups_member_lids WHERE chat_id = ?', args: [chatId] }];
  for (let i = 0; i < list.length; i += 200) {
    const chunk = list.slice(i, i + 200);
    stmts.push({
      sql: `INSERT OR IGNORE INTO groups_member_lids (chat_id, lid, created_at) VALUES ${chunk.map(() => '(?, ?, ?)').join(', ')}`,
      args: chunk.flatMap((lid) => [chatId, lid, now]),
    });
  }
  await dbBatch(stmts);
}

/**
 * Los participantes de un grupo que solo se ven por su lid, con el nombre de la libreta de la línea (o '' si no
 * tiene), para mencionarlos (nunca su teléfono). Vacío si no es un grupo o si la línea no tiene grupos.
 */
export async function listLidMembers(ws: string, chatId: string): Promise<import('./wa-lid-members').LidMemberDto[]> {
  const db = getDb();
  const chat = (await db
    .prepare("SELECT c.number_id, COALESCE(n.phone, '') AS self, n.provider FROM groups_chats c LEFT JOIN groups_numbers n ON n.id = c.number_id WHERE c.id = ? AND c.user_id = ? AND c.kind = 'group'")
    .get(chatId, ws)) as { number_id: string; self: string; provider: ProviderKind | null } | undefined;
  if (!chat || !chat.provider || !PROVIDER_CAPS[chat.provider]?.groups) return [];
  const lids = ((await db.prepare('SELECT lid FROM groups_member_lids WHERE chat_id = ? LIMIT 2000').all(chatId)) as Array<{ lid: string }>).map((r) => r.lid);
  if (!lids.length) return [];
  const phones = new Set(((await db.prepare('SELECT phone FROM groups_members WHERE chat_id = ?').all(chatId)) as Array<{ phone: string }>).map((r) => r.phone));
  const { resolveLidMembers } = await import('./wa-lid-members');
  return resolveLidMembers({ app: 'lines', accountId: chat.number_id }, lids, { phones, selfPhone: chat.self });
}

/**
 * Reemplaza los miembros de un grupo por los que dio WhatsApp (sincronizar o
 * el repaso diario). Los nombres que ya conocíamos se conservan.
 */
export async function storeMembers(chatId: string, list: Array<{ phone: string; role: MemberRole; name?: string }>): Promise<void> {
  const db = getDb();
  const now = nowIso();
  // Los nombres que ya conocíamos (de sus mensajes) se conservan: WhatsApp no siempre los manda.
  const known = new Map(
    ((await db.prepare('SELECT phone, name FROM groups_members WHERE chat_id = ?').all(chatId)) as Array<{ phone: string; name: string }>).map((m) => [
      m.phone,
      m.name,
    ]),
  );
  await db.prepare('DELETE FROM groups_members WHERE chat_id = ?').run(chatId);
  // De a 200 filas por INSERT: un grupo de 1.000 miembros son 5 viajes a la base, no 1.000.
  const rows = list.slice(0, 2000).filter((p) => p.phone);
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    await db
      .prepare(`INSERT OR REPLACE INTO groups_members (chat_id, phone, name, role, created_at) VALUES ${chunk.map(() => '(?, ?, ?, ?, ?)').join(', ')}`)
      .run(...chunk.flatMap((p) => [chatId, p.phone, (p.name || known.get(p.phone) || '').slice(0, 120), p.role, now]));
  }
  await refreshMemberCount(chatId);
}

export interface BulkMemberResult {
  chatId: string;
  name: string;
  ok: boolean;
  error?: string;
  results: ParticipantResult[];
}

/** Agrega, quita, promueve o degrada los mismos teléfonos en varios grupos. */
export async function updateMembers(
  ws: string,
  chatIds: string[],
  action: ParticipantAction,
  rawPhones: string[],
): Promise<BulkMemberResult[]> {
  const phones = [...new Set(splitPhones(rawPhones).map(phoneDigits).filter((p) => isValidPhone(p)))].slice(0, 200);
  if (phones.length === 0) throw new GroupsError('invalid_phones');
  const ids = [...new Set(chatIds)].slice(0, 100);
  const out: BulkMemberResult[] = [];
  for (const chatId of ids) {
    try {
      const { chat, provider } = await groupContext(ws, chatId);
      const results = await provider.updateParticipants(chat.provider_chat_id, action, phones);
      await applyMemberChange(
        chatId,
        action,
        results.filter((r) => r.ok).map((r) => r.phone),
      );
      out.push({ chatId, name: chatDisplayName(chat), ok: true, results });
    } catch (err) {
      const chat = await getChatRow(ws, chatId);
      out.push({ chatId, name: chat ? chatDisplayName(chat) : chatId, ok: false, error: providerErrorCode(err), results: [] });
    }
  }
  return out;
}

export interface CreateGroupRow {
  name: string;
  phones: string[];
  description?: string;
  admins?: string[];
  labelIds?: string[];
  crmCompanyId?: string | null;
}

export interface CreateGroupResult {
  name: string;
  ok: boolean;
  chatId?: string;
  error?: string;
  /** Teléfonos que WhatsApp no dejó agregar (privacidad): reciben el link. */
  notAdded?: string[];
}

export const MAX_BULK_GROUPS = 50;

/** Crea uno o varios grupos desde un número (de a uno, en orden). */
export async function createGroups(ws: string, numberId: string, rows: CreateGroupRow[]): Promise<CreateGroupResult[]> {
  const number = await getNumberRow(ws, numberId);
  if (!number) throw new GroupsError('not_found', 404);
  const provider = providerFor(number);
  if (!provider.caps.groups) throw new GroupsError('groups_unsupported');
  if (rows.length === 0) throw new GroupsError('empty');
  if (rows.length > MAX_BULK_GROUPS) throw new GroupsError('too_many_groups');
  const out: CreateGroupResult[] = [];
  for (const r of rows) {
    const name = String(r.name ?? '').trim().slice(0, 100);
    if (!name) {
      out.push({ name: '', ok: false, error: 'invalid_name' });
      continue;
    }
    const phones = [...new Set(splitPhones(r.phones ?? []).map(phoneDigits).filter((p) => isValidPhone(p)))].slice(0, 1000);
    try {
      const info = await provider.createGroup(name, phones);
      const chat = await upsertChat(number, { providerChatId: info.id, kind: 'group', name });
      const db = getDb();
      const now = nowIso();
      await db.prepare('UPDATE groups_chats SET name = ?, last_message_at = COALESCE(last_message_at, ?) WHERE id = ?').run(name, now, chat.id);
      // Miembros reales desde WhatsApp (los que no se pudieron agregar no aparecen).
      let members: Array<{ phone: string; role: MemberRole }> = info.participants ?? [];
      try {
        // Quien viene solo por su lid (sin teléfono) no es una fila de miembros.
        if (!info.participants) members = (await provider.participants(info.id)).filter((m) => m.phone);
      } catch {
        members = phones.map((phone) => ({ phone, role: 'member' as const }));
      }
      for (const m of members) {
        await db
          .prepare('INSERT OR REPLACE INTO groups_members (chat_id, phone, role, created_at) VALUES (?, ?, ?, ?)')
          .run(chat.id, m.phone, m.role, now);
      }
      await refreshMemberCount(chat.id);
      const added = new Set(members.map((m) => m.phone));
      const notAdded = phones.filter((p) => !added.has(p));
      if (r.description?.trim()) {
        await provider.updateGroup(info.id, { description: r.description.trim().slice(0, 2000) }).catch(() => null);
        await db.prepare('UPDATE groups_chats SET description = ? WHERE id = ?').run(r.description.trim().slice(0, 2000), chat.id);
      }
      const admins = (r.admins ?? []).map(phoneDigits).filter((p) => added.has(p));
      if (admins.length) {
        const res = await provider.updateParticipants(info.id, 'promote', admins).catch(() => []);
        await applyMemberChange(chat.id, 'promote', res.filter((x) => x.ok).map((x) => x.phone));
      }
      if (r.labelIds?.length) await setChatLabels(ws, chat.id, r.labelIds);
      if (r.crmCompanyId) await updateChat(ws, chat.id, { crmCompanyId: r.crmCompanyId }).catch(() => null);
      // "Creaste el grupo «…»" como primera línea del chat y vista previa de la lista.
      const { linesOwnGroupEvent } = await import('./wa-group-system');
      await linesOwnGroupEvent(chat, { t: 'create', by: { p: 'me' }, subject: name }, now).catch(() => false);
      out.push({ name, ok: true, chatId: chat.id, notAdded });
    } catch (err) {
      out.push({ name, ok: false, error: providerErrorCode(err) });
    }
  }
  return out;
}

/**
 * CSV de grupos → filas. Columnas (con encabezado): name, participants
 * (teléfonos separados por espacio o ;), description, admins.
 */
export function parseGroupsCsv(rows: string[][]): { rows: CreateGroupRow[]; errors: Array<{ line: number; error: string }> } {
  const errors: Array<{ line: number; error: string }> = [];
  if (rows.length === 0) return { rows: [], errors: [{ line: 1, error: 'empty' }] };
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (names: string[]) => head.findIndex((h) => names.includes(h));
  const iName = col(['name', 'nombre', 'nome', 'group', 'grupo', 'subject']);
  const iPhones = col(['participants', 'members', 'phones', 'participantes', 'miembros', 'membros', 'telefonos', 'teléfonos', 'telefones']);
  const iDesc = col(['description', 'descripcion', 'descripción', 'descricao', 'descrição']);
  const iAdmins = col(['admins', 'administradores']);
  if (iName < 0) return { rows: [], errors: [{ line: 1, error: 'missing_name_column' }] };
  const out: CreateGroupRow[] = [];
  rows.slice(1).forEach((r, i) => {
    const name = (r[iName] ?? '').trim();
    if (!name && r.every((c) => !c.trim())) return;
    if (!name) {
      errors.push({ line: i + 2, error: 'invalid_name' });
      return;
    }
    const split = (v: string | undefined) =>
      String(v ?? '')
        .split(/[\s;,|]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    const phones = iPhones >= 0 ? split(r[iPhones]) : [];
    const bad = phones.filter((p) => !isValidPhone(p));
    if (bad.length) errors.push({ line: i + 2, error: `invalid_phone:${bad.slice(0, 3).join(' ')}` });
    out.push({
      name,
      phones: phones.filter((p) => isValidPhone(p)).map(phoneDigits),
      description: iDesc >= 0 ? (r[iDesc] ?? '').trim() : '',
      admins: iAdmins >= 0 ? split(r[iAdmins]).filter((p) => isValidPhone(p)).map(phoneDigits) : [],
    });
  });
  return { rows: out, errors };
}

export async function groupInviteLink(ws: string, chatId: string, revoke = false): Promise<string> {
  const { chat, provider } = await groupContext(ws, chatId);
  let link: string;
  try {
    link = await provider.inviteLink(chat.provider_chat_id, revoke);
  } catch (err) {
    throw new GroupsError(providerErrorCode(err), 502);
  }
  await getDb().prepare('UPDATE groups_chats SET invite_link = ?, updated_at = ? WHERE id = ?').run(link, nowIso(), chatId);
  return link;
}

/** Trae los grupos del número desde WhatsApp (y sus miembros, hasta 50 grupos). */
export async function syncGroups(ws: string, numberId: string): Promise<{ groups: number }> {
  const number = await getNumberRow(ws, numberId);
  if (!number) throw new GroupsError('not_found', 404);
  const provider = providerFor(number);
  if (!provider.caps.groups) return { groups: 0 };
  let list;
  try {
    list = await provider.listGroups();
  } catch (err) {
    throw new GroupsError(providerErrorCode(err), 502);
  }
  let n = 0;
  for (const g of list.slice(0, 1000)) {
    const chat = await upsertChat(number, { providerChatId: g.id, kind: 'group', name: g.name });
    if (g.name && g.name !== chat.name) await getDb().prepare('UPDATE groups_chats SET name = ? WHERE id = ?').run(g.name.slice(0, 200), chat.id);
    if (g.announce !== undefined || g.locked !== undefined) {
      await getDb()
        .prepare('UPDATE groups_chats SET announce = COALESCE(?, announce), locked = COALESCE(?, locked), left_at = NULL WHERE id = ?')
        .run(g.announce === undefined ? null : Number(g.announce), g.locked === undefined ? null : Number(g.locked), chat.id);
    }
    if (n < 50) {
      // Pausa entre grupos: 50 groupMetadata seguidos le ganan un 429 a la cuenta.
      if (n > 0) await new Promise((r) => setTimeout(r, MEMBERS_GAP_MS));
      await syncMembers(ws, chat.id).catch(() => null);
    }
    n++;
  }
  return { groups: n };
}

// ======================================================================
// Etiquetas
// ======================================================================

export const LABEL_COLORS = ['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'] as const;

/** Etiquetas del workspace. Con `viewer`, el conteo es solo de los chats que ve (lib/groups-access). */
export async function listLabels(ws: string, viewer?: GroupsViewer | null): Promise<Array<LabelDto & { count: number }>> {
  const access = chatAccessSql(viewer, 'c');
  const count = access
    ? `SELECT COUNT(*) FROM groups_chat_labels cl JOIN groups_chats c ON c.id = cl.chat_id WHERE cl.label_id = l.id AND ${access.sql}`
    : 'SELECT COUNT(*) FROM groups_chat_labels cl WHERE cl.label_id = l.id';
  return (await getDb()
    .prepare(`SELECT l.id, l.name, l.color, (${count}) AS count FROM groups_labels l WHERE l.user_id = ? ORDER BY l.name COLLATE NOCASE`)
    .all(...(access?.args ?? []), ws)) as Array<LabelDto & { count: number }>;
}

function cleanLabel(input: { name?: string; color?: string }): { name: string; color: string } {
  const name = String(input.name ?? '').trim().slice(0, 40);
  if (!name) throw new GroupsError('invalid_name');
  const color = (LABEL_COLORS as readonly string[]).includes(String(input.color)) ? String(input.color) : 'gray';
  return { name, color };
}

export async function createLabel(ws: string, input: { name?: string; color?: string }): Promise<LabelDto> {
  const { name, color } = cleanLabel(input);
  const id = newId();
  const r = await getDb()
    .prepare('INSERT OR IGNORE INTO groups_labels (id, user_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(id, ws, name, color, nowIso());
  if (r.changes === 0) throw new GroupsError('duplicate_label', 409);
  return { id, name, color };
}

export async function updateLabel(ws: string, id: string, input: { name?: string; color?: string }): Promise<LabelDto> {
  const { name, color } = cleanLabel(input);
  try {
    const r = await getDb().prepare('UPDATE groups_labels SET name = ?, color = ? WHERE id = ? AND user_id = ?').run(name, color, id, ws);
    if (r.changes === 0) throw new GroupsError('not_found', 404);
  } catch (err) {
    if (err instanceof GroupsError) throw err;
    throw new GroupsError('duplicate_label', 409);
  }
  return { id, name, color };
}

export async function deleteLabel(ws: string, id: string): Promise<boolean> {
  return (await getDb().prepare('DELETE FROM groups_labels WHERE id = ? AND user_id = ?').run(id, ws)).changes > 0;
}

export async function setChatLabels(ws: string, chatId: string, labelIds: string[]): Promise<void> {
  const db = getDb();
  const valid = (await db.prepare('SELECT id FROM groups_labels WHERE user_id = ?').all(ws)) as Array<{ id: string }>;
  const ok = new Set(valid.map((v) => v.id));
  const ids = [...new Set(labelIds)].filter((x) => ok.has(x)).slice(0, 20);
  await db.prepare('DELETE FROM groups_chat_labels WHERE chat_id = ?').run(chatId);
  for (const id of ids) await db.prepare('INSERT OR IGNORE INTO groups_chat_labels (chat_id, label_id) VALUES (?, ?)').run(chatId, id);
}

// ======================================================================
// Propiedades propias
// ======================================================================

export const PROPERTY_TYPES = ['text', 'number', 'select', 'multiselect', 'date', 'checkbox', 'url', 'file', 'cascade'] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];
export type PropertyScope = 'chat' | 'ticket';

/** Opción de un desplegable dependiente (hasta 3 niveles). */
export interface CascadeNode {
  label: string;
  children?: CascadeNode[];
}

export interface PropertyDef {
  id: string;
  key: string;
  label: string;
  type: PropertyType;
  /** Opciones de select y multiselección. */
  options: string[];
  /** Árbol del desplegable dependiente. */
  tree?: CascadeNode[];
  scope: PropertyScope;
  /** Tickets: obligatoria para resolver o cerrar. */
  required: boolean;
}

/** Valor de una propiedad de tipo archivo. */
export interface FileValue {
  url: string;
  name: string;
}

type PropertyDefRow = { id: string; key: string; label: string; type: PropertyType; options: string; scope: PropertyScope; required: number };

function toPropertyDef(r: PropertyDefRow): PropertyDef {
  const raw = parseJson<unknown>(r.options, []);
  const isTree = r.type === 'cascade';
  return {
    id: r.id,
    key: r.key,
    label: r.label,
    type: r.type,
    options: !isTree && Array.isArray(raw) ? raw.map(String) : [],
    ...(isTree ? { tree: cleanTree(raw) } : {}),
    scope: r.scope ?? 'chat',
    required: Boolean(r.required),
  };
}

export async function listPropertyDefs(ws: string, scope: PropertyScope = 'chat'): Promise<PropertyDef[]> {
  const rows = (await getDb()
    .prepare('SELECT id, key, label, type, options, scope, required FROM groups_property_defs WHERE user_id = ? AND scope = ? ORDER BY position, created_at')
    .all(ws, scope)) as PropertyDefRow[];
  return rows.map(toPropertyDef);
}

const MAX_TREE_NODES = 300;

/** Árbol de opciones → hasta 3 niveles, etiquetas únicas por nivel, sin vacías. */
export function cleanTree(raw: unknown, depth = 1, budget = { n: 0 }): CascadeNode[] {
  if (!Array.isArray(raw)) return [];
  const out: CascadeNode[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (budget.n >= MAX_TREE_NODES) break;
    const o = (typeof item === 'string' ? { label: item } : (item ?? {})) as { label?: unknown; children?: unknown };
    const label = String(o.label ?? '').trim().slice(0, 60);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    budget.n++;
    const children = depth < 3 ? cleanTree(o.children, depth + 1, budget) : [];
    out.push(children.length ? { label, children } : { label });
  }
  return out;
}

/**
 * Árbol escrito con sangría (dos espacios o un tab por nivel), una opción por
 * línea: "Argentina\n  Buenos Aires\n    CABA".
 */
export function parseTreeText(text: string): CascadeNode[] {
  const root: CascadeNode[] = [];
  const stack: CascadeNode[] = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const indent = (/^[\t ]*/.exec(line)?.[0] ?? '').replace(/\t/g, '  ').length;
    // Un nivel más que el padre como mucho (y nunca más de 3).
    const depth = Math.min(Math.floor(indent / 2), stack.length, 2);
    const node: CascadeNode = { label: line.trim().slice(0, 60) };
    stack.length = depth;
    const parent = stack[depth - 1];
    if (parent) (parent.children ??= []).push(node);
    else root.push(node);
    stack.push(node);
  }
  return cleanTree(root);
}

/** Árbol → texto con sangría (para editarlo). */
export function treeText(tree: CascadeNode[], depth = 0): string {
  return tree
    .map((n) => [`${'  '.repeat(depth)}${n.label}`, ...(n.children?.length ? [treeText(n.children, depth + 1)] : [])].join('\n'))
    .join('\n');
}

/** El camino elegido existe en el árbol (1 a 3 niveles, de la raíz hacia abajo). */
export function isTreePath(tree: CascadeNode[], path: string[]): boolean {
  let level: CascadeNode[] | undefined = tree;
  for (const step of path) {
    const hit: CascadeNode | undefined = level?.find((n) => n.label === step);
    if (!hit) return false;
    level = hit.children;
  }
  return path.length > 0;
}

function propertyKey(label: string): string {
  return (
    label
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 40) || `prop_${randomBytes(3).toString('hex')}`
  );
}

function cleanOptions(type: PropertyType, input: { options?: unknown; tree?: unknown }): { options: string[]; tree: CascadeNode[] } {
  if (type === 'cascade') {
    const tree = typeof input.tree === 'string' ? parseTreeText(input.tree) : cleanTree(input.tree);
    if (tree.length === 0) throw new GroupsError('missing_options');
    return { options: [], tree };
  }
  if (type !== 'select' && type !== 'multiselect') return { options: [], tree: [] };
  const list = Array.isArray(input.options) ? input.options : [];
  const options = [...new Set(list.map((o) => String(o).trim().slice(0, 60)).filter(Boolean))].slice(0, 100);
  if (options.length === 0) throw new GroupsError('missing_options');
  return { options, tree: [] };
}

export async function createPropertyDef(
  ws: string,
  input: { label?: string; type?: string; options?: unknown; tree?: unknown; scope?: string; required?: boolean },
): Promise<PropertyDef> {
  const label = String(input.label ?? '').trim().slice(0, 60);
  if (!label) throw new GroupsError('invalid_name');
  const type = PROPERTY_TYPES.find((t) => t === input.type) ?? 'text';
  const scope: PropertyScope = input.scope === 'ticket' ? 'ticket' : 'chat';
  const key = propertyKey(label);
  const { options, tree } = cleanOptions(type, input);
  const required = Boolean(input.required) && scope === 'ticket';
  const id = newId();
  const count = (await getDb().prepare('SELECT COUNT(*) AS c FROM groups_property_defs WHERE user_id = ? AND scope = ?').get(ws, scope)) as { c: number };
  if (Number(count.c) >= 100) throw new GroupsError('too_many_properties');
  const r = await getDb()
    .prepare(
      'INSERT OR IGNORE INTO groups_property_defs (id, user_id, scope, key, label, type, options, required, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(id, ws, scope, key, label, type, JSON.stringify(type === 'cascade' ? tree : options), required ? 1 : 0, Number(count.c), nowIso());
  if (r.changes === 0) throw new GroupsError('duplicate_property', 409);
  return { id, key, label, type, options, ...(type === 'cascade' ? { tree } : {}), scope, required };
}

/** Renombrar, cambiar opciones u obligatoria. La clave no cambia (la usan los valores y las variables). */
export async function updatePropertyDef(
  ws: string,
  id: string,
  input: { label?: string; options?: unknown; tree?: unknown; required?: boolean },
): Promise<PropertyDef> {
  const row = (await getDb()
    .prepare('SELECT id, key, label, type, options, scope, required FROM groups_property_defs WHERE id = ? AND user_id = ?')
    .get(id, ws)) as PropertyDefRow | undefined;
  if (!row) throw new GroupsError('not_found', 404);
  const label = input.label !== undefined ? String(input.label).trim().slice(0, 60) : row.label;
  if (!label) throw new GroupsError('invalid_name');
  let options = row.options;
  if (input.options !== undefined || input.tree !== undefined) {
    const o = cleanOptions(row.type, input);
    options = JSON.stringify(row.type === 'cascade' ? o.tree : o.options);
  }
  const required = input.required !== undefined ? (input.required && row.scope === 'ticket' ? 1 : 0) : row.required;
  await getDb().prepare('UPDATE groups_property_defs SET label = ?, options = ?, required = ? WHERE id = ? AND user_id = ?').run(label, options, required, id, ws);
  return toPropertyDef({ ...row, label, options, required });
}

export async function deletePropertyDef(ws: string, id: string): Promise<boolean> {
  return (await getDb().prepare('DELETE FROM groups_property_defs WHERE id = ? AND user_id = ?').run(id, ws)).changes > 0;
}

export type PropertyValue = string | number | string[] | FileValue;

function isSafeFileUrl(url: string): boolean {
  return /^\/uploads\/[\w./-]+$/.test(url) || /^https:\/\/[^\s]+$/.test(url);
}

/** Valores de propiedades → solo claves definidas y valores del tipo correcto. */
export async function cleanProperties(
  ws: string,
  input: Record<string, unknown>,
  scope: PropertyScope = 'chat',
): Promise<Record<string, PropertyValue>> {
  const defs = await listPropertyDefs(ws, scope);
  const out: Record<string, PropertyValue> = {};
  for (const d of defs) {
    const v = input[d.key];
    if (v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && v.length === 0)) continue;
    const bad = () => new GroupsError(`invalid_property:${d.key}`);
    switch (d.type) {
      case 'number': {
        const n = Number(v);
        if (!Number.isFinite(n)) throw bad();
        out[d.key] = n;
        break;
      }
      case 'select':
        if (!d.options.includes(String(v))) throw bad();
        out[d.key] = String(v);
        break;
      case 'multiselect': {
        const list = (Array.isArray(v) ? v : [v]).map(String);
        if (list.some((x) => !d.options.includes(x))) throw bad();
        out[d.key] = [...new Set(list)];
        break;
      }
      case 'cascade': {
        const path = (Array.isArray(v) ? v : String(v).split(' › ')).map(String).filter(Boolean).slice(0, 3);
        if (!isTreePath(d.tree ?? [], path)) throw bad();
        out[d.key] = path;
        break;
      }
      case 'date':
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw bad();
        out[d.key] = String(v);
        break;
      case 'checkbox':
        if (v === true || v === 'true' || v === 1 || v === '1') out[d.key] = 'true';
        break;
      case 'url': {
        const u = String(v).trim().slice(0, 500);
        if (!/^https?:\/\/[^\s]+$/.test(u)) throw bad();
        out[d.key] = u;
        break;
      }
      case 'file': {
        const f = (v ?? {}) as Partial<FileValue>;
        const url = String(f.url ?? '');
        if (!isSafeFileUrl(url)) throw bad();
        out[d.key] = { url: url.slice(0, 1000), name: String(f.name ?? 'file').slice(0, 200) };
        break;
      }
      default:
        out[d.key] = String(v).slice(0, 500);
    }
  }
  return out;
}


/** Campos obligatorios sin completar (tickets al resolver o cerrar). */
export function missingRequired(defs: PropertyDef[], values: Record<string, unknown>): string[] {
  return defs
    .filter((d) => {
      const v = values[d.key];
      return d.required && (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0));
    })
    .map((d) => d.key);
}

// ======================================================================
// Respuestas rápidas
// ======================================================================

export interface QuickReply {
  id: string;
  shortcut: string;
  body: string;
  /** Foto, video o documento que sale con el texto (como WhatsApp Business). Se baja por /api/groups/quick-replies/<id>/media. */
  media?: SavedMedia;
}

type QuickReplyRow = { id: string; shortcut: string; body: string; media_url: string; media_name: string; media_type: string; media_size: number };

function quickReplyDto(r: QuickReplyRow): QuickReply {
  const media = mediaOf(r);
  return { id: r.id, shortcut: r.shortcut, body: r.body, ...(media ? { media } : {}) };
}

export async function listQuickReplies(ws: string): Promise<QuickReply[]> {
  const rows = (await getDb()
    .prepare('SELECT id, shortcut, body, media_url, media_name, media_type, media_size FROM groups_quick_replies WHERE user_id = ? ORDER BY shortcut')
    .all(ws)) as unknown as QuickReplyRow[];
  return rows.map(quickReplyDto);
}

/** Con archivo el texto puede quedar vacío (sale solo el archivo, como en WhatsApp Business). */
function cleanQuickReply(input: { shortcut?: string; body?: string }, hasMedia = false): { shortcut: string; body: string } {
  const shortcut = String(input.shortcut ?? '')
    .trim()
    .replace(/^\//, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 30);
  const body = String(input.body ?? '').trim().slice(0, 4000);
  if (!shortcut) throw new GroupsError('invalid_shortcut');
  if (!body && !hasMedia) throw new GroupsError('empty_message');
  return { shortcut, body };
}

async function quickReplyRow(ws: string, id: string): Promise<QuickReplyRow | null> {
  return ((await getDb()
    .prepare('SELECT id, shortcut, body, media_url, media_name, media_type, media_size FROM groups_quick_replies WHERE id = ? AND user_id = ?')
    .get(id, ws)) ?? null) as QuickReplyRow | null;
}

/** `withMedia`: enseguida se le pone un archivo (el texto puede ir vacío). */
export async function createQuickReply(ws: string, input: { shortcut?: string; body?: string }, withMedia = false): Promise<QuickReply> {
  const { shortcut, body } = cleanQuickReply(input, withMedia);
  const id = newId();
  const r = await getDb()
    .prepare('INSERT OR IGNORE INTO groups_quick_replies (id, user_id, shortcut, body, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(id, ws, shortcut, body, nowIso());
  if (r.changes === 0) throw new GroupsError('duplicate_shortcut', 409);
  return { id, shortcut, body };
}

/** `media`: qué pasa enseguida con su archivo (para saber si el texto puede quedar vacío). */
export async function updateQuickReply(ws: string, id: string, input: { shortcut?: string; body?: string }, media: 'keep' | 'set' | 'remove' = 'keep'): Promise<QuickReply> {
  const before = await quickReplyRow(ws, id);
  if (!before) throw new GroupsError('not_found', 404);
  const { shortcut, body } = cleanQuickReply(input, media === 'set' || (media === 'keep' && !!before.media_url));
  try {
    const r = await getDb().prepare('UPDATE groups_quick_replies SET shortcut = ?, body = ? WHERE id = ? AND user_id = ?').run(shortcut, body, id, ws);
    if (r.changes === 0) throw new GroupsError('not_found', 404);
  } catch (err) {
    if (err instanceof GroupsError) throw err;
    throw new GroupsError('duplicate_shortcut', 409);
  }
  return quickReplyDto({ ...before, shortcut, body });
}

export async function deleteQuickReply(ws: string, id: string): Promise<boolean> {
  const before = await quickReplyRow(ws, id);
  const gone = (await getDb().prepare('DELETE FROM groups_quick_replies WHERE id = ? AND user_id = ?').run(id, ws)).changes > 0;
  if (gone && before?.media_url) await deleteOwnedUploads({ workspaceId: ws }, [before.media_url], { app: 'groups' }).catch(() => undefined);
  return gone;
}

/**
 * Pone (o cambia) el archivo de una respuesta rápida; el anterior se borra. Con `file` null lo saca (si el texto está
 * vacío, no: la respuesta quedaría sin nada).
 */
export async function setQuickReplyMedia(ws: string, id: string, file: File | null): Promise<QuickReply> {
  const before = await quickReplyRow(ws, id);
  if (!before) throw new GroupsError('not_found', 404);
  if (!file && !before.body.trim()) throw new GroupsError('empty_message');
  const stored = file ? await storeSavedMedia(file, { app: 'groups', access: 'workspace', workspaceId: ws }) : null;
  const r = await getDb()
    .prepare('UPDATE groups_quick_replies SET media_url = ?, media_name = ?, media_type = ?, media_size = ? WHERE id = ? AND user_id = ? AND media_url = ?')
    .run(stored?.url ?? '', stored?.name ?? '', stored?.type ?? '', stored?.size ?? 0, id, ws, before.media_url);
  if (r.changes === 0) {
    // Otro cambio entró antes: lo nuevo no queda colgado.
    if (stored) await deleteOwnedUploads({ workspaceId: ws }, [stored.url], { app: 'groups' }).catch(() => undefined);
    throw new GroupsError('conflict', 409);
  }
  if (before.media_url) await deleteOwnedUploads({ workspaceId: ws }, [before.media_url], { app: 'groups' }).catch(() => undefined);
  return quickReplyDto({ ...before, media_url: stored?.url ?? '', media_name: stored?.name ?? '', media_type: stored?.type ?? '', media_size: stored?.size ?? 0 });
}

/** La URL guardada del archivo de una respuesta rápida del workspace (la ruta lo sirve). */
export async function quickReplyMediaUrl(ws: string, id: string): Promise<string | null> {
  return (await quickReplyRow(ws, id))?.media_url || null;
}

// ======================================================================
// Ajustes
// ======================================================================

export async function getSettings(ws: string): Promise<GroupsSettings> {
  const row = (await getDb().prepare('SELECT data FROM groups_settings WHERE user_id = ?').get(ws)) as { data: string } | undefined;
  return row ? normalizeSettings(parseJson(row.data, {})) : { ...DEFAULT_SETTINGS };
}

export async function updateSettings(ws: string, patch: Partial<GroupsSettings>): Promise<GroupsSettings> {
  const next = normalizeSettings({ ...(await getSettings(ws)), ...patch });
  await getDb()
    .prepare(
      `INSERT INTO groups_settings (user_id, data, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    )
    .run(ws, JSON.stringify(next), nowIso());
  return next;
}

// ======================================================================
// Personas del workspace (asignar)
// ======================================================================

export interface GroupsPerson {
  id: string;
  name: string;
  email: string;
  /** Foto de la cuenta (la de Google); va en los audios que manda esa persona. */
  image?: string | null;
}

/**
 * La gente del workspace: el dueño y los miembros de todos sus teams (los
 * mismos que acepta isWorkspacePerson). Única fuente para el select de
 * asignar, el filtro, los nombres en las filas, las líneas de sistema y el
 * round-robin: no depende del team activo de quien mira.
 */
export async function listPeople(ws: string): Promise<GroupsPerson[]> {
  const db = getDb();
  const owner = (await db.prepare('SELECT id, name, email, image FROM users WHERE id = ?').get(ws)) as GroupsPerson | undefined;
  const rows = (await db
    .prepare(
      `SELECT DISTINCT u.id, u.name, u.email, u.image FROM team_members m JOIN teams t ON t.id = m.team_id JOIN users u ON u.id = m.user_id
       WHERE t.owner_id = ? AND m.role != 'guest' ORDER BY COALESCE(u.name, u.email)`,
    )
    .all(ws)) as GroupsPerson[];
  const people: GroupsPerson[] = owner ? [{ ...owner, name: owner.name ?? '' }] : [];
  for (const r of rows) if (!people.some((p) => p.id === r.id)) people.push({ ...r, name: r.name ?? '' });
  return people;
}

// ======================================================================
// CRM: chats vinculados a un registro
// ======================================================================

export interface CrmChatSummary {
  chat: ChatDto;
  messages: MessageDto[];
  openTickets: number;
}

/** Chats vinculados a un contacto o empresa, con sus últimos mensajes (timeline del registro). */
export async function chatsForCrmRecord(
  ws: string,
  kind: 'contact' | 'company',
  recordId: string,
  messagesPerChat = 5,
  viewer?: GroupsViewer,
): Promise<CrmChatSummary[]> {
  const col = kind === 'contact' ? 'crm_contact_id' : 'crm_company_id';
  const access = chatAccessSql(viewer, 'c');
  const rows = (await getDb()
    .prepare(`SELECT c.* FROM groups_chats c WHERE c.user_id = ? AND c.${col} = ?${access ? ` AND ${access.sql}` : ''} ORDER BY COALESCE(c.last_message_at, c.created_at) DESC LIMIT 10`)
    .all(ws, recordId, ...(access?.args ?? []))
    .catch(() => [])) as ChatRow[];
  const labels = await labelsFor(rows.map((r) => r.id));
  const out: CrmChatSummary[] = [];
  for (const r of rows) {
    const msgs = (await getDb()
      .prepare(
        "SELECT * FROM groups_messages WHERE chat_id = ? AND direction IN ('in', 'out') ORDER BY created_at DESC, rowid DESC LIMIT ?",
      )
      .all(r.id, messagesPerChat)) as MessageRow[];
    const open = (await getDb()
      .prepare("SELECT COUNT(*) AS c FROM groups_tickets WHERE chat_id = ? AND status IN ('open', 'in_progress')")
      .get(r.id)) as { c: number };
    const messages = msgs.reverse().map(toMessageDto);
    // "@<dígitos>" → "@Nombre", como en la conversación.
    await withLinesMentions(r.number_id, messages, r.id).catch(() => null);
    out.push({ chat: toChatDto(r, labels.get(r.id) ?? []), messages, openTickets: Number(open.c) });
  }
  // El chat puede estar vinculado además a una empresa (o un contacto) que quien mira no ve.
  if (viewer) {
    const chats = await scopeChatCrmRefs(viewer, out.map((o) => o.chat));
    return out.map((o, i) => ({ ...o, chat: chats[i] }));
  }
  return out;
}
