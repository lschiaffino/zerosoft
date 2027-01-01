/**
 * Voice: datos de dictados y reuniones (tablas de la migración 106_voice).
 * Server-only.
 *
 * - voice_sessions: un dictado o una reunión. Son privados de quien los
 *   grabó (workspace_id + person_id), como las notas de Granola; se
 *   comparten mandándolos a Docs o Notes.
 * - voice_chunks / voice_segments: la transcripción llega por trozos de audio
 *   (~20 s). Cada trozo se reclama con compare-and-set (INSERT OR IGNORE en
 *   voice_chunks) así un reintento del cliente no lo transcribe dos veces.
 * - voice_notes: lo que la persona escribe durante la reunión, la nota
 *   mejorada con IA y el chat sobre la reunión.
 * - voice_dictionary, voice_templates, voice_settings: diccionario personal,
 *   plantillas propias y preferencias de dictado.
 */
import { getDb } from './db';
import { isSharedDemoE2e } from './e2e-env';
import { likeContains } from './track-views';
import {
  countWords,
  DEFAULT_VOICE_SETTINGS,
  speakerKey,
  VOICE_CLEANUP_MODES,
  VOICE_CLEANUP_DEPTHS,
  VOICE_CLEANUP_SPEEDS,
  VOICE_CONTEXTS,
  VOICE_DICTIONARY_MAX,
  VOICE_REMINDER_MINUTES,
  VOICE_RETENTION_DAYS,
  VOICE_TEMPLATES_MAX,
  type VoiceAttendee,
  type VoiceBrief,
  type VoiceFollowup,
  VOICE_TONES,
  type VoiceChatMessage,
  type VoiceDictionaryEntry,
  type VoiceDictionaryKind,
  type VoiceEnhanced,
  type VoiceSegment,
  type VoiceSessionDetail,
  type VoiceSessionSummary,
  type VoiceSettings,
  type VoiceSource,
  type VoiceTemplate,
} from './voice-types';
import type { TranscriptPiece } from './voice-transcribe';
import { bookingScopeFor } from './calendar-access';
import type { TeamRole } from './teams';

export interface VoiceOwner {
  workspaceId: string;
  personId: string;
  /** Reservas de Cal que ve: null = todas (owner/admin); un id = solo las que atiende esa persona. */
  bookingScope?: string | null;
}

export function voiceOwner(user: { id: string; actingUser?: { id: string } | null; role?: TeamRole | null }): VoiceOwner {
  const personId = user.actingUser?.id ?? user.id;
  return { workspaceId: user.id, personId, bookingScope: bookingScopeFor(user.role ?? 'owner', personId) };
}

export class VoiceError extends Error {
  constructor(public code: 'not_found' | 'limit_reached' | 'duplicate' | 'invalid_state' | 'not_recorder' | 'recording_elsewhere' | 'docs_private_unavailable' | 'mailbox_not_connected' | 'send_failed') {
    super(code);
  }
}

const nowIso = () => new Date().toISOString();

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export interface VoiceSessionRow {
  id: string;
  workspace_id: string;
  person_id: string;
  kind: 'dictation' | 'meeting';
  title: string;
  status: 'recording' | 'processing' | 'done' | 'error';
  capture: string;
  context: string;
  source_app: string;
  raw_text: string;
  text: string;
  language: string;
  duration_ms: number;
  words: number;
  template_key: string;
  speakers: string;
  cal_booking_id: string | null;
  contact_id: string | null;
  crm_activity_id: string | null;
  docs_page_id: string | null;
  note_id: string | null;
  error: string;
  locale: string;
  notes_status: '' | 'queued' | 'running' | 'done' | 'error';
  last_chunk_at: string | null;
  recorder_id: string | null;
  recorder_seen_at: string | null;
  folder_id: string | null;
  attendees: string;
  event_key: string | null;
  transcript_deleted_at: string | null;
  started_at: string;
  ended_at: string | null;
  created_at: string;
  updated_at: string;
}

function toSummary(r: VoiceSessionRow & { match?: string | null; shared?: number | null }): VoiceSessionSummary {
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    status: r.status,
    capture: r.capture,
    context: r.context,
    sourceApp: r.source_app,
    text: r.kind === 'dictation' ? r.text : '',
    durationMs: Number(r.duration_ms) || 0,
    words: Number(r.words) || 0,
    templateKey: r.template_key,
    calBookingId: r.cal_booking_id,
    contactId: r.contact_id,
    folderId: r.folder_id ?? null,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    updatedAt: r.updated_at,
    ...(r.match ? { match: r.match } : {}),
    ...(r.shared ? { shared: true } : {}),
  };
}

// ---------- Ajustes ----------

export function normalizeSettings(raw: unknown): VoiceSettings {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Partial<VoiceSettings>;
  const styles = { ...DEFAULT_VOICE_SETTINGS.styles };
  if (v.styles && typeof v.styles === 'object') {
    for (const c of VOICE_CONTEXTS) {
      const tone = (v.styles as Record<string, unknown>)[c];
      if (typeof tone === 'string' && (VOICE_TONES as readonly string[]).includes(tone)) styles[c] = tone as VoiceSettings['styles'][typeof c];
    }
  }
  return {
    styles,
    language: typeof v.language === 'string' && /^(auto|[a-z]{2})$/.test(v.language) ? v.language : DEFAULT_VOICE_SETTINGS.language,
    shortcut: typeof v.shortcut === 'string' && /^[A-Za-z+ ]{3,30}$/.test(v.shortcut) ? v.shortcut : DEFAULT_VOICE_SETTINGS.shortcut,
    showBar: typeof v.showBar === 'boolean' ? v.showBar : DEFAULT_VOICE_SETTINGS.showBar,
    cleanupMode: (VOICE_CLEANUP_MODES as readonly string[]).includes(String(v.cleanupMode))
      ? (v.cleanupMode as VoiceSettings['cleanupMode'])
      : DEFAULT_VOICE_SETTINGS.cleanupMode,
    cleanupDepth: (VOICE_CLEANUP_DEPTHS as readonly string[]).includes(String(v.cleanupDepth))
      ? (v.cleanupDepth as VoiceSettings['cleanupDepth'])
      : DEFAULT_VOICE_SETTINGS.cleanupDepth,
    cleanupSpeed: (VOICE_CLEANUP_SPEEDS as readonly string[]).includes(String(v.cleanupSpeed))
      ? (v.cleanupSpeed as VoiceSettings['cleanupSpeed'])
      : DEFAULT_VOICE_SETTINGS.cleanupSpeed,
    aiCleanup: typeof v.aiCleanup === 'boolean' ? v.aiCleanup : DEFAULT_VOICE_SETTINGS.aiCleanup,
    commandMode: typeof v.commandMode === 'boolean' ? v.commandMode : DEFAULT_VOICE_SETTINGS.commandMode,
    learnCorrections: typeof v.learnCorrections === 'boolean' ? v.learnCorrections : DEFAULT_VOICE_SETTINGS.learnCorrections,
    // En el servidor de los e2e todo request es el mismo usuario: una reserva de Cal de otro spec (el primer horario libre,
    // a la media hora siguiente) hacía saltar el aviso en cualquier página durante ~7 minutos y tapaba botones o duplicaba
    // role="status" (flows.spec en CI, 2026-12-24 13:58 y 15:30 UTC). Ahí arranca apagado; los specs del aviso lo prenden.
    reminders: typeof v.reminders === 'boolean' ? v.reminders : DEFAULT_VOICE_SETTINGS.reminders && !isSharedDemoE2e(),
    reminderMinutes: (VOICE_REMINDER_MINUTES as readonly number[]).includes(Number(v.reminderMinutes))
      ? Number(v.reminderMinutes)
      : DEFAULT_VOICE_SETTINGS.reminderMinutes,
    retentionDays: (VOICE_RETENTION_DAYS as readonly number[]).includes(Number(v.retentionDays))
      ? Number(v.retentionDays)
      : DEFAULT_VOICE_SETTINGS.retentionDays,
    slackChannel: typeof v.slackChannel === 'string' && /^[A-Z0-9_]{1,40}$/.test(v.slackChannel) ? v.slackChannel : '',
    notionParent: typeof v.notionParent === 'string' && /^[0-9a-f-]{32,36}$/i.test(v.notionParent) ? v.notionParent : '',
    notionCredentialId: typeof v.notionCredentialId === 'string' && /^[\w-]{1,64}$/.test(v.notionCredentialId) ? v.notionCredentialId : '',
  };
}

export async function getVoiceSettings(owner: VoiceOwner): Promise<VoiceSettings> {
  const row = (await getDb()
    .prepare('SELECT settings FROM voice_settings WHERE workspace_id = ? AND person_id = ?')
    .get(owner.workspaceId, owner.personId)) as { settings: string } | undefined;
  return normalizeSettings(parseJson(row?.settings, {}));
}

/**
 * Ajustes y diccionario para un dictado, guardados un rato por instancia: el
 * dictado espera esto antes de transcribir y la app de escritorio dicta varias
 * veces seguidas. Cambiar los ajustes o el diccionario en esta instancia lo
 * borra; en otra instancia, lo viejo dura como mucho DICTATION_PROFILE_TTL_MS.
 */
export const DICTATION_PROFILE_TTL_MS = 15_000;
const dictationProfiles = new Map<string, { at: number; value: Promise<{ settings: VoiceSettings; dictionary: VoiceDictionaryEntry[] }> }>();

export function getDictationProfile(owner: VoiceOwner, now = Date.now()): Promise<{ settings: VoiceSettings; dictionary: VoiceDictionaryEntry[] }> {
  const key = `${owner.workspaceId}:${owner.personId}`;
  const hit = dictationProfiles.get(key);
  if (hit && now - hit.at < DICTATION_PROFILE_TTL_MS) return hit.value;
  const value = Promise.all([getVoiceSettings(owner), listDictionary(owner)]).then(([settings, dictionary]) => ({ settings, dictionary }));
  dictationProfiles.set(key, { at: now, value });
  value.catch(() => dictationProfiles.delete(key));
  if (dictationProfiles.size > 2000) dictationProfiles.delete(dictationProfiles.keys().next().value!);
  return value;
}

/** Olvida lo guardado del workspace (el diccionario del equipo es de todos). */
export function forgetDictationProfiles(workspaceId: string): void {
  for (const key of dictationProfiles.keys()) if (key.startsWith(`${workspaceId}:`)) dictationProfiles.delete(key);
}

export async function saveVoiceSettings(owner: VoiceOwner, patch: Partial<VoiceSettings>): Promise<VoiceSettings> {
  forgetDictationProfiles(owner.workspaceId);
  const current = await getVoiceSettings(owner);
  const next = normalizeSettings({ ...current, ...patch, styles: { ...current.styles, ...(patch.styles ?? {}) } });
  await getDb()
    .prepare(
      `INSERT INTO voice_settings (workspace_id, person_id, settings, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(workspace_id, person_id) DO UPDATE SET settings = excluded.settings, updated_at = excluded.updated_at`,
    )
    .run(owner.workspaceId, owner.personId, JSON.stringify(next), nowIso());
  forgetDictationProfiles(owner.workspaceId);
  return next;
}

// ---------- Sesiones ----------

/**
 * Reunión vacía que nadie tocó (se creó y se salió sin grabar ni escribir): no
 * se lista y el cron la borra al día (lib/voice-jobs.ts).
 */
export const UNTOUCHED_SQL = `s.kind = 'meeting' AND s.title = '' AND s.status != 'recording'
  AND NOT EXISTS (SELECT 1 FROM voice_segments g WHERE g.session_id = s.id)
  AND NOT EXISTS (SELECT 1 FROM voice_notes n WHERE n.session_id = s.id AND (n.my_notes != '' OR n.enhanced IS NOT NULL))`;

export interface ListSessionsOptions {
  kind?: 'dictation' | 'meeting';
  q?: string | null;
  /** Carpeta (con sus subcarpetas); 'none' = sin carpeta. */
  folderId?: string | null;
  limit?: number;
  offset?: number;
  /** Empezadas desde (ISO, incluido) y hasta (ISO, excluido). */
  from?: string | null;
  to?: string | null;
}

/** Lista propia, más nueva primero. Con `q`, busca en título, texto, asistentes, notas y transcripción. */
export async function listSessions(owner: VoiceOwner, opts: ListSessionsOptions = {}): Promise<VoiceSessionSummary[]> {
  const where = ['s.workspace_id = ?', 's.person_id = ?', `NOT (${UNTOUCHED_SQL})`];
  const args: Array<string | number> = [owner.workspaceId, owner.personId];
  if (opts.kind) {
    where.push('s.kind = ?');
    args.push(opts.kind);
  }
  if (opts.folderId === 'none') where.push('s.folder_id IS NULL');
  else if (opts.folderId) {
    where.push(
      '(s.folder_id = ? OR s.folder_id IN (SELECT f.id FROM voice_folders f WHERE f.parent_id = ? AND f.workspace_id = s.workspace_id AND f.person_id = s.person_id))',
    );
    args.push(opts.folderId, opts.folderId);
  }
  const q = opts.q?.trim();
  let matchSql = 'NULL';
  const matchArgs: string[] = [];
  if (q) {
    const like = likeContains(q.slice(0, 200));
    where.push(`(s.title LIKE ? ESCAPE '\\' OR s.text LIKE ? ESCAPE '\\' OR s.attendees LIKE ? ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM voice_notes n WHERE n.session_id = s.id AND n.my_notes LIKE ? ESCAPE '\\')
      OR EXISTS (SELECT 1 FROM voice_segments g WHERE g.session_id = s.id AND g.text LIKE ? ESCAPE '\\'))`);
    args.push(like, like, like, like, like);
    matchSql = `(SELECT g.text FROM voice_segments g WHERE g.session_id = s.id AND g.text LIKE ? ESCAPE '\\' ORDER BY g.start_ms LIMIT 1)`;
    matchArgs.push(like);
  }
  if (opts.from) {
    where.push('s.started_at >= ?');
    args.push(opts.from);
  }
  if (opts.to) {
    where.push('s.started_at < ?');
    args.push(opts.to);
  }
  const limit = Math.min(Math.max(opts.limit ?? 200, 1), 500);
  const offset = Math.max(opts.offset ?? 0, 0);
  const rows = (await getDb()
    .prepare(
      `SELECT s.*, ${matchSql} AS match, (SELECT 1 FROM voice_shares sh WHERE sh.session_id = s.id) AS shared
       FROM voice_sessions s WHERE ${where.join(' AND ')}
       ORDER BY s.started_at DESC LIMIT ? OFFSET ?`,
    )
    .all(...matchArgs, ...args, limit, offset)) as Array<VoiceSessionRow & { match: string | null }>;
  return rows.map(toSummary);
}

export async function getSessionRow(owner: VoiceOwner, id: string): Promise<VoiceSessionRow | null> {
  const row = (await getDb()
    .prepare('SELECT * FROM voice_sessions WHERE id = ? AND workspace_id = ? AND person_id = ?')
    .get(id, owner.workspaceId, owner.personId)) as VoiceSessionRow | undefined;
  return row ?? null;
}

export async function listSegments(sessionId: string): Promise<VoiceSegment[]> {
  const rows = (await getDb()
    .prepare('SELECT * FROM voice_segments WHERE session_id = ? ORDER BY start_ms ASC, source ASC, idx ASC')
    .all(sessionId)) as Array<{ id: string; source: VoiceSource; seq: number; speaker: string; start_ms: number; end_ms: number; text: string }>;
  return rows.map((r) => ({
    id: r.id,
    source: r.source,
    seq: Number(r.seq),
    speaker: r.speaker,
    startMs: Number(r.start_ms),
    endMs: Number(r.end_ms),
    text: r.text,
  }));
}

export async function getSessionDetail(owner: VoiceOwner, id: string): Promise<VoiceSessionDetail | null> {
  const row = await getSessionRow(owner, id);
  if (!row) return null;
  const [segments, notes] = await Promise.all([
    listSegments(id),
    getDb().prepare('SELECT * FROM voice_notes WHERE session_id = ?').get(id) as Promise<
      { my_notes: string; enhanced: string | null; enhanced_at: string | null; chat: string; brief: string | null; followup: string | null } | undefined
    >,
  ]);
  return {
    ...toSummary(row),
    text: row.text,
    rawText: row.raw_text,
    language: row.language,
    speakers: parseJson<Record<string, string>>(row.speakers, {}),
    crmActivityId: row.crm_activity_id,
    docsPageId: row.docs_page_id,
    noteId: row.note_id,
    error: row.error,
    notesStatus: row.notes_status,
    recorderId: row.recorder_id,
    recorderLive: isRecorderLive(row),
    segments,
    myNotes: notes?.my_notes ?? '',
    enhanced: parseJson<VoiceEnhanced | null>(notes?.enhanced, null),
    enhancedAt: notes?.enhanced_at ?? null,
    chat: parseJson<VoiceChatMessage[]>(notes?.chat, []),
    attendees: parseAttendees(row.attendees),
    eventKey: row.event_key ?? null,
    transcriptDeletedAt: row.transcript_deleted_at ?? null,
    brief: parseJson<VoiceBrief | null>(notes?.brief, null),
    followup: parseJson<VoiceFollowup | null>(notes?.followup, null),
  };
}

/** Asistentes guardados (JSON) → lista limpia, sin repetidos por email. */
export function parseAttendees(raw: string | null | undefined): VoiceAttendee[] {
  return normalizeAttendees(parseJson<unknown>(raw, []));
}

export function normalizeAttendees(raw: unknown): VoiceAttendee[] {
  if (!Array.isArray(raw)) return [];
  const out: VoiceAttendee[] = [];
  const seen = new Set<string>();
  for (const a of raw) {
    if (!a || typeof a !== 'object') continue;
    const email = String((a as { email?: unknown }).email ?? '')
      .trim()
      .toLowerCase()
      .slice(0, 254);
    const name = String((a as { name?: unknown }).name ?? '')
      .trim()
      .slice(0, 120);
    if (!email && !name) continue;
    const key = email || name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, email });
    if (out.length >= 50) break;
  }
  return out;
}

export interface CreateSessionInput {
  kind: 'dictation' | 'meeting';
  title?: string;
  status?: VoiceSessionRow['status'];
  capture?: string;
  context?: string;
  sourceApp?: string;
  rawText?: string;
  text?: string;
  language?: string;
  durationMs?: number;
  templateKey?: string;
  calBookingId?: string | null;
  contactId?: string | null;
  locale?: string;
  folderId?: string | null;
  attendees?: VoiceAttendee[];
  eventKey?: string | null;
}

export async function createSession(owner: VoiceOwner, input: CreateSessionInput): Promise<VoiceSessionRow> {
  const id = crypto.randomUUID();
  const now = nowIso();
  const text = input.text ?? '';
  const done = (input.status ?? (input.kind === 'meeting' ? 'recording' : 'done')) === 'done';
  await getDb()
    .prepare(
      `INSERT INTO voice_sessions (id, workspace_id, person_id, kind, title, status, capture, context, source_app, raw_text, text,
         language, duration_ms, words, template_key, cal_booking_id, contact_id, locale, folder_id, attendees, event_key,
         started_at, ended_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      owner.workspaceId,
      owner.personId,
      input.kind,
      (input.title ?? '').trim().slice(0, 200),
      input.status ?? (input.kind === 'meeting' ? 'recording' : 'done'),
      input.capture ?? 'mic',
      input.context ?? '',
      (input.sourceApp ?? '').slice(0, 200),
      input.rawText ?? '',
      text,
      input.language ?? '',
      Math.max(0, Math.round(input.durationMs ?? 0)),
      countWords(text),
      input.templateKey ?? 'general',
      input.calBookingId ?? null,
      input.contactId ?? null,
      ['en', 'es', 'pt'].includes(input.locale ?? '') ? (input.locale as string) : 'en',
      input.folderId ?? null,
      JSON.stringify(normalizeAttendees(input.attendees ?? [])),
      input.eventKey ?? null,
      now,
      done ? now : null,
      now,
      now,
    );
  if (input.kind === 'meeting') {
    await getDb().prepare('INSERT OR IGNORE INTO voice_notes (session_id, updated_at) VALUES (?, ?)').run(id, now);
  }
  return (await getSessionRow(owner, id)) as VoiceSessionRow;
}

export interface UpdateSessionInput {
  title?: string;
  status?: VoiceSessionRow['status'];
  text?: string;
  templateKey?: string;
  calBookingId?: string | null;
  contactId?: string | null;
  crmActivityId?: string | null;
  docsPageId?: string | null;
  noteId?: string | null;
  speakers?: Record<string, string>;
  durationMs?: number;
  language?: string;
  error?: string;
  folderId?: string | null;
  attendees?: VoiceAttendee[];
  eventKey?: string | null;
}

export async function updateSession(owner: VoiceOwner, id: string, patch: UpdateSessionInput): Promise<VoiceSessionRow | null> {
  const row = await getSessionRow(owner, id);
  if (!row) return null;
  const sets: string[] = [];
  const args: Array<string | number | null> = [];
  const set = (col: string, v: string | number | null) => {
    sets.push(`${col} = ?`);
    args.push(v);
  };
  if (patch.title !== undefined) set('title', patch.title.trim().slice(0, 200));
  if (patch.status !== undefined) {
    set('status', patch.status);
    if (patch.status === 'done' && !row.ended_at) set('ended_at', nowIso());
  }
  if (patch.text !== undefined) {
    set('text', patch.text);
    set('words', countWords(patch.text));
  }
  if (patch.templateKey !== undefined) set('template_key', patch.templateKey);
  if (patch.calBookingId !== undefined) set('cal_booking_id', patch.calBookingId);
  if (patch.contactId !== undefined) set('contact_id', patch.contactId);
  if (patch.crmActivityId !== undefined) set('crm_activity_id', patch.crmActivityId);
  if (patch.docsPageId !== undefined) set('docs_page_id', patch.docsPageId);
  if (patch.noteId !== undefined) set('note_id', patch.noteId);
  if (patch.speakers !== undefined) set('speakers', JSON.stringify(patch.speakers));
  if (patch.durationMs !== undefined) set('duration_ms', Math.max(0, Math.round(patch.durationMs)));
  if (patch.language !== undefined) set('language', patch.language);
  if (patch.error !== undefined) set('error', patch.error.slice(0, 200));
  if (patch.folderId !== undefined) set('folder_id', patch.folderId);
  if (patch.attendees !== undefined) set('attendees', JSON.stringify(normalizeAttendees(patch.attendees)));
  if (patch.eventKey !== undefined) set('event_key', patch.eventKey);
  if (!sets.length) return row;
  set('updated_at', nowIso());
  await getDb()
    .prepare(`UPDATE voice_sessions SET ${sets.join(', ')} WHERE id = ? AND workspace_id = ? AND person_id = ?`)
    .run(...args, id, owner.workspaceId, owner.personId);
  return getSessionRow(owner, id);
}

export async function deleteSession(owner: VoiceOwner, id: string): Promise<boolean> {
  const res = await getDb()
    .prepare('DELETE FROM voice_sessions WHERE id = ? AND workspace_id = ? AND person_id = ?')
    .run(id, owner.workspaceId, owner.personId);
  return res.changes > 0;
}

// ---------- Trozos y transcripción ----------

/** Reclama un trozo (compare-and-set). false = ya se procesó o se está procesando. */
export async function claimChunk(sessionId: string, source: VoiceSource, seq: number): Promise<boolean> {
  const res = await getDb()
    .prepare('INSERT OR IGNORE INTO voice_chunks (session_id, source, seq, status, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(sessionId, source, seq, 'processing', nowIso());
  return res.changes > 0;
}

/** Libera un trozo que falló, para que el cliente pueda reintentarlo. */
export async function releaseChunk(sessionId: string, source: VoiceSource, seq: number): Promise<void> {
  await getDb().prepare('DELETE FROM voice_chunks WHERE session_id = ? AND source = ? AND seq = ?').run(sessionId, source, seq);
}

export async function saveChunkSegments(args: {
  sessionId: string;
  source: VoiceSource;
  seq: number;
  offsetMs: number;
  durationMs: number;
  pieces: TranscriptPiece[];
}): Promise<VoiceSegment[]> {
  const db = getDb();
  const now = nowIso();
  const out: VoiceSegment[] = [];
  let i = 0;
  for (const p of args.pieces) {
    const text = p.text.trim();
    if (!text) continue;
    const id = crypto.randomUUID();
    const seg: VoiceSegment = {
      id,
      source: args.source,
      seq: args.seq,
      speaker: p.speaker,
      startMs: args.offsetMs + p.startMs,
      endMs: args.offsetMs + Math.max(p.endMs, p.startMs),
      text: text.slice(0, 8000),
    };
    await db
      .prepare(
        'INSERT INTO voice_segments (id, session_id, source, seq, idx, speaker, start_ms, end_ms, text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, args.sessionId, seg.source, seg.seq, i, seg.speaker, seg.startMs, seg.endMs, seg.text, now);
    out.push(seg);
    i += 1;
  }
  await db
    .prepare("UPDATE voice_chunks SET status = 'done', duration_ms = ? WHERE session_id = ? AND source = ? AND seq = ?")
    .run(Math.round(args.durationMs), args.sessionId, args.source, args.seq);
  // La duración de la reunión es el final del último trozo recibido.
  await db
    .prepare('UPDATE voice_sessions SET duration_ms = MAX(duration_ms, ?), last_chunk_at = ?, transcript_deleted_at = NULL, updated_at = ? WHERE id = ?')
    .run(Math.round(args.offsetMs + args.durationMs), now, now, args.sessionId);
  return out;
}

/** Transcripción como texto ("[mm:ss] Nombre: texto"), para la IA y para exportar. */
export function transcriptAsText(
  segments: VoiceSegment[],
  speakers: Record<string, string>,
  labels: { me: string; them: string; speaker?: string },
  opts: { timestamps?: boolean; max?: number } = {},
): string {
  const lines: string[] = [];
  for (const s of segments) {
    const name = speakerName(s, speakers, labels);
    const ts = opts.timestamps === false ? '' : `[${mmss(s.startMs)}] `;
    lines.push(`${ts}${name}: ${s.text}`);
  }
  const text = lines.join('\n');
  const max = opts.max ?? 120_000;
  return text.length > max ? `${text.slice(0, max / 2)}\n…\n${text.slice(-max / 2)}` : text;
}

export function speakerName(
  s: Pick<VoiceSegment, 'source' | 'speaker'>,
  speakers: Record<string, string>,
  labels: { me: string; them: string; speaker?: string },
): string {
  const key = speakerKey(s.source, s.speaker);
  if (speakers[key]) return speakers[key];
  if (s.source === 'me') return labels.me;
  // Pista mezclada (solo micrófono o archivo): "Participante N"; audio de la pestaña o del sistema: "Ellos N".
  const base = s.source === 'mixed' ? (labels.speaker ?? labels.them) : labels.them;
  return s.speaker ? `${base} ${Number(s.speaker) + 1 || s.speaker}` : base;
}

function mmss(ms: number): string {
  const t = Math.floor(ms / 1000);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

// ---------- Notas ----------

export async function saveMyNotes(sessionId: string, text: string): Promise<void> {
  const now = nowIso();
  await getDb()
    .prepare(
      `INSERT INTO voice_notes (session_id, my_notes, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(session_id) DO UPDATE SET my_notes = excluded.my_notes, updated_at = excluded.updated_at`,
    )
    .run(sessionId, text, now);
  await getDb().prepare('UPDATE voice_sessions SET updated_at = ? WHERE id = ?').run(now, sessionId);
}

export async function saveEnhanced(sessionId: string, enhanced: VoiceEnhanced): Promise<string> {
  const now = nowIso();
  await getDb()
    .prepare(
      `INSERT INTO voice_notes (session_id, enhanced, enhanced_at, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(session_id) DO UPDATE SET enhanced = excluded.enhanced, enhanced_at = excluded.enhanced_at, updated_at = excluded.updated_at`,
    )
    .run(sessionId, JSON.stringify(enhanced), now, now);
  return now;
}

/**
 * Guarda la nota mejorada editada a mano: no cambia la fecha de la nota con
 * IA (no es una nota nueva) ni lo que ya se mandó con los próximos pasos.
 */
export async function saveEditedEnhanced(sessionId: string, edit: Pick<VoiceEnhanced, 'summary' | 'sections'>): Promise<VoiceEnhanced | null> {
  const row = (await getDb().prepare('SELECT enhanced FROM voice_notes WHERE session_id = ?').get(sessionId)) as { enhanced: string | null } | undefined;
  const current = parseJson<VoiceEnhanced | null>(row?.enhanced, null);
  if (!current) return null;
  const next: VoiceEnhanced = { ...current, summary: edit.summary, sections: edit.sections };
  await getDb().prepare('UPDATE voice_notes SET enhanced = ?, updated_at = ? WHERE session_id = ?').run(JSON.stringify(next), nowIso(), sessionId);
  return next;
}

export async function saveChat(sessionId: string, chat: VoiceChatMessage[]): Promise<void> {
  await getDb()
    .prepare(
      `INSERT INTO voice_notes (session_id, chat, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(session_id) DO UPDATE SET chat = excluded.chat, updated_at = excluded.updated_at`,
    )
    .run(sessionId, JSON.stringify(chat.slice(-60)), nowIso());
}

// ---------- Diccionario ----------

/**
 * Diccionario que usa la persona: el propio más el del equipo (entradas
 * compartidas del workspace, las carga un admin). `shared` marca las del
 * equipo; si una frase está en los dos, gana la propia.
 */
export async function listDictionary(owner: VoiceOwner): Promise<VoiceDictionaryEntry[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT id, kind, phrase, replacement, shared FROM voice_dictionary
       WHERE workspace_id = ? AND ((person_id = ? AND shared = 0) OR shared = 1) ORDER BY kind, phrase COLLATE NOCASE`,
    )
    .all(owner.workspaceId, owner.personId)) as Array<Omit<VoiceDictionaryEntry, 'shared'> & { shared: number }>;
  const own = new Set(rows.filter((r) => !Number(r.shared)).map((r) => `${r.kind}:${r.phrase.toLowerCase()}`));
  return rows
    .filter((r) => !Number(r.shared) || !own.has(`${r.kind}:${r.phrase.toLowerCase()}`))
    .map((r) => ({ id: r.id, kind: r.kind, phrase: r.phrase, replacement: r.replacement, ...(Number(r.shared) ? { shared: true } : {}) }));
}

export async function addDictionaryEntry(
  owner: VoiceOwner,
  input: { kind: VoiceDictionaryKind; phrase: string; replacement?: string; shared?: boolean },
): Promise<VoiceDictionaryEntry> {
  const db = getDb();
  const shared = input.shared ? 1 : 0;
  const count = (await (shared
    ? db.prepare('SELECT COUNT(*) AS n FROM voice_dictionary WHERE workspace_id = ? AND shared = 1').get(owner.workspaceId)
    : db
        .prepare('SELECT COUNT(*) AS n FROM voice_dictionary WHERE workspace_id = ? AND person_id = ? AND shared = 0')
        .get(owner.workspaceId, owner.personId))) as { n: number };
  if (Number(count.n) >= VOICE_DICTIONARY_MAX) throw new VoiceError('limit_reached');
  const id = crypto.randomUUID();
  const phrase = input.phrase.trim().slice(0, 100);
  const replacement = input.kind === 'word' ? '' : (input.replacement ?? '').trim().slice(0, 2000);
  if (shared) {
    const dup = await db
      .prepare('SELECT 1 AS x FROM voice_dictionary WHERE workspace_id = ? AND shared = 1 AND kind = ? AND phrase = ? COLLATE NOCASE')
      .get(owner.workspaceId, input.kind, phrase);
    if (dup) throw new VoiceError('duplicate');
  } else {
    const dup = await db
      .prepare('SELECT 1 AS x FROM voice_dictionary WHERE workspace_id = ? AND person_id = ? AND shared = 0 AND kind = ? AND phrase = ? COLLATE NOCASE')
      .get(owner.workspaceId, owner.personId, input.kind, phrase);
    if (dup) throw new VoiceError('duplicate');
  }
  // Las del equipo van con person_id "team:<quien la cargó>": el índice único (workspace, persona,
  // tipo, frase) no choca con la misma frase en el diccionario propio de esa persona.
  const res = await db
    .prepare(
      'INSERT OR IGNORE INTO voice_dictionary (id, workspace_id, person_id, kind, phrase, replacement, shared, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(id, owner.workspaceId, shared ? `team:${owner.personId}` : owner.personId, input.kind, phrase, replacement, shared, nowIso());
  if (!res.changes) throw new VoiceError('duplicate');
  forgetDictationProfiles(owner.workspaceId);
  return { id, kind: input.kind, phrase, replacement, ...(shared ? { shared: true } : {}) };
}

/** Borra una entrada propia o, con `admin`, una del equipo. */
export async function deleteDictionaryEntry(owner: VoiceOwner, id: string, opts: { admin?: boolean } = {}): Promise<boolean> {
  const res = await getDb()
    .prepare(
      opts.admin
        ? 'DELETE FROM voice_dictionary WHERE id = ? AND workspace_id = ? AND ((person_id = ? AND shared = 0) OR shared = 1)'
        : 'DELETE FROM voice_dictionary WHERE id = ? AND workspace_id = ? AND person_id = ? AND shared = 0',
    )
    .run(id, owner.workspaceId, owner.personId);
  forgetDictationProfiles(owner.workspaceId);
  return res.changes > 0;
}

// ---------- Plantillas propias ----------

export async function listCustomTemplates(owner: VoiceOwner): Promise<VoiceTemplate[]> {
  const rows = (await getDb()
    .prepare('SELECT id, name, instructions FROM voice_templates WHERE workspace_id = ? AND person_id = ? ORDER BY name COLLATE NOCASE')
    .all(owner.workspaceId, owner.personId)) as Array<{ id: string; name: string; instructions: string }>;
  return rows.map((r) => ({ ...r, builtin: false }));
}

export async function getCustomTemplate(owner: VoiceOwner, id: string): Promise<VoiceTemplate | null> {
  const r = (await getDb()
    .prepare('SELECT id, name, instructions FROM voice_templates WHERE id = ? AND workspace_id = ? AND person_id = ?')
    .get(id, owner.workspaceId, owner.personId)) as { id: string; name: string; instructions: string } | undefined;
  return r ? { ...r, builtin: false } : null;
}

export async function createCustomTemplate(owner: VoiceOwner, input: { name: string; instructions: string }): Promise<VoiceTemplate> {
  const db = getDb();
  const count = (await db
    .prepare('SELECT COUNT(*) AS n FROM voice_templates WHERE workspace_id = ? AND person_id = ?')
    .get(owner.workspaceId, owner.personId)) as { n: number };
  if (Number(count.n) >= VOICE_TEMPLATES_MAX) throw new VoiceError('limit_reached');
  const id = crypto.randomUUID();
  const now = nowIso();
  const name = input.name.trim().slice(0, 100);
  const instructions = input.instructions.trim().slice(0, 4000);
  await db
    .prepare('INSERT INTO voice_templates (id, workspace_id, person_id, name, instructions, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, owner.workspaceId, owner.personId, name, instructions, now, now);
  return { id, name, instructions, builtin: false };
}

export async function updateCustomTemplate(
  owner: VoiceOwner,
  id: string,
  input: { name?: string; instructions?: string },
): Promise<VoiceTemplate | null> {
  const t = await getCustomTemplate(owner, id);
  if (!t) return null;
  const name = input.name !== undefined ? input.name.trim().slice(0, 100) : t.name;
  const instructions = input.instructions !== undefined ? input.instructions.trim().slice(0, 4000) : t.instructions;
  await getDb()
    .prepare('UPDATE voice_templates SET name = ?, instructions = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND person_id = ?')
    .run(name, instructions, nowIso(), id, owner.workspaceId, owner.personId);
  return { id, name, instructions, builtin: false };
}

export async function deleteCustomTemplate(owner: VoiceOwner, id: string): Promise<boolean> {
  const res = await getDb()
    .prepare('DELETE FROM voice_templates WHERE id = ? AND workspace_id = ? AND person_id = ?')
    .run(id, owner.workspaceId, owner.personId);
  return res.changes > 0;
}

// ---------- Uso ----------

export interface DictationStats {
  dictationsWeek: number;
  wordsWeek: number;
  wordsTotal: number;
  minutesTotal: number;
}

export async function dictationStats(owner: VoiceOwner, now = new Date()): Promise<DictationStats> {
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const row = (await getDb()
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN started_at >= ? THEN 1 ELSE 0 END), 0) AS dw,
         COALESCE(SUM(CASE WHEN started_at >= ? THEN words ELSE 0 END), 0) AS ww,
         COALESCE(SUM(words), 0) AS wt,
         COALESCE(SUM(duration_ms), 0) AS ms
       FROM voice_sessions WHERE workspace_id = ? AND person_id = ? AND kind = 'dictation'`,
    )
    .get(weekAgo, weekAgo, owner.workspaceId, owner.personId)) as { dw: number; ww: number; wt: number; ms: number };
  return {
    dictationsWeek: Number(row.dw),
    wordsWeek: Number(row.ww),
    wordsTotal: Number(row.wt),
    minutesTotal: Math.round(Number(row.ms) / 60_000),
  };
}

// ---------- Quién graba (una pestaña o dispositivo por reunión) ----------

/** Sin latido por este tiempo, otra pestaña puede tomar la grabación. */
export const RECORDER_LIVE_MS = 90_000;

/** ¿Hay una pestaña o un dispositivo grabando ahora? (latido o trozo reciente). */
export function isRecorderLive(row: Pick<VoiceSessionRow, 'status' | 'recorder_seen_at' | 'last_chunk_at'>, now = Date.now()): boolean {
  if (row.status !== 'recording') return false;
  const last = Math.max(Date.parse(row.recorder_seen_at ?? '') || 0, Date.parse(row.last_chunk_at ?? '') || 0);
  return now - last < RECORDER_LIVE_MS;
}

/**
 * Reclama la grabación para una pestaña (compare-and-set): sale bien si nadie
 * graba, si ya era de esta pestaña o si la otra dejó de latir hace más de
 * RECORDER_LIVE_MS. Así dos pestañas no graban la misma reunión.
 */
export async function claimRecorder(sessionId: string, recorderId: string, now = new Date()): Promise<boolean> {
  const iso = now.toISOString();
  const staleBefore = new Date(now.getTime() - RECORDER_LIVE_MS).toISOString();
  const res = await getDb()
    .prepare(
      `UPDATE voice_sessions SET status = 'recording', recorder_id = ?, recorder_seen_at = ?, updated_at = ?
       WHERE id = ? AND kind = 'meeting' AND (status != 'recording' OR recorder_id IS NULL OR recorder_id = ?
         OR MAX(COALESCE(recorder_seen_at, ''), COALESCE(last_chunk_at, '')) < ?)`,
    )
    .run(recorderId, iso, iso, sessionId, recorderId, staleBefore);
  return res.changes > 0;
}

/** Latido de la pestaña que graba. false = ya no es la dueña (otra la tomó o se cerró). */
export async function recorderHeartbeat(sessionId: string, recorderId: string): Promise<boolean> {
  const res = await getDb()
    .prepare("UPDATE voice_sessions SET recorder_seen_at = ? WHERE id = ? AND status = 'recording' AND recorder_id = ?")
    .run(new Date().toISOString(), sessionId, recorderId);
  return res.changes > 0;
}

/**
 * ¿Puede este grabador subir un trozo? Mientras una pestaña graba, solo ella;
 * con la reunión cerrada (reintentos de trozos que fallaron) o sin dueño
 * (app de escritorio), cualquiera de la misma persona.
 */
export function canUploadChunk(row: Pick<VoiceSessionRow, 'status' | 'recorder_id'>, recorderId: string | null): boolean {
  if (row.status !== 'recording' || !row.recorder_id) return true;
  return row.recorder_id === recorderId;
}

// ---------- Cierre de una grabación ----------

/**
 * Cierra una reunión que estaba grabando (compare-and-set sobre status) y, si
 * tiene transcripción o notas y todavía no tiene nota con IA, la deja en cola
 * para que se arme sola (lib/voice-jobs.ts). Devuelve si quedó en cola.
 */
export async function closeRecording(sessionId: string, opts: { queueNotes: boolean }): Promise<{ closed: boolean; queued: boolean }> {
  const db = getDb();
  const now = nowIso();
  const res = await db
    .prepare("UPDATE voice_sessions SET status = 'done', ended_at = COALESCE(ended_at, ?), updated_at = ? WHERE id = ? AND status IN ('recording', 'processing')")
    .run(now, now, sessionId);
  if (res.changes > 0) {
    // Webhooks y Flow de quien grabó (voice.meeting.completed).
    const { emitVoiceEvent } = await import('./voice-events');
    await emitVoiceEvent(sessionId, 'voice.meeting.completed');
  }
  if (!opts.queueNotes) return { closed: res.changes > 0, queued: false };
  const queued = await queueNotes(sessionId);
  return { closed: res.changes > 0, queued };
}

/**
 * Pone en cola la nota con IA solo si la reunión nunca tuvo una (regenerar es
 * explícito, con el botón): hay algo que resumir y no se está armando ya.
 * Compare-and-set sobre notes_status.
 */
export async function queueNotes(sessionId: string): Promise<boolean> {
  const res = await getDb()
    .prepare(
      `UPDATE voice_sessions SET notes_status = 'queued' WHERE id = ? AND kind = 'meeting' AND notes_status IN ('', 'error')
       AND NOT EXISTS (SELECT 1 FROM voice_notes n WHERE n.session_id = voice_sessions.id AND n.enhanced IS NOT NULL)
       AND (EXISTS (SELECT 1 FROM voice_segments g WHERE g.session_id = voice_sessions.id)
            OR EXISTS (SELECT 1 FROM voice_notes n WHERE n.session_id = voice_sessions.id AND n.my_notes != ''))`,
    )
    .run(sessionId);
  return res.changes > 0;
}
