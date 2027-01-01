/**
 * Voice: tipos y constantes compartidos por el servidor y la UI (puro, sin
 * base ni red). Ver lib/voice.ts para el modelo de datos.
 */

export const VOICE_CONTEXTS = ['email', 'chat', 'note', 'other'] as const;
export type VoiceContext = (typeof VOICE_CONTEXTS)[number];

export const VOICE_TONES = ['formal', 'neutral', 'casual'] as const;
export type VoiceTone = (typeof VOICE_TONES)[number];

export const VOICE_SOURCES = ['me', 'them', 'mixed'] as const;
export type VoiceSource = (typeof VOICE_SOURCES)[number];

export const VOICE_CAPTURES = ['mic', 'mic_tab', 'file', 'desktop'] as const;
export type VoiceCapture = (typeof VOICE_CAPTURES)[number];

/**
 * Cómo se limpia un dictado: 'raw' deja la transcripción tal cual (solo el
 * diccionario), 'clean' la ordena con tono neutro, 'formal' con tono formal en
 * todas las apps y 'per_app' usa el tono de cada contexto (styles).
 */
export const VOICE_CLEANUP_MODES = ['raw', 'clean', 'formal', 'per_app'] as const;
export type VoiceCleanupMode = (typeof VOICE_CLEANUP_MODES)[number];

/**
 * Cuánto limpia la IA un dictado: 'light' solo puntúa y saca muletillas; 'standard' además saca
 * los titubeos y arma listas y párrafos; 'thorough' también saca repeticiones y vueltas. Ninguno
 * agrega contenido.
 */
export const VOICE_CLEANUP_DEPTHS = ['light', 'standard', 'thorough'] as const;
export type VoiceCleanupDepth = (typeof VOICE_CLEANUP_DEPTHS)[number];

/**
 * Cuánto se espera a la IA al limpiar un dictado: 'fast' (por defecto) le da un tope corto según
 * el largo y, si no llega, pega la limpieza por reglas; las frases cortas van directo por reglas.
 * 'complete' espera la respuesta de la IA (hasta 30 s, como antes en la web).
 */
export const VOICE_CLEANUP_SPEEDS = ['fast', 'complete'] as const;
export type VoiceCleanupSpeed = (typeof VOICE_CLEANUP_SPEEDS)[number];

export const VOICE_DICTIONARY_KINDS = ['word', 'replace', 'snippet'] as const;
export type VoiceDictionaryKind = (typeof VOICE_DICTIONARY_KINDS)[number];

/** Plantillas de fábrica (el texto de cada una vive en lib/voice-templates.ts). */
export const VOICE_BUILTIN_TEMPLATES = ['general', 'sales', 'one_on_one', 'standup', 'interview', 'customer'] as const;
export type VoiceBuiltinTemplate = (typeof VOICE_BUILTIN_TEMPLATES)[number];

/** Idiomas que se pueden fijar para transcribir ('auto' = detectar). */
export const VOICE_LANGUAGES = ['auto', 'en', 'es', 'pt', 'fr', 'de', 'it', 'nl', 'ja', 'zh', 'hi', 'ko', 'ru', 'pl', 'tr', 'uk'] as const;

/** Tope de un trozo de audio subido directo a la API (Vercel corta los cuerpos en 4.5 MB). */
export const VOICE_CHUNK_MAX_BYTES = 4 * 1024 * 1024;
/** Tope de un archivo subido a Blob para transcribir de una vez. */
export const VOICE_FILE_MAX_BYTES = 200 * 1024 * 1024;
/** Duración de cada trozo que graba el navegador en una reunión. */
export const VOICE_CHUNK_MS = 20_000;
/** Tope de un dictado (como Wispr Flow: unos minutos por dictado). */
export const VOICE_DICTATION_MAX_MS = 6 * 60_000;
export const VOICE_TITLE_MAX = 200;
export const VOICE_NOTES_MAX = 40_000;
export const VOICE_DICTIONARY_MAX = 500;
export const VOICE_TEMPLATES_MAX = 50;
/** Tipos de audio aceptados (los que graban MediaRecorder y la app de escritorio, más archivos comunes). */
export const VOICE_AUDIO_TYPES = [
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/flac',
  'video/webm',
  'video/mp4',
] as const;

export function isVoiceAudioType(type: string): boolean {
  const base = type.split(';')[0].trim().toLowerCase();
  return (VOICE_AUDIO_TYPES as readonly string[]).includes(base);
}

export interface VoiceSettings {
  /** Tono por contexto (Styles de Wispr Flow). */
  styles: Record<VoiceContext, VoiceTone>;
  /** 'auto' o código ISO-639-1. */
  language: string;
  /** Atajo de mantener para dictar en la web, p. ej. "Alt+Space". */
  shortcut: string;
  /** Mostrar el botón de dictado al enfocar un campo de texto. */
  showBar: boolean;
  /** Modo de limpieza del dictado (web y escritorio). */
  cleanupMode: VoiceCleanupMode;
  /** Cuánto limpia la IA (VOICE_CLEANUP_DEPTHS). */
  cleanupDepth: VoiceCleanupDepth;
  /** Cuánto se espera a la IA (VOICE_CLEANUP_SPEEDS). */
  cleanupSpeed: VoiceCleanupSpeed;
  /** Limpieza con IA (si está apagada, solo reglas: diccionario, muletillas y puntuación). */
  aiCleanup: boolean;
  /** Command Mode: con texto seleccionado, lo que se dice es una instrucción para reescribirlo (apagado por defecto, como Wispr Flow). */
  commandMode: boolean;
  /** Aprender del historial: al corregir un dictado, las palabras cambiadas pasan al diccionario. */
  learnCorrections: boolean;
  /** Aviso antes de cada reunión del calendario (mientras zerosoft está abierto). */
  reminders: boolean;
  /** Minutos antes de la reunión para el aviso. */
  reminderMinutes: number;
  /** Borrar las transcripciones de las reuniones a los N días (0 = nunca). Las notas quedan. */
  retentionDays: number;
  /** Último destino al mandar una nota a Slack (id del canal) y a Notion (página padre y credencial de Flow). */
  slackChannel: string;
  notionParent: string;
  notionCredentialId: string;
}

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  styles: { email: 'formal', chat: 'casual', note: 'neutral', other: 'neutral' },
  language: 'auto',
  shortcut: 'Alt+Space',
  showBar: true,
  cleanupMode: 'per_app',
  cleanupDepth: 'standard',
  cleanupSpeed: 'fast',
  aiCleanup: true,
  commandMode: false,
  learnCorrections: true,
  reminders: true,
  reminderMinutes: 2,
  retentionDays: 0,
  slackChannel: '',
  notionParent: '',
  notionCredentialId: '',
};

export const VOICE_REMINDER_MINUTES = [1, 2, 5, 10] as const;
/** Opciones de borrado automático de transcripciones (0 = nunca). */
export const VOICE_RETENTION_DAYS = [0, 1, 7, 30, 90, 365] as const;

/** Tono con el que se limpia un dictado según el modo; null = sin limpieza (raw). */
export function dictationTone(settings: Pick<VoiceSettings, 'cleanupMode' | 'styles'>, context: VoiceContext): VoiceTone | null {
  if (settings.cleanupMode === 'raw') return null;
  if (settings.cleanupMode === 'formal') return 'formal';
  if (settings.cleanupMode === 'clean') return 'neutral';
  return settings.styles[context];
}

/** Ajustes del workspace (los administra un admin). */
export interface VoiceWorkspaceSettings {
  /** Tope de días para las transcripciones de todo el workspace (0 = sin tope; cada persona puede elegir menos). */
  retentionDays: number;
}

export const DEFAULT_VOICE_WORKSPACE_SETTINGS: VoiceWorkspaceSettings = { retentionDays: 0 };

/** Días efectivos: el menor entre la persona y el workspace (0 = sin borrado). */
export function effectiveRetentionDays(personDays: number, workspaceDays: number): number {
  const vals = [personDays, workspaceDays].filter((d) => d > 0);
  return vals.length ? Math.min(...vals) : 0;
}

export const VOICE_SHORTCUTS = ['Alt+Space', 'Ctrl+Space', 'Alt+D', 'Ctrl+Shift+Space'] as const;

export interface VoiceSessionSummary {
  id: string;
  kind: 'dictation' | 'meeting';
  title: string;
  status: 'recording' | 'processing' | 'done' | 'error';
  capture: string;
  context: string;
  sourceApp: string;
  text: string;
  durationMs: number;
  words: number;
  templateKey: string;
  calBookingId: string | null;
  contactId: string | null;
  folderId: string | null;
  startedAt: string;
  endedAt: string | null;
  updatedAt: string;
  /** Fragmento que coincidió con la búsqueda (transcripción o notas). */
  match?: string;
  /** Tiene un link para compartir activo. */
  shared?: boolean;
}

export interface VoiceSegment {
  id: string;
  source: VoiceSource;
  seq: number;
  speaker: string;
  startMs: number;
  endMs: number;
  text: string;
}

export interface VoiceEnhancedPoint {
  text: string;
  /** De dónde salió: lo que escribió la persona o la transcripción. */
  source: 'mine' | 'transcript';
  /** 1 = viñeta adentro de la anterior (un detalle). */
  level?: 0 | 1;
}

export interface VoiceEnhanced {
  summary: string;
  sections: Array<{ heading: string; points: VoiceEnhancedPoint[] }>;
  decisions: string[];
  actionItems: Array<{ text: string; owner: string; due: string }>;
  /** Lo que ya se creó con los próximos pasos (para no crearlo dos veces). */
  sent?: { track?: Array<{ id: string; label: string }>; crm?: Array<{ id: string; label: string }> };
}

export interface VoiceChatMessage {
  role: 'user' | 'assistant';
  text: string;
  at: string;
  /** Conversación dentro de la reunión ("Nuevo chat" abre otra); sin valor, la primera. */
  thread?: string;
}

/** Modelos del chat: rápido (el del asistente) o a fondo (el de la suite). */
export type VoiceChatModel = 'fast' | 'deep';

/** Archivo de texto que se adjunta a una pregunta (no se guarda: va como contexto). */
export interface VoiceChatAttachment {
  name: string;
  text: string;
}

export const VOICE_ATTACHMENT_MAX_CHARS = 60_000;

export interface VoiceSessionDetail extends VoiceSessionSummary {
  rawText: string;
  language: string;
  speakers: Record<string, string>;
  crmActivityId: string | null;
  docsPageId: string | null;
  noteId: string | null;
  error: string;
  /** Nota con IA en cola o armándose después de cortar la grabación. */
  notesStatus: '' | 'queued' | 'running' | 'done' | 'error';
  /** Pestaña o dispositivo que tomó la grabación y si sigue latiendo. */
  recorderId: string | null;
  recorderLive: boolean;
  segments: VoiceSegment[];
  myNotes: string;
  enhanced: VoiceEnhanced | null;
  enhancedAt: string | null;
  chat: VoiceChatMessage[];
  attendees: VoiceAttendee[];
  /** Evento del calendario de donde salió ("cal:<id>", "google:<id>", "outlook:<id>"). */
  eventKey: string | null;
  /** La transcripción se borró sola por la retención (las notas quedan). */
  transcriptDeletedAt: string | null;
  brief: VoiceBrief | null;
  followup: VoiceFollowup | null;
}

export interface VoiceAttendee {
  name: string;
  email: string;
}

/** Brief antes de la reunión: lo hablado antes con las mismas personas. */
export interface VoiceBrief {
  summary: string;
  openItems: string[];
  meetings: Array<{ id: string; title: string; startedAt: string }>;
  at: string;
}

/** Borrador del email de seguimiento. */
export interface VoiceFollowup {
  to: string[];
  subject: string;
  body: string;
  at: string;
  /** Se mandó desde el buzón de la persona. */
  sentAt?: string;
}

export interface VoiceFolder {
  id: string;
  name: string;
  parentId: string | null;
  count: number;
}

export const VOICE_FOLDERS_MAX = 200;
export const VOICE_PROMPTS_MAX = 100;

export type VoicePromptKind = 'recipe' | 'transform';

/** Recipe (prompt guardado para una o varias reuniones) o transform (reescritura guardada para el dictado). */
export interface VoicePrompt {
  id: string;
  kind: VoicePromptKind;
  name: string;
  prompt: string;
  shared: boolean;
  /** De otra persona del workspace (compartido con el equipo): se usa pero no se edita. */
  mine: boolean;
  builtin: boolean;
}

/** Recipes y transforms de fábrica (el texto vive en messages/<locale>/voice.json › prompts). */
export const VOICE_BUILTIN_RECIPES = ['action_items', 'follow_up', 'my_commitments', 'objections', 'coach', 'todos', 'longer', 'tldr'] as const;
export const VOICE_BUILTIN_TRANSFORMS = ['shorter', 'formal', 'friendly', 'bullets', 'translate_en'] as const;

export type VoiceShareAccess = 'workspace' | 'people' | 'anyone';

export interface VoiceShareInfo {
  token: string;
  access: VoiceShareAccess;
  includeTranscript: boolean;
  people: Array<{ id: string; name: string | null; email: string }>;
  createdAt: string;
}

/** Evento del calendario (Cal, Google u Outlook) para tomar notas. */
export interface VoiceCalendarEvent {
  key: string;
  provider: 'cal' | 'google' | 'outlook';
  title: string;
  startsAt: string;
  endsAt: string;
  attendees: VoiceAttendee[];
  meetingUrl: string | null;
  /** Reunión de Voice ya creada para este evento. */
  sessionId: string | null;
  /** Solo si se pidieron (la agenda de Inbox): las fechas de un evento de todo el día, `end` exclusivo. */
  allDay?: { start: string; end: string };
}

export interface VoiceDictionaryEntry {
  id: string;
  kind: VoiceDictionaryKind;
  phrase: string;
  replacement: string;
  /** Del diccionario del equipo (lo carga un admin; lo usa todo el workspace). */
  shared?: boolean;
}

export interface VoiceTemplate {
  id: string;
  name: string;
  instructions: string;
  builtin: boolean;
}

/** Clave del hablante en el mapa de nombres: "me", "them" o "them:<n>". */
export function speakerKey(source: VoiceSource, speaker: string): string {
  if (source === 'me') return 'me';
  return speaker ? `${source}:${speaker}` : source;
}

export function countWords(text: string): number {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}

/** "Alt+Space" → piezas para comparar con un KeyboardEvent. */
export function parseShortcut(raw: string): { alt: boolean; ctrl: boolean; shift: boolean; meta: boolean; code: string } {
  const parts = raw.split('+').map((p) => p.trim().toLowerCase());
  const key = parts[parts.length - 1] || 'space';
  const code = key === 'space' ? 'Space' : key.length === 1 ? `Key${key.toUpperCase()}` : key;
  return {
    alt: parts.includes('alt') || parts.includes('option'),
    ctrl: parts.includes('ctrl') || parts.includes('control'),
    shift: parts.includes('shift'),
    meta: parts.includes('meta') || parts.includes('cmd'),
    code,
  };
}

/** Contexto de dictado según la ruta de la app (si el campo no lo declara con data-voice-context). */
export function contextForPath(path: string): VoiceContext {
  const p = path.replace(/^\/(en|es|pt)(?=\/)/, '');
  if (/^\/app\/(chat|groups|talk)\b/.test(p)) return 'chat';
  if (/^\/app\/crm\/(email|sequences|inbox)\b/.test(p)) return 'email';
  if (/^\/app\/(docs|notes|track|voice|board)\b/.test(p)) return 'note';
  return 'other';
}

/** Duración "m:ss" o "h:mm:ss". */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
