/**
 * Send: tarjeta de contacto de quien manda (el "Contact Card" de DocSend). Cada
 * persona arma la suya en Ajustes; el visor la muestra en los links que esa
 * persona armó, recién cuando quien abre pasó los pasos del link. Server-only
 * salvo los helpers puros.
 */
import { getDb } from '../db';
import { nowIso, SendError } from './types';

export const MAX_TAGLINE = 80;
export const MAX_PHONE = 30;
export const MAX_LINKEDIN = 300;

/** Lo que cada persona guarda. El nombre y el email salen de su cuenta. */
export interface ContactCard {
  enabled: boolean;
  tagline: string;
  phone: string;
  linkedinUrl: string;
  showEmail: boolean;
}

/** Lo que ve quien abre el link. Vacío, un dato no se muestra. */
export interface ViewerContact {
  name: string;
  initials: string;
  tagline: string;
  email: string;
  phone: string;
  /** tel: con el + y los dígitos. */
  phoneHref: string;
  linkedinUrl: string;
  photoUrl: string;
}

export const EMPTY_CONTACT_CARD: ContactCard = { enabled: false, tagline: '', phone: '', linkedinUrl: '', showEmail: true };

const squash = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/** Teléfono escrito como lo escribe la gente: dígitos, espacios, +, guiones, puntos y paréntesis. */
export function cleanPhone(v: unknown): string {
  const s = squash(v);
  if (!s) return '';
  const digits = s.replace(/\D/g, '');
  if (s.length > MAX_PHONE || !/^\+?[\d\s().-]+$/.test(s) || digits.length < 4 || digits.length > 20) throw new SendError('invalid_phone', 400);
  return s;
}

/** Para el href tel: solo el + inicial y los dígitos. */
export function telHref(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits ? `tel:${phone.trim().startsWith('+') ? '+' : ''}${digits}` : '';
}

/** Perfil de LinkedIn por https; sin esquema se toma como https. Otro sitio no entra. */
export function cleanLinkedin(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) return '';
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`);
  } catch {
    throw new SendError('invalid_linkedin', 400);
  }
  const host = u.hostname.toLowerCase();
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password || u.port || !(host === 'linkedin.com' || host.endsWith('.linkedin.com'))) {
    throw new SendError('invalid_linkedin', 400);
  }
  u.protocol = 'https:';
  const out = u.toString();
  if (out.length > MAX_LINKEDIN) throw new SendError('invalid_linkedin', 400);
  return out;
}

export function cleanContactCard(input: { enabled?: unknown; tagline?: unknown; phone?: unknown; linkedinUrl?: unknown; showEmail?: unknown }): ContactCard {
  const tagline = squash(input.tagline);
  if (tagline.length > MAX_TAGLINE) throw new SendError('invalid_tagline', 400);
  return {
    enabled: input.enabled === true,
    tagline,
    phone: cleanPhone(input.phone),
    linkedinUrl: cleanLinkedin(input.linkedinUrl),
    showEmail: input.showEmail !== false,
  };
}

/** Dos letras para el círculo cuando no hay foto. */
export function initialsOf(name: string): string {
  const words = name
    .replace(/@.*$/, '')
    .split(/[\s._-]+/)
    .filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words.slice(0, 1);
  return letters
    .map((w) => Array.from(w)[0] ?? '')
    .join('')
    .toUpperCase();
}

type Row = { enabled: number; tagline: string; phone: string; linkedin_url: string; show_email: number };

export async function getContactCard(workspaceId: string, userId: string): Promise<ContactCard> {
  const r = (await getDb().prepare('SELECT enabled, tagline, phone, linkedin_url, show_email FROM send_contact_cards WHERE workspace_id = ? AND user_id = ?').get(workspaceId, userId)) as Row | undefined;
  if (!r) return { ...EMPTY_CONTACT_CARD };
  return { enabled: !!Number(r.enabled), tagline: r.tagline, phone: r.phone, linkedinUrl: r.linkedin_url, showEmail: !!Number(r.show_email) };
}

export async function saveContactCard(workspaceId: string, userId: string, card: ContactCard): Promise<void> {
  await getDb()
    .prepare(
      `INSERT INTO send_contact_cards (workspace_id, user_id, enabled, tagline, phone, linkedin_url, show_email, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (workspace_id, user_id) DO UPDATE SET enabled = excluded.enabled, tagline = excluded.tagline, phone = excluded.phone,
         linkedin_url = excluded.linkedin_url, show_email = excluded.show_email, updated_at = excluded.updated_at`,
    )
    .run(workspaceId, userId, card.enabled ? 1 : 0, card.tagline, card.phone, card.linkedinUrl, card.showEmail ? 1 : 0, nowIso());
}

/** Tarjeta que ve quien abre un link de esta persona, o null si la tiene apagada. */
export async function viewerContact(workspaceId: string, userId: string): Promise<ViewerContact | null> {
  const card = await getContactCard(workspaceId, userId);
  if (!card.enabled) return null;
  const u = (await getDb().prepare('SELECT name, email, image FROM users WHERE id = ?').get(userId)) as { name: string | null; email: string; image: string | null } | undefined;
  if (!u) return null;
  const name = squash(u.name) || u.email.split('@')[0];
  // El visor solo carga imágenes por https (CSP).
  const photoUrl = u.image && /^https:\/\//i.test(u.image) ? u.image : '';
  return { name, initials: initialsOf(name), tagline: card.tagline, email: card.showEmail ? u.email : '', phone: card.phone, phoneHref: telHref(card.phone), linkedinUrl: card.linkedinUrl, photoUrl };
}
