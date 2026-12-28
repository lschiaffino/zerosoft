/**
 * Send: tipos y reglas puras (sin base), para que los tests las prueben solas.
 *
 * Reglas que importan:
 * - Orden de los pasos de un link: código de acceso, email, verificación,
 *   lista de permitidos o bloqueados, acuerdo. Primero el código: sin él, nadie
 *   manda mails de verificación ni prueba emails contra la lista.
 * - Un email escrito es declarado. Solo un código recibido lo verifica. Una lista
 *   de permitidos exige verificación: sin ella, alcanza con escribir un email de
 *   la lista.
 * - El tiempo por página lo mide el navegador con la pestaña visible; el servidor
 *   no acepta más segundos que los que pasaron entre dos avisos.
 */
import { createHash, randomBytes } from 'crypto';

export type VersionKind = 'pdf' | 'word' | 'slides' | 'video' | 'docs';
export type VersionStatus = 'uploading' | 'processing' | 'ready' | 'failed';
export type AccessMode = 'none' | 'allow' | 'block';
export type GateStep = 'passcode' | 'email' | 'verify' | 'denied' | 'agree' | 'nda';

/** Parte de subida y de lectura: entra en una función de Vercel (corta el cuerpo en 4,5 MB). */
export const PART_BYTES = 4 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 100 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 1024 * 1024 * 1024;
export const MAX_PAGES = 500;
export const SESSION_DAYS = 14;
export const CODE_MINUTES = 15;
export const CODE_ATTEMPTS = 5;
/** Sin aviso durante este tiempo, el regreso cuenta como una visita nueva. */
export const VISIT_GAP_MS = 30 * 60_000;
/** "Leyendo ahora": hubo un aviso en este rango. */
export const LIVE_WINDOW_MS = 25_000;
/** Primer aviso: lo manda el navegador tras 3 s visibles. Antes de eso no hay visita. */
export const MIN_FIRST_SECONDS = 2;
export const MAX_DELTA_PER_PING = 120;
/** Margen total entre el reloj del navegador y el del servidor. No se suma aviso por aviso. */
export const CLOCK_SLACK_SEC = 1.5;
/** Tope del primer aviso: lo que un navegador pudo juntar antes de crear la visita. */
export const MAX_FIRST_CLAIM = 15;
/** Avisos a quien mandó el link: tantos por hora y por link; el resto va en un resumen. */
export const ALERTS_PER_HOUR = 3;
export const ALERT_WINDOW_MS = 3_600_000;
/** Video: partes de hasta 10 s, y no más de 120 tramos por video. */
export const VIDEO_BUCKET_SEC = 10;
export const MAX_VIDEO_BUCKETS = 120;

export class SendError extends Error {
  constructor(
    public code: string,
    public status = 400,
    public detail?: Record<string, unknown>,
  ) {
    super(code);
  }
}

export interface SendActor {
  /** Workspace (id del owner). */
  ws: string;
  /** Persona real. */
  person: string;
  admin: boolean;
  email: string;
  name: string;
}

export const newId = (prefix: string) => `${prefix}_${randomBytes(12).toString('base64url')}`;
export const nowIso = () => new Date().toISOString();

// ---------- Tokens ----------

/** Link: 192 bits al azar en base64url (32 caracteres). */
export const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;
export const newToken = () => randomBytes(24).toString('base64url');
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const hashCode = (sessionId: string, code: string) => createHash('sha256').update(`${sessionId}:${code}`).digest('hex');

export function newCode(): string {
  // Seis dígitos parejos: el rango múltiplo de 10^6 evita sesgo.
  const max = Math.floor(0x100000000 / 1_000_000) * 1_000_000;
  let n = 0;
  do {
    n = randomBytes(4).readUInt32BE(0);
  } while (n >= max);
  return String(n % 1_000_000).padStart(6, '0');
}

export const sessionCookie = (linkId: string) => `zs_send_${linkId.replace(/[^\w]/g, '')}`;

// ---------- Emails y listas ----------

import { matchesAccessList } from './access-list';
export { cleanAccessList, entriesFromCsv, MAX_ACCESS_CSV_BYTES, MAX_ACCESS_ENTRIES, matchesAccessList, normalizeAccessEntry, normalizeEmail } from './access-list';

export function accessAllowed(mode: AccessMode, entries: readonly string[], email: string | null): boolean {
  if (mode === 'none') return true;
  if (!email) return false;
  const hit = matchesAccessList(entries, email);
  return mode === 'allow' ? hit : !hit;
}

// ---------- Pasos del link ----------

export interface LinkRules {
  require_email: number | boolean;
  verify_email: number | boolean;
  passcode_hash: string | null;
  access_mode: string;
  access_list: string;
  watermark: number | boolean;
  nda_template_id: string | null;
  /** Texto del acuerdo de un clic; vacío o ausente, el link no lo pide. */
  agreement_text?: string | null;
  /** Espacio con acceso por persona: los emails de la lista. Sin lista, undefined. */
  space_emails?: readonly string[];
}

export interface SessionState {
  passcode_ok: number | boolean;
  email: string | null;
  email_verified: number | boolean;
  nda_signed_at: string | null;
  agreed_at?: string | null;
}

export function parseAccessList(raw: string | null | undefined): string[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Un watermark con el email, la lista y los acuerdos necesitan un email: se pide aunque el link no lo marque. */
export function linkNeedsEmail(l: LinkRules): boolean {
  return Boolean(l.require_email || l.verify_email || l.watermark || l.nda_template_id || hasAgreement(l) || l.access_mode !== 'none' || l.space_emails);
}

// ---------- Acuerdo de un clic ----------

/** Tope del texto del acuerdo: una cláusula de confidencialidad entra holgada. */
export const MAX_AGREEMENT_CHARS = 5000;

export function hasAgreement(l: Pick<LinkRules, 'agreement_text'>): boolean {
  return Boolean(l.agreement_text && l.agreement_text.trim());
}

/**
 * Texto del acuerdo como se guarda: saltos de línea parejos, sin espacios de más
 * al final de cada línea ni líneas vacías de más. Vacío, el link no lo pide.
 */
export function cleanAgreement(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const text = raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (text.length > MAX_AGREEMENT_CHARS) throw new SendError('agreement_too_long', 400);
  return text;
}

/**
 * Lo que depende de quién es la persona se verifica: una lista de permitidos o un
 * acceso por persona se esquivarían escribiendo un email de la lista, y un acuerdo
 * se firmaría a nombre de otro.
 */
export function linkNeedsVerify(l: LinkRules): boolean {
  return Boolean(l.verify_email || l.access_mode === 'allow' || l.nda_template_id || l.space_emails);
}

/** El primer paso que falta, o null si la sesión puede ver el contenido. */
export function nextGate(l: LinkRules, s: SessionState | null): GateStep | null {
  if (l.passcode_hash && !s?.passcode_ok) return 'passcode';
  if (linkNeedsEmail(l) && !s?.email) return 'email';
  if (linkNeedsVerify(l) && !s?.email_verified) return 'verify';
  const mode = (l.access_mode === 'allow' || l.access_mode === 'block' ? l.access_mode : 'none') as AccessMode;
  if (mode !== 'none' && !accessAllowed(mode, parseAccessList(l.access_list), s?.email ?? null)) return 'denied';
  // Con acceso por persona, quien no está en la lista no entra.
  if (l.space_emails && !(s?.email && l.space_emails.includes(s.email))) return 'denied';
  // El acuerdo de un clic va antes que el de Sign: es el más liviano de los dos.
  if (hasAgreement(l) && !s?.agreed_at) return 'agree';
  if (l.nda_template_id && !s?.nda_signed_at) return 'nda';
  return null;
}

export type LinkState = 'active' | 'disabled' | 'expired';

export function linkState(l: { disabled_at: string | null; expires_at: string | null }, now = new Date()): LinkState {
  if (l.disabled_at) return 'disabled';
  if (l.expires_at && new Date(l.expires_at).getTime() <= now.getTime()) return 'expired';
  return 'active';
}

// ---------- Tiempo y páginas ----------

/**
 * Segundos que se aceptan de un aviso: nunca más de los que pasaron en el reloj del
 * servidor desde que empezó la visita, sumando lo ya contado. Mandar muchos avisos
 * no agrega tiempo.
 */
export function acceptedSeconds(claimed: number, o: { elapsedSec: number; usedSec: number; baseSec: number }): number {
  if (!Number.isFinite(claimed) || claimed <= 0) return 0;
  const left = Math.max(0, o.elapsedSec) + o.baseSec + CLOCK_SLACK_SEC - o.usedSec;
  return Math.round(Math.max(0, Math.min(claimed, MAX_DELTA_PER_PING, left)) * 10) / 10;
}

/** Primer aviso de una visita: lo que el navegador pudo juntar desde que abrió la sesión. */
export function firstClaim(claimed: number, sinceSessionSec: number): number {
  if (!Number.isFinite(claimed) || claimed <= 0) return 0;
  return Math.round(Math.max(0, Math.min(claimed, MAX_FIRST_CLAIM, Math.max(0, sinceSessionSec) + CLOCK_SLACK_SEC)) * 10) / 10;
}

/** Reparte el total aceptado entre las páginas informadas, sin pasarse. */
export function scaleDeltas(deltas: ReadonlyArray<{ page: number; seconds: number }>, cap: number): Array<{ page: number; seconds: number }> {
  const clean = deltas.filter((d) => Number.isInteger(d.page) && d.page >= 1 && Number.isFinite(d.seconds) && d.seconds > 0);
  const total = clean.reduce((n, d) => n + d.seconds, 0);
  if (total <= 0) return [];
  const f = total > cap ? cap / total : 1;
  return clean.map((d) => ({ page: d.page, seconds: Math.round(d.seconds * f * 10) / 10 })).filter((d) => d.seconds > 0);
}

export function completionPct(seen: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.round((seen / total) * 100));
}

export function videoBuckets(durationSec: number): { bucketSec: number; pages: number } {
  const d = Math.max(1, Math.ceil(durationSec));
  const bucketSec = Math.max(VIDEO_BUCKET_SEC, Math.ceil(d / MAX_VIDEO_BUCKETS));
  return { bucketSec, pages: Math.ceil(d / bucketSec) };
}

// ---------- Reenvíos ----------

/**
 * Un link con destinatario se abrió con otro email. En un link sin destinatario
 * (una campaña) muchos emails es lo esperado. Es un indicio: un email escrito sin
 * verificar puede ser de cualquiera.
 */
export function isForwarded(recipient: string | null, email: string | null): boolean {
  return Boolean(email && recipient && recipient.toLowerCase() !== email);
}

// ---------- Links dentro de un documento ----------

/** Un link de una página: posición en fracciones de la página, y adónde va. */
export interface PageLink {
  x: number;
  y: number;
  w: number;
  h: number;
  url?: string;
  page?: number;
}

export const MAX_LINKS_PER_PAGE = 200;

/** Solo web y email: un javascript: o un file: de un PDF no llega al visor. */
export function safeLinkUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 2000) return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Lo que viene del render, revisado: dentro de la página, con destino válido, y con tope. */
export function cleanPageLinks(raw: unknown, pageCount: number): PageLink[] {
  if (!Array.isArray(raw)) return [];
  const out: PageLink[] = [];
  const unit = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null);
  for (const r of raw) {
    if (out.length >= MAX_LINKS_PER_PAGE) break;
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const x = unit(o.x);
    const y = unit(o.y);
    const w = unit(o.w);
    const h = unit(o.h);
    if (x === null || y === null || !w || !h) continue;
    const url = o.url !== undefined ? safeLinkUrl(o.url) : null;
    const page = Number.isInteger(o.page) && (o.page as number) >= 1 && (o.page as number) <= pageCount ? (o.page as number) : null;
    if (!url && !page) continue;
    out.push({ x, y, w: Math.min(w, 1 - x), h: Math.min(h, 1 - y), ...(url ? { url } : { page: page! }) });
  }
  return out;
}

// ---------- Archivos ----------

export function sniffKind(head: Uint8Array, name: string, mime: string): VersionKind | null {
  const ascii = String.fromCharCode(...head.subarray(0, 12));
  const n = name.toLowerCase();
  // PDF: la firma puede venir con basura antes (hasta 1 KB, como leen los lectores).
  if (Buffer.from(head.subarray(0, 1024)).includes('%PDF-')) return 'pdf';
  if (ascii.startsWith('PK\x03\x04')) {
    if (n.endsWith('.docx')) return 'word';
    if (n.endsWith('.pptx')) return 'slides';
    return null;
  }
  const video = /^video\/(mp4|webm|quicktime)$/.test(mime) || /\.(mp4|webm|mov|m4v)$/.test(n);
  if (video && (ascii.slice(4, 8) === 'ftyp' || (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3))) return 'video';
  return null;
}

/** Tipo que el reproductor entiende, según los bytes. */
export function videoMime(head: Uint8Array): string {
  if (head[0] === 0x1a && head[1] === 0x45) return 'video/webm';
  const brand = String.fromCharCode(...head.subarray(8, 12));
  return brand.startsWith('qt') ? 'video/quicktime' : 'video/mp4';
}

// ---------- Clientes ----------

/** Herramientas y librerías, no una persona con un navegador. */
const SCRIPTED_UA = /\b(curl|wget|httpie|python-requests|python-urllib|aiohttp|httpx|node-fetch|undici|axios|got|okhttp|go-http-client|java\/|libwww|scrapy|postman|insomnia|ruby|php\/|powershell|winhttp)\b/i;

export function isScriptedUserAgent(ua: string): boolean {
  return SCRIPTED_UA.test(ua);
}

// ---------- Marca ----------

export function safeBrandColor(v: unknown): string {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : '';
}

export function safeHttpUrl(v: unknown): string {
  if (typeof v !== 'string' || !v.trim()) return '';
  try {
    const u = new URL(v.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

// ---------- Nota interna ----------

/** Tope de la nota interna de un documento. */
export const MAX_NOTES_CHARS = 2000;

/** Nota interna como se guarda: saltos de línea parejos y sin espacios al final. Vacía, sin nota. */
export function cleanNotes(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const text = raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (text.length > MAX_NOTES_CHARS) throw new SendError('notes_too_long', 400);
  return text;
}

/** Primera línea de la nota, para la lista: corta y sin saltos. */
export function notesPreview(notes: string, max = 120): string {
  const first = notes.split('\n').find((l) => l.trim()) ?? '';
  const line = first.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

// ---------- Botón del visor ----------

export const MAX_BUTTON_LABEL = 40;

/**
 * Botón propio de un link: van los dos o ninguno. La URL es web (http o https),
 * nunca javascript: ni un archivo local. Vacíos, el link no tiene botón.
 */
export function cleanLinkButton(label: unknown, url: unknown): { label: string; url: string } {
  const l = typeof label === 'string' ? label.replace(/\s+/g, ' ').trim() : '';
  const rawUrl = typeof url === 'string' ? url.trim() : '';
  if (!l && !rawUrl) return { label: '', url: '' };
  if (!l || l.length > MAX_BUTTON_LABEL) throw new SendError('invalid_button_label', 400);
  // Sin esquema se toma como https: es lo que alguien escribe ("acme.com/demo").
  const withScheme = rawUrl && !/^[a-z][a-z0-9+.-]*:/i.test(rawUrl) ? `https://${rawUrl}` : rawUrl;
  const u = rawUrl.length <= 2000 ? safeHttpUrl(withScheme) : '';
  if (!u) throw new SendError('invalid_button_url', 400);
  return { label: l, url: u };
}

// ---------- Dispositivo ----------

export function deviceKind(type: string | undefined): 'mobile' | 'tablet' | 'desktop' {
  return type === 'mobile' || type === 'wearable' ? 'mobile' : type === 'tablet' ? 'tablet' : 'desktop';
}
