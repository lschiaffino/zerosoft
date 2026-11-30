/**
 * Inbox: la persona de un hilo de correo, para el panel de al lado (como el de Superhuman): su nombre y dirección,
 * la web de su empresa (el dominio de la dirección, si no es de un correo gratis), sus perfiles y su teléfono
 * leídos de la firma de los correos que te mandó, y los otros hilos con esa dirección.
 *
 * Todo sale de los correos de la bandeja de la persona dueña: no se consulta ningún servicio de afuera. Solo hilos
 * de Gmail propios (getThreadRow tira si no es suyo). Server-only.
 */
import { getDb } from '../db';
import { getThreadRow } from './core';
import { InboxError } from './types';

export type ProfileKind = 'linkedin' | 'x' | 'github' | 'instagram' | 'facebook' | 'youtube' | 'tiktok' | 'calendly' | 'cal';

export interface EmailProfile {
  kind: ProfileKind;
  url: string;
  /** Lo que identifica el perfil en el link ("in/ana-perez", "@ana"). */
  handle: string;
}

export interface EmailPersonThread {
  id: string;
  subject: string;
  lastMessageAt: string | null;
}

export interface EmailPersonDto {
  name: string;
  email: string;
  /** El dominio de su empresa (no uno de correo gratis); '' si no hay. */
  domain: string;
  profiles: EmailProfile[];
  /** Teléfonos de su firma, en dígitos con código de país (para copiar o abrir un chat de WhatsApp). */
  phones: string[];
  /** Otros hilos de correo con esa dirección, el más reciente primero. */
  threads: EmailPersonThread[];
  /** Cuántos hilos hay en total con esa dirección (sin contar este). */
  threadCount: number;
  /** Cuántos correos te mandó y cuántos le mandaste, en todos los hilos. */
  received: number;
  sent: number;
  firstAt: string | null;
}

/** Dominios de correo gratis: no dicen de qué empresa es la persona. */
const FREE_MAIL = new Set([
  'gmail.com',
  'googlemail.com',
  'hotmail.com',
  'hotmail.es',
  'outlook.com',
  'outlook.es',
  'live.com',
  'live.com.ar',
  'msn.com',
  'yahoo.com',
  'yahoo.com.ar',
  'yahoo.com.br',
  'yahoo.es',
  'ymail.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'pm.me',
  'gmx.com',
  'gmx.net',
  'zoho.com',
  'yandex.com',
  'mail.com',
  'uol.com.br',
  'bol.com.br',
  'terra.com.br',
  'fastmail.com',
  'hey.com',
  'qq.com',
]);

/** El dominio de la empresa de una dirección ('' si es de correo gratis o no es una dirección). */
export function companyDomain(email: string): string {
  const at = email.lastIndexOf('@');
  const d = at < 0 ? '' : email.slice(at + 1).trim().toLowerCase();
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) && !FREE_MAIL.has(d) ? d : '';
}

/** El texto propio de un correo: sin la parte citada ("El ... escribió:" y las líneas con ">"). */
export function ownText(body: string): string {
  const lines = body.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (/^(On|El|Em) .{4,200}(wrote|escribió|escreveu):$/.test(l) || (/^>/.test(l) && i > 0) || /^-{2,}\s*(Original Message|Mensaje original|Mensagem original)/i.test(l)) {
      return lines.slice(0, i).join('\n');
    }
  }
  return body;
}

/** Segmentos de ruta que no son una persona (compartir, buscar, la página de inicio...). */
const NOT_A_PROFILE = new Set([
  'share',
  'sharer',
  'sharer.php',
  'intent',
  'home',
  'search',
  'explore',
  'login',
  'signup',
  'hashtag',
  'i',
  'settings',
  'about',
  'privacy',
  'legal',
  'tos',
  'help',
  'watch',
  'results',
  'p',
  'reel',
  'reels',
  'stories',
  'dialog',
  'plugins',
  'feed',
  'notifications',
  'messages',
  'jobs',
  'pulse',
  'posts',
  'events',
  'groups',
  'pages',
  'tr',
]);

const handleOk = (s: string) => /^[\w.-]{2,60}$/.test(s) && !NOT_A_PROFILE.has(s.toLowerCase());

/** Un link a un perfil conocido, o null. */
export function profileOf(raw: string): EmailProfile | null {
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.|mobile\.|[a-z]{2}\.)(?=[a-z0-9-]+\.[a-z]+$)/, '');
  const seg = u.pathname.split('/').filter(Boolean).map((s) => decodeURIComponent(s));
  const first = seg[0] ?? '';
  const make = (kind: ProfileKind, path: string, handle: string): EmailProfile => ({ kind, url: `https://${kind === 'cal' ? 'cal.com' : host}/${path}`, handle });
  switch (host) {
    case 'linkedin.com': {
      if ((first === 'in' || first === 'company' || first === 'school') && seg[1] && handleOk(seg[1])) return make('linkedin', `${first}/${seg[1]}`, `${first}/${seg[1]}`);
      return null;
    }
    case 'x.com':
    case 'twitter.com':
      return first && handleOk(first) && seg.length <= 1 ? { kind: 'x', url: `https://x.com/${first}`, handle: `@${first}` } : null;
    case 'github.com':
      return first && handleOk(first) && seg.length <= 2 && !['orgs', 'topics', 'marketplace', 'sponsors', 'features', 'pricing', 'apps'].includes(first) ? make('github', first, first) : null;
    case 'instagram.com':
      return first && handleOk(first) && seg.length <= 1 ? make('instagram', first, `@${first}`) : null;
    case 'facebook.com':
    case 'fb.com':
      return first && handleOk(first) && seg.length <= 1 && first !== 'profile.php' ? { kind: 'facebook', url: `https://facebook.com/${first}`, handle: first } : null;
    case 'youtube.com': {
      if (first.startsWith('@') && handleOk(first.slice(1))) return make('youtube', first, first);
      if ((first === 'c' || first === 'channel' || first === 'user') && seg[1] && handleOk(seg[1])) return make('youtube', `${first}/${seg[1]}`, seg[1]);
      return null;
    }
    case 'tiktok.com':
      return first.startsWith('@') && handleOk(first.slice(1)) ? make('tiktok', first, first) : null;
    case 'calendly.com':
      return first && handleOk(first) ? make('calendly', seg.slice(0, 2).join('/'), seg.slice(0, 2).join('/')) : null;
    case 'cal.com':
      return first && handleOk(first) ? make('cal', seg.slice(0, 2).join('/'), seg.slice(0, 2).join('/')) : null;
    default:
      return null;
  }
}

const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"'()]+|\b(?:linkedin\.com|x\.com|twitter\.com|github\.com|instagram\.com|calendly\.com|cal\.com|tiktok\.com|youtube\.com)\/[^\s<>"'()]+/gi;

/** Los perfiles en el texto propio de un correo, sin repetir. */
export function profilesIn(text: string): EmailProfile[] {
  const out: EmailProfile[] = [];
  for (const m of text.match(URL_RE) ?? []) {
    const p = profileOf(m.replace(/[).,;:!?\]>]+$/, ''));
    if (p && !out.some((o) => o.url.toLowerCase() === p.url.toLowerCase())) out.push(p);
  }
  return out;
}

/**
 * Teléfonos de la firma: un número con "+" y código de país (8 a 15 dígitos) o un link de wa.me, en las últimas
 * líneas del texto propio (donde va la firma). Sin "+" no se toma: puede ser un número de pedido o de cuenta.
 */
export function phonesIn(text: string): string[] {
  const out: string[] = [];
  const add = (digits: string) => {
    if (digits.length >= 8 && digits.length <= 15 && !out.includes(digits)) out.push(digits);
  };
  for (const m of text.matchAll(/\bwa\.me\/(\d{8,15})\b/gi)) add(m[1]);
  const tail = text.split('\n').slice(-15).join('\n');
  for (const m of tail.matchAll(/(?<![\w+])\+\s?\d[\d\s().-]{6,20}\d/g)) add(m[0].replace(/\D/g, ''));
  return out.slice(0, 3);
}

/** La persona de un hilo de correo de la dueña. */
export async function emailPerson(owner: string, threadId: string): Promise<EmailPersonDto> {
  const thread = await getThreadRow(owner, threadId);
  if (thread.channel !== 'gmail') throw new InboxError('not_found', 404);
  const email = (thread.handle ?? '').trim().toLowerCase();
  const db = getDb();
  if (!email.includes('@')) {
    return { name: thread.title, email: '', domain: '', profiles: [], phones: [], threads: [], threadCount: 0, received: 0, sent: 0, firstAt: null };
  }
  // Los hilos de correo con esa dirección: como persona del hilo, o como quien escribió algún correo.
  const threadRows = (await db
    .prepare(
      `SELECT t.id, t.title, t.last_message_at,
              (SELECT m.subject FROM inbox_messages m WHERE m.thread_id = t.id AND m.subject <> '' ORDER BY m.sent_at DESC LIMIT 1) AS subject
         FROM inbox_threads t
        WHERE t.owner_id = ? AND t.channel = 'gmail' AND t.removed_at IS NULL AND t.id <> ?
          AND (LOWER(t.handle) = ? OR t.id IN (SELECT m2.thread_id FROM inbox_messages m2 WHERE m2.owner_id = ? AND LOWER(m2.sender_handle) = ?))
        ORDER BY t.last_message_at DESC
        LIMIT 50`,
    )
    .all(owner, thread.id, email, owner, email)) as Array<{ id: string; title: string; last_message_at: string | null; subject: string | null }>;
  // Lo que te mandó (para el nombre, la firma y la cuenta) y lo que le mandaste, en todos tus hilos de correo.
  const stats = (await db
    .prepare(
      `SELECT SUM(CASE WHEN m.from_me = 0 AND LOWER(m.sender_handle) = ? THEN 1 ELSE 0 END) AS received,
              SUM(CASE WHEN m.from_me = 1 AND (LOWER(t.handle) = ? OR LOWER(m.email_to) LIKE ?) THEN 1 ELSE 0 END) AS sent,
              MIN(m.sent_at) AS first_at
         FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id
        WHERE m.owner_id = ? AND t.owner_id = ? AND t.channel = 'gmail' AND t.removed_at IS NULL
          AND ((m.from_me = 0 AND LOWER(m.sender_handle) = ?) OR (m.from_me = 1 AND (LOWER(t.handle) = ? OR LOWER(m.email_to) LIKE ?)))`,
    )
    .get(email, email, `%${email}%`, owner, owner, email, email, `%${email}%`)) as { received: number | null; sent: number | null; first_at: string | null } | undefined;
  const theirs = (await db
    .prepare(
      `SELECT m.sender_name, m.body FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id
        WHERE m.owner_id = ? AND t.owner_id = ? AND t.channel = 'gmail' AND t.removed_at IS NULL AND m.from_me = 0 AND LOWER(m.sender_handle) = ?
        ORDER BY m.sent_at DESC LIMIT 20`,
    )
    .all(owner, owner, email)) as Array<{ sender_name: string; body: string }>;

  const profiles: EmailProfile[] = [];
  const phones: string[] = [];
  for (const m of theirs) {
    const own = ownText(m.body ?? '');
    for (const p of profilesIn(own)) if (!profiles.some((o) => o.url.toLowerCase() === p.url.toLowerCase())) profiles.push(p);
    for (const ph of phonesIn(own)) if (!phones.includes(ph)) phones.push(ph);
  }
  const named = theirs.find((m) => m.sender_name && m.sender_name.toLowerCase() !== email)?.sender_name;
  return {
    name: (thread.title && thread.title.toLowerCase() !== email ? thread.title : named) || email,
    email,
    domain: companyDomain(email),
    profiles: profiles.slice(0, 8),
    phones: phones.slice(0, 3),
    threads: threadRows.slice(0, 6).map((r) => ({ id: r.id, subject: r.subject || r.title, lastMessageAt: r.last_message_at })),
    threadCount: threadRows.length,
    received: Number(stats?.received ?? 0),
    sent: Number(stats?.sent ?? 0),
    firstAt: stats?.first_at ?? null,
  };
}

export interface EmailCompanyDto {
  domain: string;
  name: string;
  description: string;
  industry: string;
  employees: number | null;
  city: string;
  country: string;
  /** Las redes de la empresa que publica su sitio. */
  profiles: EmailProfile[];
}

/** Lo leído del sitio de cada dominio, un día (el panel se abre seguido con la misma gente). */
const COMPANY_TTL_MS = 24 * 3600_000;
const companyCache = new Map<string, { at: number; value: EmailCompanyDto | null }>();

/**
 * La empresa de la persona de un hilo de correo: lo que publica el sitio de su dominio (nombre, descripción, rubro,
 * tamaño, ciudad y redes; lib/crm-site-profile.ts), bajado desde el servidor con safeFetch como la ficha de una
 * empresa del CRM. Sin proveedor pago de datos. null si es un correo gratis o el sitio no respondió.
 */
export async function emailCompany(owner: string, threadId: string): Promise<EmailCompanyDto | null> {
  const thread = await getThreadRow(owner, threadId);
  if (thread.channel !== 'gmail') throw new InboxError('not_found', 404);
  const domain = companyDomain((thread.handle ?? '').trim());
  if (!domain) return null;
  const hit = companyCache.get(domain);
  if (hit && Date.now() - hit.at < COMPANY_TTL_MS) return hit.value;
  const [{ enrichProviderName, fakeHomeHtml, mergeEnrichment }, { fetchHome }, { parseSiteProfile }] = await Promise.all([
    import('../crm-enrich'),
    import('../crm-logos'),
    import('../crm-site-profile'),
  ]);
  const home = enrichProviderName() === 'fake' ? { html: fakeHomeHtml(domain), url: `https://${domain}/` } : await fetchHome(domain).catch(() => null);
  const site = home ? parseSiteProfile(home.html, home.url) : null;
  let value: EmailCompanyDto | null = null;
  if (site) {
    const e = mergeEnrichment(domain, site, null);
    const profiles: EmailProfile[] = [];
    for (const url of [e.linkedin, e.twitter, e.facebook, e.instagram]) {
      const p = url ? profileOf(url) : null;
      if (p && !profiles.some((o) => o.url === p.url)) profiles.push(p);
    }
    value = { domain, name: e.name, description: e.description.slice(0, 400), industry: e.industry, employees: e.employees, city: e.city, country: e.country, profiles };
  }
  if (companyCache.size > 500) companyCache.clear();
  companyCache.set(domain, { at: Date.now(), value });
  return value;
}
