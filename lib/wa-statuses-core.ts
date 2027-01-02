/**
 * Estados de WhatsApp (historias de 24 h) en Lines y en Inbox: tipos y lógica sin base, para el servidor, la pantalla
 * (components/wa-status) y los tests. Lo que toca la base está en lib/wa-statuses.ts.
 */

export type StatusApp = 'lines' | 'inbox';
export type StatusKind = 'text' | 'image' | 'video';

/** Un estado vence 24 h después de publicado, como en WhatsApp. */
export const STATUS_TTL_MS = 24 * 60 * 60 * 1000;

/** Cuánto se ve un estado de texto o una foto antes de pasar al siguiente (un video dura lo que dura). */
export const STATUS_SLIDE_MS = 6000;

/** El largo máximo de un estado de texto propio (WhatsApp corta en 700). */
export const STATUS_TEXT_MAX = 700;

/** Los fondos para un estado de texto propio (los de WhatsApp, con texto blanco legible encima). */
export const STATUS_BACKGROUNDS = ['#1f7a5c', '#5a3d8a', '#2f5d8a', '#8a3d3d', '#7a5c1f', '#3d3d3d'] as const;

export interface StatusItem {
  id: string;
  kind: StatusKind;
  body: string;
  bg: string;
  /** La ruta para ver la foto o el video ('' si es de texto o no se puede bajar). */
  mediaUrl: string;
  mediaType: string;
  postedAt: string;
  expiresAt: string;
  viewed: boolean;
}

export interface StatusPerson {
  /** Teléfono (dígitos), "<dígitos>@lid" o "me". */
  author: string;
  name: string;
  avatar: string;
  /** Línea o cuenta de donde vino (una persona puede estar en dos: va una vez por cada una). */
  accountId: string;
  items: StatusItem[];
  /** Todos vistos: va a "Vistos". */
  allViewed: boolean;
  lastAt: string;
}

export interface StatusList {
  mine: StatusPerson | null;
  recent: StatusPerson[];
  viewed: StatusPerson[];
}

export interface StatusRow {
  id: string;
  account_id: string;
  author: string;
  author_name: string;
  from_me: number;
  kind: string;
  body: string;
  bg: string;
  media_type: string;
  media_ref: string;
  posted_at: string;
  expires_at: string;
  viewed_at: string | null;
  contact_name?: string | null;
  contact_avatar?: string | null;
}

/** Un fondo #rrggbb válido, o el primero de la lista. */
export function statusBg(raw: unknown): string {
  return typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : STATUS_BACKGROUNDS[0];
}

/** Cuándo vence un estado publicado a esa hora (ISO). */
export function statusExpiry(postedAt: string): string {
  return new Date(Date.parse(postedAt) + STATUS_TTL_MS).toISOString();
}

/** El nombre a mostrar de quien lo publicó: el de la libreta o el chat, el de perfil, o el teléfono. */
export function authorLabel(row: Pick<StatusRow, 'author' | 'author_name' | 'contact_name'>): string {
  const named = (row.contact_name ?? '').trim() || row.author_name.trim();
  if (named) return named;
  if (/^\d+$/.test(row.author)) return `+${row.author}`;
  return '';
}

/**
 * Filas vigentes (ya filtradas por vencimiento) → la lista de la pantalla: los propios arriba, después quienes
 * tienen algo sin ver (lo más nuevo primero) y al final quienes ya se vieron completos. Cada persona con sus estados
 * en el orden en que los publicó. `media` arma la ruta de la foto o el video de un estado.
 */
export function groupStatuses(rows: StatusRow[], media: (row: StatusRow) => string, fallbackName: string): StatusList {
  const byKey = new Map<string, StatusPerson>();
  const sorted = [...rows].sort((a, b) => a.posted_at.localeCompare(b.posted_at) || a.id.localeCompare(b.id));
  let mine: StatusPerson | null = null;
  for (const r of sorted) {
    const item: StatusItem = {
      id: r.id,
      kind: r.kind === 'image' || r.kind === 'video' ? r.kind : 'text',
      body: r.body,
      bg: r.kind === 'text' ? statusBg(r.bg) : '',
      mediaUrl: r.kind !== 'text' && r.media_ref ? media(r) : '',
      mediaType: r.media_type,
      postedAt: r.posted_at,
      expiresAt: r.expires_at,
      viewed: r.from_me === 1 || !!r.viewed_at,
    };
    if (r.from_me === 1) {
      mine ??= { author: 'me', name: '', avatar: '', accountId: r.account_id, items: [], allViewed: true, lastAt: r.posted_at };
      mine.items.push(item);
      mine.lastAt = r.posted_at;
      continue;
    }
    const key = `${r.account_id}\u0000${r.author}`;
    let p = byKey.get(key);
    if (!p) {
      p = { author: r.author, name: authorLabel(r) || fallbackName, avatar: r.contact_avatar ?? '', accountId: r.account_id, items: [], allViewed: true, lastAt: r.posted_at };
      byKey.set(key, p);
    }
    p.items.push(item);
    p.lastAt = r.posted_at;
    if (!item.viewed) p.allViewed = false;
    // El nombre más reciente que dio su perfil, si no hay uno de la libreta.
    if (!r.contact_name && r.author_name.trim()) p.name = r.author_name.trim();
  }
  const people = [...byKey.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  return { mine, recent: people.filter((p) => !p.allViewed), viewed: people.filter((p) => p.allViewed) };
}

/** El primer estado sin ver de una persona (o el primero, si los vio todos): donde abre el visor. */
export function firstUnviewed(p: StatusPerson): number {
  const i = p.items.findIndex((it) => !it.viewed);
  return i < 0 ? 0 : i;
}
