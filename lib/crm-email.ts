/**
 * CRM — email de ventas: templates/snippets con variables, tracking de
 * aperturas y clicks (pixel + redirect firmado), envío como el usuario vía
 * Gmail (fallback al envío del sistema) y threads para el timeline.
 * Todas las funciones reciben primero el workspace (userId del owner).
 * Server-only.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import sanitizeHtml from 'sanitize-html';
import { getDb, type CrmEmailRow, type CrmEmailTemplateRow, type UserRow } from './db';
import { createActivity, parseCustom } from './crm';
import { contactsByEmails } from './crm-contact-email';
import { resolveRecipients } from './crm-email-recipients';
import { parseStoredAttachments, type OutgoingAttachment, type StoredEmailAttachment } from './crm-email-attachments';
import { withSignature } from './crm-email-signature-shared';
import { signatureInlineImages, withoutMarkdownImages, type SignatureInlineImage } from './crm-email-signature-image';
import { keepMarkdownImages } from './crm-email-body-images';
import { noteMarkdownToText, plainToMarkdown, sanitizeNoteMarkdown } from './crm-note-format';
import { hexTextColor, renderTrackMarkdown, TEXT_FONT_STACKS, TEXT_FONTS, type TextFont } from './track-markdown';
import { fieldsHiddenForAnyone, hiddenFieldsFor, redactCustomJson, type FieldViewer } from './crm-field-perms';
import { scopeAnd, type OwnerScope } from './crm-visibility';
import { sendEmail } from './email';
import { emitEvent } from './events';
import { createNotification } from './notifications';
import { localized, type NotificationText } from './notification-copy';
import { getIntegration, getValidAccessToken } from './integrations';
import { buildMime, gmailMessageIdHeader, gmailSend, scopeAllowsSend } from './gmail';

// ---------- Utilidades ----------

export function dbNow(d = new Date()): string {
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

export function parseDbDate(s: string | null | undefined): Date | null {
  if (!s) return null;
  const d = new Date(s.includes('T') ? s : `${s.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function appBase(): string {
  return (process.env.NEXTAUTH_URL ?? 'http://localhost:3000').replace(/\/$/, '');
}

export const BODY_TEXT_MAX = 100_000;
export const BODY_HTML_MAX = 200_000;
/** Tope del cuerpo con formato (markdown) de un email del composer: el mismo del cuerpo en texto plano. */
export const BODY_MD_MAX = 20_000;

// ---------- Templates: variables ----------

export const TEMPLATE_VARIABLES = [
  'contact.first_name',
  'contact.last_name',
  'contact.full_name',
  'contact.email',
  'contact.company',
  'contact.job_title',
  'deal.name',
  'owner.first_name',
  'owner.name',
  'owner.email',
] as const;

export interface TemplateContext {
  contact?: {
    first_name: string;
    last_name: string;
    email: string;
    job_title?: string;
    custom?: string | Record<string, unknown>;
  } | null;
  company?: { name: string } | null;
  deal?: { name: string } | null;
  owner?: { name: string | null; email: string } | null;
}

function contextValue(ctx: TemplateContext, key: string): string | undefined {
  const c = ctx.contact;
  const ownerName = ctx.owner?.name?.trim() || '';
  switch (key) {
    case 'contact.first_name':
      return c?.first_name ?? '';
    case 'contact.last_name':
      return c?.last_name ?? '';
    case 'contact.full_name':
      return `${c?.first_name ?? ''} ${c?.last_name ?? ''}`.trim();
    case 'contact.email':
      return c?.email ?? '';
    case 'contact.company':
      return ctx.company?.name ?? '';
    case 'contact.job_title':
      return c?.job_title ?? '';
    case 'deal.name':
      return ctx.deal?.name ?? '';
    case 'owner.first_name':
      return ownerName.split(/\s+/)[0] ?? '';
    case 'owner.name':
      return ownerName;
    case 'owner.email':
      return ctx.owner?.email ?? '';
    default: {
      const m = /^contact\.custom\.([\w-]+)$/.exec(key);
      if (!m) return undefined; // variable desconocida
      const custom = typeof c?.custom === 'string' ? parseCustom(c.custom) : (c?.custom ?? {});
      const v = custom[m[1]];
      return v === undefined || v === null ? '' : String(v);
    }
  }
}

/**
 * Reemplaza {{var}} y {{var | fallback}}. `missing` lista las variables que
 * quedaron vacías sin fallback o que no existen (para avisar antes de enviar).
 */
export function renderEmailTemplate(
  template: string,
  ctx: TemplateContext,
  opts: { markdown?: boolean } = {},
): { text: string; missing: string[] } {
  const missing = new Set<string>();
  // En una plantilla con formato, el valor de una variable es texto literal: un asterisco o un corchete en el
  // nombre de un contacto no se vuelve formato ni un link. El valor por defecto es parte de la plantilla (ya es
  // markdown), así que va como está.
  const literal = (v: string) => (opts.markdown ? plainToMarkdown(v).replace(/\n+/g, ' ') : v);
  const text = template.replace(/\{\{\s*([\w.-]+)\s*(?:\|\s*([^}]*?)\s*)?\}\}/g, (_m, rawKey: string, fallback?: string) => {
    const key = rawKey.trim();
    const value = contextValue(ctx, key);
    if (value === undefined) {
      missing.add(key);
      return fallback ?? '';
    }
    if (!value.trim()) {
      if (fallback !== undefined) return fallback;
      missing.add(key);
      return '';
    }
    return literal(value);
  });
  return { text, missing: [...missing] };
}

/**
 * Con el acceso de quién se resuelven las variables: su alcance de registros
 * y sus campos ocultos. Sin `access` se resuelve todo (solo para código que ya
 * decidió que la persona ve todo).
 */
export interface TemplateAccess {
  scope: OwnerScope | undefined;
  /** null = nadie en particular: no sale ningún campo propio. */
  viewer: FieldViewer | null;
  /**
   * El contacto es el destinatario de un envío ya decidido (una secuencia):
   * sale aunque quede fuera del alcance, igual sin campos ocultos; empresa y
   * deal siguen el alcance.
   */
  recipient?: boolean;
  /**
   * Lo renderizado queda a la vista de cualquiera que ve el registro (un
   * email registrado en el timeline): tampoco salen los campos que algún rol
   * o equipo tiene ocultos.
   */
  shared?: boolean;
}

/**
 * Contexto de variables: contacto, su company, deal (dado o el primero
 * asociado) y owner. Con `access`: el contacto, la empresa y el deal solo si
 * la persona los ve, y sin los campos propios que tiene ocultos.
 */
export async function loadTemplateContext(
  userId: string,
  opts: { contactId?: string | null; dealId?: string | null; senderId?: string | null; access?: TemplateAccess },
): Promise<TemplateContext> {
  const db = getDb();
  const ctx: TemplateContext = {};
  const access = opts.access;
  const sc = (alias: string) => scopeAnd(alias, access?.scope);
  let ownerId: string | null = opts.senderId ?? null;
  if (opts.contactId) {
    const s = access?.recipient ? { sql: '', args: [] as string[] } : sc('c');
    const contact = (await db
      .prepare(`SELECT c.first_name, c.last_name, c.email, c.job_title, c.custom, c.company_id, c.owner_id FROM crm_contacts c WHERE c.id = ? AND c.user_id = ?${s.sql}`)
      .get(opts.contactId, userId, ...s.args)) as
      | { first_name: string; last_name: string; email: string; job_title: string; custom: string; company_id: string | null; owner_id: string | null }
      | undefined;
    if (contact) {
      if (access) {
        const hidden = access.viewer ? await hiddenFieldsFor(access.viewer, 'contacts', db) : null;
        if (hidden && access.shared) for (const f of await fieldsHiddenForAnyone(userId, 'contacts', db)) hidden.add(f);
        contact.custom = hidden ? redactCustomJson(contact.custom, hidden) : '{}';
      }
      ctx.contact = contact;
      if (contact.owner_id) ownerId = contact.owner_id;
      if (contact.company_id) {
        const s2 = sc('co');
        ctx.company = ((await db
          .prepare(`SELECT co.name FROM crm_companies co WHERE co.id = ? AND co.user_id = ?${s2.sql}`)
          .get(contact.company_id, userId, ...s2.args)) as { name: string } | undefined) ?? null;
      }
    }
  }
  const sd = sc('d');
  if (opts.dealId) {
    ctx.deal = ((await db.prepare(`SELECT d.name FROM crm_deals d WHERE d.id = ? AND d.user_id = ?${sd.sql}`).get(opts.dealId, userId, ...sd.args)) as
      | { name: string }
      | undefined) ?? null;
  } else if (opts.contactId && ctx.contact) {
    ctx.deal = ((await db
      .prepare(
        `SELECT d.name FROM crm_deals d JOIN crm_deal_contacts dc ON dc.deal_id = d.id
         WHERE dc.contact_id = ? AND d.user_id = ? AND d.closed_at IS NULL${sd.sql}
         ORDER BY d.created_at DESC LIMIT 1`,
      )
      .get(opts.contactId, userId, ...sd.args)) as { name: string } | undefined) ?? null;
  }
  const owner = (await db.prepare('SELECT name, email FROM users WHERE id = ?').get(ownerId ?? userId)) as
    | Pick<UserRow, 'name' | 'email'>
    | undefined;
  ctx.owner = owner ? { name: owner.name ?? null, email: owner.email } : null;
  return ctx;
}

// ---------- Templates: CRUD ----------

export type TemplateKind = 'template' | 'snippet';

export interface TemplateInput {
  kind?: TemplateKind;
  name: string;
  subject?: string;
  body?: string;
  bodyFormat?: 'text' | 'md';
}

/** El cuerpo como se guarda: el markdown va sin HTML crudo ni links peligrosos (las variables {{...}} quedan igual). */
function templateBody(body: string, format: 'text' | 'md'): string {
  return format === 'md' ? sanitizeNoteMarkdown(body, BODY_MD_MAX) : body;
}

export async function listEmailTemplates(userId: string, kind?: TemplateKind): Promise<CrmEmailTemplateRow[]> {
  const db = getDb();
  if (kind) {
    return (await db
      .prepare('SELECT * FROM crm_email_templates WHERE user_id = ? AND kind = ? ORDER BY name COLLATE NOCASE ASC')
      .all(userId, kind)) as CrmEmailTemplateRow[];
  }
  return (await db
    .prepare('SELECT * FROM crm_email_templates WHERE user_id = ? ORDER BY kind ASC, name COLLATE NOCASE ASC')
    .all(userId)) as CrmEmailTemplateRow[];
}

export async function getEmailTemplate(userId: string, id: string): Promise<CrmEmailTemplateRow | null> {
  return ((await getDb()
    .prepare('SELECT * FROM crm_email_templates WHERE id = ? AND user_id = ?')
    .get(id, userId)) as CrmEmailTemplateRow | undefined) ?? null;
}

export async function createEmailTemplate(
  userId: string,
  actorId: string,
  input: TemplateInput,
): Promise<CrmEmailTemplateRow> {
  const id = crypto.randomUUID();
  const ts = dbNow();
  const kind = input.kind ?? 'template';
  const format = input.bodyFormat === 'md' ? 'md' : 'text';
  await getDb()
    .prepare(
      `INSERT INTO crm_email_templates (id, user_id, created_by, kind, name, subject, body, body_format, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, userId, actorId, kind, input.name, kind === 'snippet' ? '' : (input.subject ?? ''), templateBody(input.body ?? '', format), format, ts, ts);
  return (await getEmailTemplate(userId, id))!;
}

export async function updateEmailTemplate(
  userId: string,
  id: string,
  input: Partial<TemplateInput>,
): Promise<CrmEmailTemplateRow | null> {
  const existing = await getEmailTemplate(userId, id);
  if (!existing) return null;
  const format = input.body === undefined ? existing.body_format : input.bodyFormat === 'md' ? 'md' : input.bodyFormat === 'text' ? 'text' : existing.body_format;
  await getDb()
    .prepare('UPDATE crm_email_templates SET name = ?, subject = ?, body = ?, body_format = ?, updated_at = ? WHERE id = ? AND user_id = ?')
    .run(
      input.name ?? existing.name,
      existing.kind === 'snippet' ? '' : (input.subject ?? existing.subject),
      // El formato cambia solo junto con el cuerpo: un PATCH del nombre no toca cómo se lee el cuerpo.
      input.body === undefined ? existing.body : templateBody(input.body, format),
      format,
      dbNow(),
      id,
      userId,
    );
  return getEmailTemplate(userId, id);
}

export async function deleteEmailTemplate(userId: string, id: string): Promise<boolean> {
  const res = await getDb().prepare('DELETE FROM crm_email_templates WHERE id = ? AND user_id = ?').run(id, userId);
  if (res.changes) {
    // Los pasos de secuencia que lo usaban quedan con su copia (subject/body).
    await getDb()
      .prepare(
        'UPDATE crm_sequence_steps SET template_id = NULL WHERE template_id = ? AND sequence_id IN (SELECT id FROM crm_sequences WHERE user_id = ?)',
      )
      .run(id, userId);
  }
  return res.changes > 0;
}

/** Admins gestionan todo; un miembro solo edita/borra lo que creó. */
export function canManageOwned(actor: { isAdmin: boolean; personId: string }, createdBy: string | null): boolean {
  return actor.isAdmin || (createdBy !== null && createdBy === actor.personId);
}

// ---------- Settings del workspace ----------

export async function getEmailSettings(userId: string): Promise<{ trackingEnabled: boolean }> {
  const row = (await getDb()
    .prepare('SELECT tracking_enabled FROM crm_email_settings WHERE user_id = ?')
    .get(userId)) as { tracking_enabled: number } | undefined;
  return { trackingEnabled: row ? row.tracking_enabled === 1 : true };
}

export async function setEmailSettings(userId: string, input: { trackingEnabled: boolean }): Promise<void> {
  await getDb()
    .prepare(
      `INSERT INTO crm_email_settings (user_id, tracking_enabled, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT (user_id) DO UPDATE SET tracking_enabled = excluded.tracking_enabled, updated_at = excluded.updated_at`,
    )
    .run(userId, input.trackingEnabled ? 1 : 0);
}

// ---------- Tracking: tokens y firma ----------

function trackingKey(): Buffer {
  const secret = process.env.NEXTAUTH_SECRET ?? process.env.AUTH_SECRET ?? 'zerosoft-dev-secret';
  return createHmac('sha256', secret).update('crm-email-tracking-v1').digest();
}

export function signTracking(token: string, value: string): string {
  return createHmac('sha256', trackingKey()).update(`${token}\n${value}`).digest('base64url').slice(0, 32);
}

export function verifyTracking(token: string, value: string, sig: string | null | undefined): boolean {
  if (!sig) return false;
  const expected = Buffer.from(signTracking(token, value));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function newTrackingToken(): string {
  return crypto.randomUUID().replace(/-/g, '');
}

export function isTrackingToken(v: string): boolean {
  return /^[a-f0-9]{32}$/.test(v);
}

export function pixelUrl(token: string, base = appBase()): string {
  return `${base}/api/crm/t/o/${token}.gif`;
}

export function clickUrl(token: string, url: string, base = appBase()): string {
  const params = new URLSearchParams({ u: url, s: signTracking(token, url) });
  return `${base}/api/crm/t/c/${token}?${params.toString()}`;
}

export function unsubscribeUrl(token: string, base = appBase()): string {
  return `${base}/api/crm/t/u/${token}?s=${signTracking(token, 'unsubscribe')}`;
}

/**
 * Destino de un click: solo si la firma coincide y es http(s). Sin firma
 * válida no hay redirect (evita un open redirect con nuestro dominio).
 */
export function resolveClickTarget(token: string, url: string | null, sig: string | null): string | null {
  if (!url || !isTrackingToken(token) || !verifyTracking(token, url, sig)) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

// ---------- HTML del email ----------

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const URL_RE = /https?:\/\/[^\s<>"']+/g;

/**
 * Texto plano → HTML simple. Con tracking: links reescritos al redirect
 * firmado + pixel 1×1 al final. `unsubscribe` agrega el link de baja.
 */
export function textToEmailHtml(
  text: string,
  opts: { token?: string | null; tracking?: boolean; unsubscribeLabel?: string | null; base?: string } = {},
): string {
  const base = opts.base ?? appBase();
  const linkify = (line: string): string => {
    let out = '';
    let last = 0;
    for (const m of line.matchAll(URL_RE)) {
      let url = m[0];
      const trail = /[.,;:!?)\]]+$/.exec(url)?.[0] ?? '';
      if (trail) url = url.slice(0, -trail.length);
      out += escapeHtml(line.slice(last, m.index));
      const href = opts.tracking && opts.token ? clickUrl(opts.token, url, base) : url;
      out += `<a href="${escapeHtml(href)}">${escapeHtml(url)}</a>`;
      last = (m.index ?? 0) + url.length;
    }
    return out + escapeHtml(line.slice(last));
  };
  const paragraphs = text
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px">${p.split('\n').map(linkify).join('<br>')}</p>`)
    .join('');
  return wrapEmailHtml(paragraphs, { ...opts, base });
}

/** El envoltorio de todo email que sale del CRM: tipografía, link de baja y pixel de apertura. */
function wrapEmailHtml(inner: string, opts: { token?: string | null; tracking?: boolean; unsubscribeLabel?: string | null; base: string }): string {
  const base = opts.base;
  let html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#111">${inner}`;
  if (opts.unsubscribeLabel && opts.token) {
    html += `<p style="margin:16px 0 0;font-size:12px;color:#888"><a href="${escapeHtml(unsubscribeUrl(opts.token, base))}" style="color:#888">${escapeHtml(opts.unsubscribeLabel)}</a></p>`;
  }
  if (opts.tracking && opts.token) {
    html += `<img src="${escapeHtml(pixelUrl(opts.token, base))}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">`;
  }
  return `${html}</div>`;
}

/** Estilos en línea de lo que arma el editor con formato: los clientes de correo no traen los de la app. */
const RICH_STYLES: Record<string, string> = {
  p: 'margin:0 0 12px',
  ul: 'margin:0 0 12px;padding-left:24px',
  ol: 'margin:0 0 12px;padding-left:24px',
  li: 'margin:0 0 4px',
  blockquote: 'margin:0 0 12px;padding-left:12px;border-left:3px solid #ddd;color:#555',
  h1: 'margin:0 0 12px;font-size:20px;line-height:1.3',
  h2: 'margin:0 0 12px;font-size:17px;line-height:1.3',
  h3: 'margin:0 0 12px;font-size:15px;line-height:1.3',
  pre: 'margin:0 0 12px;padding:10px;background:#f5f5f5;font-size:13px;white-space:pre-wrap',
  hr: 'border:0;border-top:1px solid #ddd;margin:12px 0',
  table: 'border-collapse:collapse;margin:0 0 12px',
  th: 'border:1px solid #ddd;padding:4px 8px;text-align:left',
  td: 'border:1px solid #ddd;padding:4px 8px',
};
/** Color, tamaño y tipografía de un tramo ([texto]{color=red size=large font=georgia}) en el email: los de la lista, legibles sobre blanco, o un color libre (#rrggbb). */
const EMAIL_TEXT_COLORS: Record<string, string> = { red: '#c62828', orange: '#b45309', green: '#0c7a3d', blue: '#1d4ed8', purple: '#7c3aed', gray: '#6b7280' };
const EMAIL_TEXT_SIZES: Record<string, string> = { small: '12px', large: '18px' };
const RICH_TAGS = ['p', 'br', 'span', 'strong', 'em', 'u', 'del', 'ul', 'ol', 'li', 'blockquote', 'a', 'h1', 'h2', 'h3', 'pre', 'code', 'hr', 'table', 'thead', 'tbody', 'tr', 'th', 'td'];

/**
 * Markdown del composer con formato (negrita, cursiva, listas, links con texto, citas) → HTML del email.
 * El markdown pasa por el render de Track, que escapa todo el HTML crudo, y de ahí solo quedan las etiquetas
 * de formato de arriba, con estilos en línea y sin clases. Con tracking, los links van al redirect firmado.
 */
export function markdownToEmailHtml(
  markdown: string,
  opts: {
    token?: string | null;
    tracking?: boolean;
    unsubscribeLabel?: string | null;
    base?: string;
    /** Imágenes que viajan dentro del email (la de la firma): su `![…](url)` sale como <img src="cid:…">. El resto de las imágenes no va. */
    inlineImages?: Array<Pick<SignatureInlineImage, 'cid' | 'url' | 'width' | 'height'>>;
  } = {},
): string {
  const base = opts.base ?? appBase();
  const inline = new Map((opts.inlineImages ?? []).map((img) => [img.url, img]));
  const styled = (tagName: string) => (_tag: string, _attribs: sanitizeHtml.Attributes) => ({ tagName, attribs: { style: RICH_STYLES[tagName] } });
  // El render envuelve cada imagen propia en un link a su archivo de la app: en el email va la imagen sola si viaja
  // adentro, y nada si no (un link a /api/files no le sirve a quien lo recibe).
  const rendered = renderTrackMarkdown(markdown).replace(/<a\b[^>]*\bclass="track-md-image"[^>]*>(<img\b[^>]*>)<\/a>/g, (_all, img: string) => (inline.size ? img : ''));
  const inner = sanitizeHtml(rendered, {
    allowedTags: inline.size ? [...RICH_TAGS, 'img'] : RICH_TAGS,
    allowedAttributes: { a: ['href'], span: ['style'], img: ['src', 'alt', 'width', 'height', 'style'], ...Object.fromEntries(Object.keys(RICH_STYLES).map((tag) => [tag, ['style']])) },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: { img: ['cid'] },
    disallowedTagsMode: 'discard',
    // Lo que no es formato de un email (casillas de tareas, imágenes, diagramas) se va con su contenido.
    nonTextTags: ['style', 'script', 'textarea', 'option', 'noscript', 'input', ...(inline.size ? [] : ['img']), 'svg', 'button'],
    // Una imagen que no viaja adentro (sin su Content-ID) se descarta.
    exclusiveFilter: (frame) => frame.tag === 'img' && !(frame.attribs.src ?? '').startsWith('cid:'),
    transformTags: {
      ...Object.fromEntries(Object.keys(RICH_STYLES).map((tag) => [tag, styled(tag)])),
      b: 'strong',
      i: 'em',
      s: 'del',
      // Un tramo con color, tamaño o tipografía lleva su estilo en línea; cualquier otro <span> (una mención) queda sin atributos.
      span: (tagName, attribs) => {
        const color = EMAIL_TEXT_COLORS[attribs['data-color'] ?? ''] ?? hexTextColor(attribs['data-color']);
        const size = EMAIL_TEXT_SIZES[attribs['data-size'] ?? ''];
        const font = TEXT_FONTS.includes(attribs['data-font'] as TextFont) ? TEXT_FONT_STACKS[attribs['data-font'] as TextFont] : '';
        const style = [color ? `color:${color}` : '', size ? `font-size:${size}` : '', font ? `font-family:${font}` : ''].filter(Boolean).join(';');
        const out: sanitizeHtml.Attributes = style ? { style } : {};
        return { tagName, attribs: out };
      },
      // Solo las imágenes que van dentro del email; cualquier otra se descarta (no hay imágenes remotas ni de la app).
      img: (_tag, attribs) => {
        const hit = inline.get(attribs.src ?? '');
        if (!hit) return { tagName: 'img', attribs: {} };
        return {
          tagName: 'img',
          attribs: {
            src: `cid:${hit.cid}`,
            alt: '',
            ...(hit.width && hit.height ? { width: String(hit.width), height: String(hit.height) } : {}),
            style: 'display:block;border:0;max-width:100%;height:auto;margin:8px 0 0',
          },
        };
      },
      a: (tagName, attribs) => {
        const href = attribs.href ?? '';
        const tracked = opts.tracking && opts.token && /^https?:\/\//i.test(href);
        return { tagName, attribs: { href: tracked ? clickUrl(opts.token!, href, base) : href } };
      },
    },
  });
  return wrapEmailHtml(inner, { ...opts, base });
}

/**
 * La versión en texto plano de un cuerpo con formato (la alternativa text/plain y lo que muestra el hilo plegado):
 * sin marcas, y con el destino de cada link con texto entre paréntesis para que no se pierda.
 */
export function emailMarkdownToText(markdown: string): string {
  const withTargets = markdown.replace(/(^|[^!\\])\[((?:\\.|[^\]\\\n])+)\]\(\s*<?((?:https?:\/\/|mailto:)[^()\s<>]+)>?(?:\s+"[^"\n]*")?\s*\)/g, (_all, pre: string, text: string, href: string) =>
    text.trim() === href || `mailto:${text.trim()}` === href ? `${pre}${href.replace(/^mailto:/, '')}` : `${pre}${text} (${href.replace(/^mailto:/, '')})`,
  );
  return noteMarkdownToText(withTargets);
}

const DISPLAY_HTML: sanitizeHtml.IOptions = {
  allowedTags: ['p', 'br', 'div', 'span', 'b', 'strong', 'i', 'em', 'u', 'ul', 'ol', 'li', 'blockquote', 'a', 'h1', 'h2', 'h3', 'pre', 'code', 'table', 'tr', 'td', 'th', 'tbody', 'thead'],
  allowedAttributes: { a: ['href'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  disallowedTagsMode: 'discard',
  transformTags: { a: (tagName, attribs) => ({ tagName, attribs: { href: attribs.href ?? '', target: '_blank', rel: 'noopener noreferrer nofollow' } }) },
};

/** HTML entrante saneado (sin imágenes remotas: serían pixels de terceros). */
export function sanitizeEmailHtml(html: string): string {
  if (!html) return '';
  return sanitizeHtml(html.slice(0, BODY_HTML_MAX * 2), DISPLAY_HTML).slice(0, BODY_HTML_MAX);
}

export function htmlToText(html: string): string {
  return sanitizeHtml(html.replace(/<(br|\/p|\/div|\/li|\/tr)[^>]*>/gi, '\n'), { allowedTags: [], allowedAttributes: {} })
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---------- Tracking: aperturas y clicks ----------

/** Scanners, crawlers y clientes HTTP: nunca cuentan. */
const BOT_UA_RE =
  /bot\b|crawler|spider|slurp|preview|scanner|curl\/|wget\/|python-|go-http-client|java\/|okhttp|headless|phantom|barracuda|proofpoint|mimecast|symantec|trendmicro|forcepoint|microsoft office protection|safelinks|linkchecker|facebookexternalhit|slackbot|twitterbot|discordbot|whatsapp|skypeuripreview/i;
/** Proxies de imágenes de webmail: abren de verdad, pero también precargan. */
const PROXY_UA_RE = /googleimageproxy|ggpht\.com|yahoomailproxy/i;

export const TRACK_DEDUPE_MS = 60_000;
const PROXY_PREFETCH_MS = 2 * 60_000;
const SCANNER_WINDOW_MS = 5_000;

export type TrackDecision = 'count' | 'bot' | 'prefetch' | 'duplicate';

/**
 * Heurística (pura, testeable): bots → nunca; hits en los primeros segundos
 * tras el envío → scanner; primer hit de un proxy de webmail (GoogleImageProxy)
 * en los primeros 2 minutos → precarga (o el remitente viendo "Enviados");
 * mismo evento dentro de 1 minuto → duplicado.
 */
export function classifyTrackingHit(input: {
  kind: 'open' | 'click';
  userAgent: string;
  sentAt: Date | null;
  now: Date;
  lastSameAt: Date | null;
  priorCounted: number;
}): TrackDecision {
  const ua = input.userAgent || '';
  if (!ua.trim() || BOT_UA_RE.test(ua)) return 'bot';
  const sinceSend = input.sentAt ? input.now.getTime() - input.sentAt.getTime() : Infinity;
  if (sinceSend < SCANNER_WINDOW_MS) return 'prefetch';
  if (input.kind === 'open' && PROXY_UA_RE.test(ua) && input.priorCounted === 0 && sinceSend < PROXY_PREFETCH_MS) {
    return 'prefetch';
  }
  if (input.lastSameAt && input.now.getTime() - input.lastSameAt.getTime() < TRACK_DEDUPE_MS) return 'duplicate';
  return 'count';
}

async function emailByToken(token: string): Promise<CrmEmailRow | null> {
  if (!isTrackingToken(token)) return null;
  return ((await getDb().prepare('SELECT * FROM crm_emails WHERE tracking_token = ?').get(token)) as CrmEmailRow | undefined) ?? null;
}

async function notifyOwner(email: CrmEmailRow, title: NotificationText, body: string): Promise<void> {
  const contact = (await getDb()
    .prepare('SELECT owner_id, first_name, last_name, email FROM crm_contacts WHERE id = ? AND user_id = ?')
    .get(email.contact_id, email.user_id)) as { owner_id: string | null } | undefined;
  const recipient = contact?.owner_id ?? email.person_id ?? email.user_id;
  await createNotification({
    userId: recipient,
    type: 'email_activity',
    title,
    body,
    href: `/app/crm/contacts/${email.contact_id}`,
    sourceType: 'crm_email',
    sourceId: email.id,
  }).catch(() => null);
}

async function fireTrackingEvents(email: CrmEmailRow, kind: 'open' | 'click', url: string): Promise<void> {
  const data = {
    email: { id: email.id, subject: email.subject, to: email.to_emails, threadId: email.thread_id },
    contactId: email.contact_id,
    openCount: email.open_count + (kind === 'open' ? 1 : 0),
    clickCount: email.click_count + (kind === 'click' ? 1 : 0),
    ...(kind === 'click' ? { url } : {}),
  };
  const event = kind === 'open' ? 'email.opened' : 'email.clicked';
  const { crmEventOptions } = await import('./crm-event-privacy');
  await emitEvent(email.user_id, event, data, await crmEventOptions(email.user_id, event, data));
  const { recalcContactScoreSafe } = await import('./crm-scoring');
  await recalcContactScoreSafe(email.user_id, email.contact_id);
  const { runWorkflowsForEvent } = await import('./crm-workflows');
  await runWorkflowsForEvent(email.user_id, {
    type: kind === 'open' ? 'email_opened' : 'email_clicked',
    entity: 'email',
    entityId: email.id,
    payload: kind === 'click' ? { url } : {},
  }).catch(() => null);
}

export async function recordTrackingHit(
  token: string,
  kind: 'open' | 'click',
  opts: { userAgent: string; url?: string; now?: Date },
): Promise<TrackDecision | 'unknown'> {
  const email = await emailByToken(token);
  if (!email) return 'unknown';
  const now = opts.now ?? new Date();
  const url = kind === 'click' ? (opts.url ?? '') : '';
  const db = getDb();
  const last = (await db
    .prepare('SELECT created_at FROM crm_email_events WHERE email_id = ? AND kind = ? AND url = ? ORDER BY created_at DESC LIMIT 1')
    .get(email.id, kind, url)) as { created_at: string } | undefined;
  const decision = classifyTrackingHit({
    kind,
    userAgent: opts.userAgent,
    sentAt: parseDbDate(email.sent_at),
    now,
    lastSameAt: parseDbDate(last?.created_at),
    priorCounted: kind === 'open' ? email.open_count : email.click_count,
  });
  if (decision !== 'count') return decision;

  const ts = dbNow(now);
  await db
    .prepare('INSERT INTO crm_email_events (id, user_id, email_id, kind, url, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(crypto.randomUUID(), email.user_id, email.id, kind, url, opts.userAgent.slice(0, 300), ts);
  if (kind === 'open') {
    await db
      .prepare(
        'UPDATE crm_emails SET open_count = open_count + 1, first_opened_at = COALESCE(first_opened_at, ?), last_opened_at = ? WHERE id = ?',
      )
      .run(ts, ts, email.id);
  } else {
    // Un click implica que se abrió (el pixel pudo estar bloqueado).
    await db
      .prepare(
        `UPDATE crm_emails SET click_count = click_count + 1,
           open_count = CASE WHEN open_count = 0 THEN 1 ELSE open_count END,
           first_opened_at = COALESCE(first_opened_at, ?), last_opened_at = COALESCE(last_opened_at, ?)
         WHERE id = ?`,
      )
      .run(ts, ts, email.id);
  }

  const firstOfKind = kind === 'open' ? email.open_count === 0 : !last;
  if (firstOfKind) {
    const subject = email.subject || '(no subject)';
    await notifyOwner(
      email,
      localized(kind === 'open' ? 'emailOpened' : 'emailClicked', { to: email.to_emails, subject }),
      kind === 'click' ? url : '',
    );
  }
  await fireTrackingEvents(email, kind, url).catch(() => null);
  return 'count';
}

/** Baja de la secuencia (link al pie): registra el email y saca de las secuencias. */
export async function recordUnsubscribe(token: string, sig: string | null): Promise<boolean> {
  if (!isTrackingToken(token) || !verifyTracking(token, 'unsubscribe', sig)) return false;
  const email = await emailByToken(token);
  if (!email) return false;
  const contact = (await getDb()
    .prepare('SELECT email FROM crm_contacts WHERE id = ? AND user_id = ?')
    .get(email.contact_id, email.user_id)) as { email: string } | undefined;
  const address = (contact?.email || email.to_emails).trim().toLowerCase();
  if (address) {
    await getDb()
      .prepare('INSERT OR IGNORE INTO crm_email_unsubscribes (user_id, email) VALUES (?, ?)')
      .run(email.user_id, address);
  }
  const { exitEnrollmentsForContacts } = await import('./crm-sequences');
  await exitEnrollmentsForContacts(email.user_id, [email.contact_id], 'unsubscribed');
  return true;
}

export async function isUnsubscribed(userId: string, address: string): Promise<boolean> {
  return Boolean(
    await getDb()
      .prepare('SELECT 1 FROM crm_email_unsubscribes WHERE user_id = ? AND email = ?')
      .get(userId, address.trim().toLowerCase()),
  );
}

// ---------- Envío ----------

export interface SendCrmEmailInput {
  /** Persona que envía (su Gmail, si está conectado con permiso de envío). */
  senderId: string;
  /** Email del remitente para el fallback del sistema / registro. */
  senderEmail: string;
  contactId: string;
  /** Una o varias direcciones (separadas por coma). */
  to: string;
  /** Con copia y con copia oculta (listas separadas por coma). */
  cc?: string | null;
  bcc?: string | null;
  subject: string;
  body: string;
  /**
   * 'md': el cuerpo es el markdown del composer con formato (negrita, listas, links con texto). Sale como HTML,
   * con su versión en texto plano al lado, y queda guardado para mostrarlo con formato en el hilo.
   */
  bodyFormat?: 'text' | 'md';
  /** Agrega al final la firma de quien envía (lib/crm-email-signature.ts). Las secuencias y los workflows no la piden. */
  signature?: boolean;
  /**
   * Imágenes del cuerpo ya resueltas (lib/crm-email-body-images.ts: las subidas para el registro desde el que se manda).
   * Viajan dentro del email y quedan en lo registrado; cualquier otra imagen del cuerpo queda como su texto.
   */
  bodyImages?: SignatureInlineImage[];
  /** Archivos del registro ya resueltos (lib/crm-email-attachments.ts): los bytes para mandar y lo que queda guardado. */
  attachments?: { files: OutgoingAttachment[]; stored: StoredEmailAttachment[] };
  /** Override por email; además manda el setting del workspace. */
  tracking?: boolean;
  /** Responder en un thread existente (Gmail threadId + Message-ID original). */
  threadId?: string | null;
  inReplyTo?: string | null;
  /** Los Message-ID del hilo, del más viejo al más nuevo (header References). Sin esto, solo el de In-Reply-To. */
  references?: string | null;
  /** Secuencias: exige Gmail y agrega link de baja. */
  requireGmail?: boolean;
  unsubscribeLabel?: string | null;
  enrollmentId?: string | null;
  stepId?: string | null;
  /** Deal para el timeline (la actividad se asocia también al deal). */
  dealId?: string | null;
  companyId?: string | null;
  /** Ticket desde el que se manda: la actividad queda también en su timeline. */
  ticketId?: string | null;
}

export type SendCrmEmailResult =
  | { ok: true; email: CrmEmailRow; via: 'gmail' | 'outlook' | 'system' }
  | { ok: false; error: string };

/** Gmail con permiso de envío de una persona (o null). */
export async function gmailSender(personId: string): Promise<{ token: string; email: string } | null> {
  const integration = await getIntegration(personId, 'gmail');
  if (!integration || !scopeAllowsSend(integration.scope)) return null;
  const token = await getValidAccessToken(integration);
  if (!token) return null;
  return { token, email: integration.email };
}

/** Buzón con permiso de envío de una persona: su Gmail o, si no, su Outlook. */
export async function mailSender(personId: string): Promise<{ token: string; email: string } | null> {
  return (await gmailSender(personId)) ?? (await (await import('./crm-outlook-sync')).outlookSender(personId));
}

export async function sendCrmEmail(userId: string, input: SendCrmEmailInput): Promise<SendCrmEmailResult> {
  const recipients = resolveRecipients({ to: input.to, cc: input.cc, bcc: input.bcc });
  if (!recipients.ok) return { ok: false, error: recipients.error };
  const to = recipients.to.join(', ');
  const cc = recipients.cc.join(', ');
  const bcc = recipients.bcc.join(', ');
  const settings = await getEmailSettings(userId);
  const tracking = settings.trackingEnabled && input.tracking !== false;
  const emailId = crypto.randomUUID();
  const token = tracking || input.unsubscribeLabel ? newTrackingToken() : null;
  // La firma de quien envía va al final del cuerpo: sale en el email y queda en lo registrado.
  // La firma puede tener formato (negrita, links): en un email con formato va tal cual; en uno de texto plano, sin marcas.
  const saved = input.signature ? await (await import('./crm-email-signature')).getEmailSignatureParts(userId, input.senderId) : null;
  // La imagen de la firma (un logo) viaja dentro del email con formato. En lo registrado y en el texto plano no va:
  // es de quien firma y nadie más la abre desde la app.
  const signatureFull = !saved?.body ? '' : saved.format === 'md' ? saved.body : plainToMarkdown(saved.body);
  const signatureImages =
    saved?.format === 'md' && input.bodyFormat === 'md' && saved.body.includes('![') ? await signatureInlineImages(userId, input.senderId, saved.body) : [];
  // Las imágenes del cuerpo también viajan adentro, pero esas sí quedan en lo registrado: son del registro, y las abre quien lo ve.
  const bodyImages = input.bodyFormat === 'md' ? (input.bodyImages ?? []) : [];
  const inlineImages = [...signatureImages, ...bodyImages];
  const signatureMd = saved?.format === 'md' ? withoutMarkdownImages(signatureFull) : signatureFull;
  const signature = !saved?.body ? '' : saved.format === 'md' ? emailMarkdownToText(signatureMd) : saved.body;
  // Con formato: el markdown (sin HTML crudo ni links peligrosos) es la fuente; de él salen el HTML y el texto plano.
  const cleanBody = input.bodyFormat === 'md' ? keepMarkdownImages(sanitizeNoteMarkdown(input.body, BODY_MD_MAX), new Set(bodyImages.map((img) => img.url))) : '';
  const bodyMd = input.bodyFormat === 'md' ? withSignature(cleanBody, signatureMd) : '';
  const bodyText = input.bodyFormat === 'md' ? withSignature(emailMarkdownToText(cleanBody), signature) : withSignature(input.body, signature);
  const htmlOpts = { token, tracking, unsubscribeLabel: input.unsubscribeLabel ?? null };
  const html =
    input.bodyFormat === 'md'
      ? markdownToEmailHtml(signatureImages.length ? withSignature(cleanBody, signatureFull) : bodyMd, { ...htmlOpts, inlineImages })
      : textToEmailHtml(bodyText, htmlOpts);
  const files = input.attachments?.files ?? [];
  const sentAt = dbNow();
  // Responder en el hilo: In-Reply-To y References con Message-ID bien formados (vienen de emails de afuera).
  const replyHeaders = threadHeaders(input.inReplyTo, input.references);

  let via: 'gmail' | 'outlook' | 'system';
  let gmailId = emailId;
  let threadId = input.threadId || '';
  let messageId = '';
  let fromEmail = input.senderEmail;
  let source: 'gmail' | 'outlook' | 'zerosoft' = 'zerosoft';

  const gmail = await gmailSender(input.senderId);
  // Sin Gmail: Outlook / Microsoft 365 de la persona (lib/crm-outlook-sync.ts).
  const outlook = gmail ? null : await (await import('./crm-outlook-sync')).outlookSender(input.senderId);
  if (outlook) {
    const { graphSendMail } = await import('./microsoft');
    // Responder en el thread: el último mensaje de Outlook de esa conversación.
    const last = input.threadId
      ? ((await getDb()
          .prepare(
            "SELECT gmail_id FROM crm_emails WHERE user_id = ? AND thread_id = ? AND source = 'outlook' ORDER BY sent_at DESC LIMIT 1",
          )
          .get(userId, input.threadId)) as { gmail_id: string } | undefined)
      : undefined;
    try {
      const sent = await graphSendMail(outlook.token, { to, cc, bcc, subject: input.subject, html, replyToId: last?.gmail_id ?? null, attachments: [...inlineImages.map((img) => ({ filename: img.filename, mimetype: img.mimetype, data: img.data, contentId: img.cid })), ...files] });
      gmailId = sent.id || emailId;
      threadId = sent.conversationId || threadId || `zs-${emailId}`;
      messageId = sent.internetMessageId;
    } catch {
      return { ok: false, error: 'send_failed' };
    }
    via = 'outlook';
    source = 'outlook';
    fromEmail = outlook.email;
  } else if (gmail) {
    const mime = buildMime({
      from: gmail.email,
      to,
      subject: input.subject,
      text: bodyText,
      html,
      ...(files.length ? { attachments: files } : {}),
      ...(inlineImages.length ? { inline: inlineImages.map((img) => ({ cid: img.cid, filename: img.filename, mimetype: img.mimetype, data: img.data })) } : {}),
      inReplyTo: replyHeaders.inReplyTo || undefined,
      references: replyHeaders.references || undefined,
      headers: {
        // Gmail toma los destinatarios de los headers: Cc a la vista, Bcc lo saca antes de entregar.
        ...(cc ? { Cc: cc } : {}),
        ...(bcc ? { Bcc: bcc } : {}),
        // Baja en un click desde el cliente de correo (RFC 8058): POST al mismo link.
        ...(input.unsubscribeLabel && token
          ? { 'List-Unsubscribe': `<${unsubscribeUrl(token)}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
          : {}),
      },
    });
    try {
      const gmailThread = input.threadId && !input.threadId.startsWith('zs-') ? input.threadId : null;
      const sent = await gmailSend(gmail.token, mime, gmailThread);
      gmailId = sent.id || emailId;
      threadId = sent.threadId || threadId;
      messageId = sent.id ? await gmailMessageIdHeader(gmail.token, sent.id) : '';
    } catch {
      return { ok: false, error: 'send_failed' };
    }
    via = 'gmail';
    source = 'gmail';
    fromEmail = gmail.email;
  } else {
    if (input.requireGmail) return { ok: false, error: 'gmail_not_connected' };
    // Por el remitente del sistema, a nombre del workspace: los límites de email a personas de afuera (lib/outbound-guard.ts).
    // Cada destinatario de más cuenta en el tope del día, igual que el primero (que reserva sendEmail).
    const guard = await import('./outbound-guard');
    const reserved: Array<string | null> = [];
    for (const extra of [...recipients.to.slice(1), ...recipients.cc, ...recipients.bcc]) {
      const verdict = await guard.reserveOutbound({ ownerId: userId, source: 'crm' }, extra);
      if (!verdict.ok) {
        for (const id of reserved) await guard.releaseOutbound(id);
        return { ok: false, error: `outbound_${verdict.reason}` };
      }
      reserved.push(verdict.id);
    }
    const sent = await sendEmail({
      to,
      ...(cc ? { cc: recipients.cc } : {}),
      ...(bcc ? { bcc: recipients.bcc } : {}),
      subject: input.subject,
      text: bodyText,
      html,
      ...(files.length || inlineImages.length
        ? {
            attachments: [
              ...inlineImages.map((img) => ({ filename: img.filename, content: img.data.toString('base64'), contentType: img.mimetype, encoding: 'base64' as const, contentId: img.cid })),
              ...files.map((f) => ({ filename: f.filename, content: f.data.toString('base64'), contentType: f.mimetype, encoding: 'base64' as const })),
            ],
          }
        : {}),
      // La respuesta lleva los headers del hilo: el programa de correo de quien la recibe la agrupa con lo anterior.
      ...(replyHeaders.inReplyTo ? { headers: { 'In-Reply-To': replyHeaders.inReplyTo, References: replyHeaders.references } } : {}),
      outbound: { ownerId: userId, source: 'crm' },
    });
    if (!sent.ok) {
      for (const id of reserved) await guard.releaseOutbound(id);
      return { ok: false, error: sent.error ?? 'send_failed' };
    }
    via = 'system';
    threadId = threadId || `zs-${emailId}`;
  }

  const db = getDb();
  await db
    .prepare(
      `INSERT INTO crm_emails
         (id, user_id, contact_id, gmail_id, thread_id, source, direction, from_email, to_emails, cc_emails, bcc_emails,
          subject, snippet, body_text, body_html, sent_at, created_at, message_id, in_reply_to, person_id, tracking_token,
          enrollment_id, step_id, attachments, body_md)
       VALUES (?, ?, ?, ?, ?, ?, 'out', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      emailId,
      userId,
      input.contactId,
      gmailId,
      threadId,
      source,
      fromEmail,
      to,
      cc,
      bcc,
      input.subject,
      bodyText.slice(0, 200),
      bodyText.slice(0, BODY_TEXT_MAX),
      sanitizeEmailHtml(html),
      sentAt,
      sentAt,
      messageId,
      replyHeaders.inReplyTo,
      input.senderId,
      token,
      input.enrollmentId ?? null,
      input.stepId ?? null,
      input.attachments?.stored.length ? JSON.stringify(input.attachments.stored) : '',
      bodyMd,
    );
  await db
    .prepare('INSERT OR IGNORE INTO crm_email_contacts (email_id, contact_id, user_id) VALUES (?, ?, ?)')
    .run(emailId, input.contactId, userId);
  // Los demás destinatarios a la vista (Para y CC) que ya son contactos: el email aparece también en su ficha.
  // Los de CCO no: quien mira esa ficha no tiene por qué saber que hubo copia oculta.
  const others = [...recipients.to, ...recipients.cc];
  if (others.length > 1 || recipients.cc.length) {
    const known = await contactsByEmails(userId, others).catch(() => null);
    for (const contactId of new Set([...(known?.values() ?? [])].map((c) => c.id))) {
      if (contactId === input.contactId) continue;
      await db.prepare('INSERT OR IGNORE INTO crm_email_contacts (email_id, contact_id, user_id) VALUES (?, ?, ?)').run(emailId, contactId, userId);
    }
  }

  // Actividad "email" (reportes de actividad); el timeline la muestra dentro del thread.
  const activity = await createActivity(userId, {
    type: 'email',
    subject: input.subject,
    body: bodyText.slice(0, 5000),
    direction: 'outbound',
    contactId: input.contactId,
    dealId: input.dealId ?? null,
    companyId: input.companyId ?? null,
    ticketId: input.ticketId ?? null,
    ownerId: input.senderId,
  }).catch(() => null);
  if (activity) await db.prepare('UPDATE crm_emails SET activity_id = ? WHERE id = ?').run(activity.id, emailId);

  const email = (await db.prepare('SELECT * FROM crm_emails WHERE id = ?').get(emailId)) as CrmEmailRow;
  const sent = {
    email: { id: email.id, subject: email.subject, to: email.to_emails, threadId: email.thread_id, via },
    contactId: input.contactId,
    sequence: input.enrollmentId ? { enrollmentId: input.enrollmentId, stepId: input.stepId ?? null } : null,
  };
  const { crmEventOptions } = await import('./crm-event-privacy');
  await emitEvent(userId, 'email.sent', sent, await crmEventOptions(userId, 'email.sent', sent));
  return { ok: true, email, via };
}

/**
 * Condición SQL: la persona ve el email `e` (alias de crm_emails): es suyo
 * (person_id: su buzón o lo que mandó ella) o tiene un contacto que ve, el
 * principal o uno asociado. Sin alcance, todos ('1'). Sin persona, ninguno es
 * "suyo" (un person_id vacío o NULL no cuenta).
 */
export function emailVisibleSql(scope: OwnerScope | undefined, personId: string): { sql: string; args: string[] } {
  const c = scopeAnd('vc', scope);
  if (!c.sql) return { sql: '1', args: [] };
  return {
    sql: `((? != '' AND COALESCE(e.person_id, '') = ?) OR EXISTS (SELECT 1 FROM crm_contacts vc WHERE vc.user_id = e.user_id
            AND (vc.id = e.contact_id OR vc.id IN (SELECT vec.contact_id FROM crm_email_contacts vec WHERE vec.email_id = e.id))${c.sql}))`,
    args: [personId, personId, ...c.args],
  };
}

/** Condición SQL (sobre `alias` de crm_emails): su thread no tiene ningún email que la persona no ve. */
function threadAllVisibleSql(alias: string, scope: OwnerScope | undefined, personId: string): { sql: string; args: string[] } {
  const vis = emailVisibleSql(scope, personId);
  if (vis.sql === '1') return { sql: '1', args: [] };
  return {
    sql: `NOT EXISTS (SELECT 1 FROM crm_emails e WHERE e.user_id = ${alias}.user_id AND e.thread_id = ${alias}.thread_id AND NOT ${vis.sql})`,
    args: vis.args,
  };
}

/**
 * ¿El thread tiene algún email del workspace que la persona no ve? Un thread
 * así no se usa para responder ni para registrar en él (no entra un email
 * en una conversación que la persona no ve, ni se toma su Message-ID).
 */
export async function threadHasHiddenEmail(userId: string, threadId: string, scope: OwnerScope | undefined, personId: string): Promise<boolean> {
  const vis = emailVisibleSql(scope, personId);
  if (vis.sql === '1') return false;
  const row = await getDb()
    .prepare(`SELECT 1 AS x FROM crm_emails e WHERE e.user_id = ? AND e.thread_id = ? AND NOT ${vis.sql} LIMIT 1`)
    .get(userId, threadId, ...vis.args);
  return !!row;
}

/** Un Message-ID bien formado (`<algo@algo>`, sin espacios ni saltos de línea; sin los <> se le agregan) o ''. Los de emails recibidos los escribe quien manda. */
export function cleanMessageId(raw: string | null | undefined): string {
  const v = (raw ?? '').trim();
  if (!v || v.length > 500) return '';
  const id = v.startsWith('<') ? v : `<${v}>`;
  return /^<[^<>\s@]+@[^<>\s@]+>$/.test(id) ? id : '';
}

/** Cuántos Message-ID entran en References: el primero del hilo y los últimos, como hacen los programas de correo. */
const REFERENCES_MAX = 20;

/**
 * Headers para que una respuesta quede dentro del hilo en Gmail, Outlook y los demás (RFC 5322): In-Reply-To es el
 * Message-ID del email que se responde y References, los del hilo del más viejo al más nuevo, terminando en ese.
 * Lo que no es un Message-ID bien formado se descarta.
 */
export function threadHeaders(inReplyTo: string | null | undefined, references?: string | null): { inReplyTo: string; references: string } {
  const parent = cleanMessageId(inReplyTo);
  if (!parent) return { inReplyTo: '', references: '' };
  const chain: string[] = [];
  for (const raw of (references ?? '').split(/\s+/)) {
    const id = cleanMessageId(raw);
    if (id && id !== parent && !chain.includes(id)) chain.push(id);
  }
  const kept = chain.length > REFERENCES_MAX - 1 ? [chain[0], ...chain.slice(-(REFERENCES_MAX - 2))] : chain;
  return { inReplyTo: parent, references: [...kept, parent].join(' ') };
}

/**
 * Datos para responder en un thread del workspace: el Message-ID del último mensaje que tiene uno (In-Reply-To) y los
 * del hilo en orden (References). Con alcance, solo un thread cuyos emails ve todos quien responde (`personId`: los
 * suyos cuentan como vistos); si no, null, como uno que no existe. El chequeo y la lectura van en la misma consulta.
 */
export async function threadReplyInfo(
  userId: string,
  threadId: string,
  scope: OwnerScope | undefined,
  personId: string,
): Promise<{ threadId: string; inReplyTo: string; references: string; subject: string } | null> {
  const all = threadAllVisibleSql('te', scope, personId);
  const rows = (await getDb()
    .prepare(
      `SELECT te.thread_id, te.message_id, te.subject FROM crm_emails te WHERE te.user_id = ? AND te.thread_id = ? AND ${all.sql}
       ORDER BY te.sent_at DESC, te.id DESC LIMIT 200`,
    )
    .all(userId, threadId, ...all.args)) as Array<{ thread_id: string; message_id: string; subject: string }>;
  const last = rows[0];
  if (!last) return null;
  // Lo mandado por el envío del sistema no guarda Message-ID: se responde al último mensaje que sí tiene.
  const ids = rows.map((r) => cleanMessageId(r.message_id)).filter(Boolean);
  const headers = threadHeaders(ids[0], [...ids].reverse().join(' '));
  return { threadId: last.thread_id, inReplyTo: headers.inReplyTo, references: headers.references, subject: last.subject };
}

/**
 * Los hilos de los emails mandados desde un ticket (`activityIds`: las actividades de email de su timeline, ya
 * filtradas por quien mira), con todos sus mensajes que la persona ve: lo que respondió el contacto llega con la
 * sincronización de Gmail u Outlook y queda en el mismo hilo. `activityIds` de vuelta: las actividades que ya salen
 * dentro de un hilo y no van como tarjeta suelta.
 */
export async function listTicketEmailThreads(
  userId: string,
  activityIds: string[],
  scope: OwnerScope | undefined,
  personId: string,
): Promise<{ threads: EmailThreadView[]; activityIds: string[] }> {
  const ids = [...new Set(activityIds)].slice(0, 500);
  if (!ids.length) return { threads: [], activityIds: [] };
  const vis = emailVisibleSql(scope, personId);
  const marks = ids.map(() => '?').join(',');
  const rows = (await getDb()
    .prepare(
      `SELECT e.* FROM crm_emails e
       WHERE e.user_id = ? AND ${THREAD_KEY} IN (
         SELECT COALESCE(NULLIF(te.thread_id, ''), te.id) FROM crm_emails te WHERE te.user_id = ? AND te.activity_id IN (${marks}))
         AND ${vis.sql}
       ORDER BY e.sent_at DESC, e.id DESC LIMIT 2000`,
    )
    .all(userId, userId, ...ids, ...vis.args)) as CrmEmailRow[];
  if (!rows.length) return { threads: [], activityIds: [] };
  // Un hilo entra solo si la persona ve en él un email del ticket (no por otro email del mismo hilo).
  const fromTicket = new Set(ids);
  const keep = new Set(rows.filter((r) => r.activity_id && fromTicket.has(r.activity_id)).map((r) => r.thread_id || r.id));
  const kept = rows.filter((r) => keep.has(r.thread_id || r.id));
  return { threads: await threadsFromRows(kept), activityIds: kept.map((r) => r.activity_id).filter((v): v is string => Boolean(v)) };
}

// ---------- Threads para el timeline ----------

export interface EmailMessageView {
  id: string;
  direction: 'in' | 'out';
  from: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  snippet: string;
  body: string;
  /** El cuerpo con formato (markdown), en los emails que salieron del composer con formato. */
  bodyMd?: string;
  sentAt: string;
  source: string;
  tracked: boolean;
  openCount: number;
  clickCount: number;
  lastOpenedAt: string | null;
  clicks: Array<{ url: string; count: number }>;
  /** Adjuntos guardados (los de la dirección BCC, en los archivos de su actividad). */
  files?: Array<{ id: string; filename: string; content_type: string; size: number; url: string }>;
}

export interface EmailThreadView {
  threadId: string;
  /** La actividad que registra el thread (la de su primer email que tiene una): ahí cuelga su hilo de comentarios (C1). */
  activityId?: string | null;
  subject: string;
  lastAt: string;
  messages: EmailMessageView[];
}

/**
 * Emails de un contacto / company / deal agrupados por thread (más reciente
 * primero). Para deals: los de sus contactos asociados.
 */
export async function listEmailThreads(
  userId: string,
  f: { contactId?: string; companyId?: string; dealId?: string; limit?: number; contactIds?: string[] },
): Promise<{ threads: EmailThreadView[]; activityIds: string[] }> {
  const db = getDb();
  const limit = Math.min(Math.max(f.limit ?? 100, 1), 300);
  let where: string;
  let arg: string | string[];
  if (f.contactIds) {
    // Contactos ya filtrados por quien mira (lib/crm-timeline.ts visibleEmailContacts).
    if (!f.contactIds.length) return { threads: [], activityIds: [] };
    const ids = f.contactIds.slice(0, 2000);
    where = `ec.contact_id IN (${ids.map(() => '?').join(',')})`;
    arg = ids;
  } else if (f.contactId) {
    where = 'ec.contact_id = ?';
    arg = f.contactId;
  } else if (f.companyId) {
    where = 'ec.contact_id IN (SELECT contact_id FROM crm_contact_companies WHERE user_id = ec.user_id AND company_id = ?)';
    arg = f.companyId;
  } else if (f.dealId) {
    where = 'ec.contact_id IN (SELECT contact_id FROM crm_deal_contacts WHERE deal_id = ?)';
    arg = f.dealId;
  } else {
    return { threads: [], activityIds: [] };
  }
  const rows = (await db
    .prepare(
      `SELECT DISTINCT e.* FROM crm_emails e
       JOIN crm_email_contacts ec ON ec.email_id = e.id
       WHERE ec.user_id = ? AND ${where}
       ORDER BY e.sent_at DESC LIMIT ?`,
    )
    .all(userId, ...(Array.isArray(arg) ? arg : [arg]), limit)) as CrmEmailRow[];
  if (!rows.length) return { threads: [], activityIds: [] };
  const threads = await threadsFromRows(rows);
  return { threads, activityIds: rows.map((r) => r.activity_id).filter((v): v is string => Boolean(v)) };
}

/** Clave del thread de un email: su thread_id o, si no tiene, el propio email. */
const THREAD_KEY = "COALESCE(NULLIF(e.thread_id, ''), e.id)";

/** Threads por página en el timeline de la ficha (los mensajes de cada thread vienen enteros). */
export const EMAIL_THREAD_PAGE = 50;

/**
 * Una página de threads de los contactos dados (ya filtrados por quien mira), del más reciente al más
 * viejo, con todos sus mensajes: "Cargar más" del timeline pide la siguiente y llega a todo el historial
 * sin partir un thread entre dos páginas.
 */
export async function listEmailThreadPage(
  userId: string,
  contactIds: string[],
  opts: { offset?: number; limit?: number } = {},
): Promise<{ threads: EmailThreadView[]; hasMore: boolean; nextOffset: number }> {
  const offset = Math.max(opts.offset ?? 0, 0);
  const limit = Math.min(Math.max(opts.limit ?? EMAIL_THREAD_PAGE, 1), 200);
  const ids = contactIds.slice(0, 2000);
  if (!ids.length) return { threads: [], hasMore: false, nextOffset: offset };
  const db = getDb();
  const marks = ids.map(() => '?').join(',');
  const keys = (await db
    .prepare(
      `SELECT ${THREAD_KEY} AS tk, MAX(e.sent_at) AS last_at FROM crm_emails e
       JOIN crm_email_contacts ec ON ec.email_id = e.id
       WHERE ec.user_id = ? AND ec.contact_id IN (${marks})
       GROUP BY tk ORDER BY last_at DESC, tk DESC LIMIT ? OFFSET ?`,
    )
    .all(userId, ...ids, limit + 1, offset)) as Array<{ tk: string }>;
  const hasMore = keys.length > limit;
  const page = keys.slice(0, limit).map((k) => k.tk);
  if (!page.length) return { threads: [], hasMore: false, nextOffset: offset };
  const rows = (await db
    .prepare(
      `SELECT DISTINCT e.* FROM crm_emails e
       JOIN crm_email_contacts ec ON ec.email_id = e.id
       WHERE ec.user_id = ? AND ec.contact_id IN (${marks}) AND ${THREAD_KEY} IN (${page.map(() => '?').join(',')})
       ORDER BY e.sent_at DESC, e.id DESC LIMIT 5000`,
    )
    .all(userId, ...ids, ...page)) as CrmEmailRow[];
  const threads = await threadsFromRows(rows);
  // El orden de la página (último mensaje primero), aunque dos threads compartan la misma hora.
  const order = new Map(page.map((k, i) => [k, i]));
  threads.sort((a, b) => (order.get(a.threadId) ?? 0) - (order.get(b.threadId) ?? 0));
  return { threads, hasMore, nextOffset: offset + page.length };
}

/**
 * Totales del timeline para los contactos dados: cuántos threads hay y los ids de las actividades que
 * registran sus emails (esas tarjetas no van sueltas: el email sale dentro de su thread).
 */
export async function emailTimelineIndex(userId: string, contactIds: string[]): Promise<{ threadCount: number; activityIds: string[] }> {
  const ids = contactIds.slice(0, 2000);
  if (!ids.length) return { threadCount: 0, activityIds: [] };
  const db = getDb();
  const marks = ids.map(() => '?').join(',');
  const [count, acts] = await Promise.all([
    db
      .prepare(
        `SELECT COUNT(DISTINCT ${THREAD_KEY}) AS n FROM crm_emails e
         JOIN crm_email_contacts ec ON ec.email_id = e.id
         WHERE ec.user_id = ? AND ec.contact_id IN (${marks})`,
      )
      .get(userId, ...ids) as Promise<{ n: number } | undefined>,
    db
      .prepare(
        `SELECT DISTINCT e.activity_id AS id FROM crm_emails e
         JOIN crm_email_contacts ec ON ec.email_id = e.id
         WHERE ec.user_id = ? AND ec.contact_id IN (${marks}) AND e.activity_id IS NOT NULL AND e.activity_id <> ''
         LIMIT 20000`,
      )
      .all(userId, ...ids) as Promise<Array<{ id: string }>>,
  ]);
  return { threadCount: Number(count?.n ?? 0), activityIds: acts.map((r) => r.id) };
}

/** Los emails (del más nuevo al más viejo) agrupados por thread, con clics y adjuntos. */
async function threadsFromRows(rows: CrmEmailRow[]): Promise<EmailThreadView[]> {
  if (!rows.length) return [];
  const db = getDb();
  const clickRows = (await db
    .prepare(
      `SELECT email_id, url, COUNT(*) AS n FROM crm_email_events
       WHERE kind = 'click' AND email_id IN (${rows.map(() => '?').join(',')})
       GROUP BY email_id, url ORDER BY n DESC`,
    )
    .all(...rows.map((r) => r.id))) as Array<{ email_id: string; url: string; n: number }>;
  const clicksBy = new Map<string, Array<{ url: string; count: number }>>();
  for (const c of clickRows) {
    const list = clicksBy.get(c.email_id) ?? [];
    list.push({ url: c.url, count: Number(c.n) });
    clicksBy.set(c.email_id, list);
  }

  const activityOf = rows.map((r) => r.activity_id).filter((v): v is string => Boolean(v));
  const filesBy = activityOf.length ? await (await import('./crm-files')).listActivityFiles(activityOf) : new Map<string, never[]>();

  const byThread = new Map<string, EmailThreadView>();
  for (const e of rows) {
    // Archivos de la actividad (lo que llegó por la dirección BCC) y los adjuntos de lo mandado desde el CRM.
    const files = [...((e.activity_id ? filesBy.get(e.activity_id) : undefined) ?? []), ...parseStoredAttachments(e.attachments)];
    const key = e.thread_id || e.id;
    const msg: EmailMessageView = {
      id: e.id,
      direction: e.direction,
      from: e.from_email,
      to: e.to_emails,
      cc: e.cc_emails ?? '',
      // La copia oculta solo existe en lo mandado desde el CRM, y solo se muestra en ese email saliente.
      bcc: e.direction === 'out' ? (e.bcc_emails ?? '') : '',
      subject: e.subject,
      snippet: e.snippet,
      body: (e.body_text || (e.body_html ? htmlToText(e.body_html) : '') || e.snippet).slice(0, 20_000),
      ...(e.body_md ? { bodyMd: e.body_md } : {}),
      sentAt: e.sent_at,
      source: e.source,
      tracked: Boolean(e.tracking_token),
      openCount: Number(e.open_count ?? 0),
      clickCount: Number(e.click_count ?? 0),
      lastOpenedAt: e.last_opened_at ?? null,
      clicks: clicksBy.get(e.id) ?? [],
      ...(files?.length
        ? { files: files.map((f) => ({ id: f.id, filename: f.filename, content_type: f.content_type, size: Number(f.size), url: f.url })) }
        : {}),
    };
    const t = byThread.get(key);
    if (t) {
      t.messages.push(msg);
    } else {
      // El título del hilo es el asunto sin el "Re:" de las respuestas. Un reenvío conserva su "Fwd:": es otro hilo y así se distingue del original.
      byThread.set(key, { threadId: key, subject: e.subject.replace(/^re:\s*/i, '') || '', lastAt: e.sent_at, messages: [msg] });
    }
    // Las filas vienen del más nuevo al más viejo: la última que se ve con actividad es la del primer email.
    if (e.activity_id) byThread.get(key)!.activityId = e.activity_id;
  }
  const threads = [...byThread.values()].map((t) => ({
    ...t,
    messages: t.messages.sort((a, b) => a.sentAt.localeCompare(b.sentAt)),
  }));
  return threads;
}

/** Item de timeline con un thread de emails. */
export interface ThreadTimelineItem {
  id: string;
  type: 'email';
  subject: string;
  body: string;
  due_at: null;
  done: 0;
  pinned: 0;
  direction: string;
  outcome: string;
  duration_min: null;
  created_at: string;
  external: true;
  thread: EmailThreadView;
}

/**
 * Timeline: actividades (sin las "email" que ya están dentro de un thread)
 * + un item por thread. Pinned primero, después por fecha desc.
 */
export function mergeTimelineWithThreads<T extends { id: string; pinned: 0 | 1; due_at: string | null; created_at: string }>(
  activities: T[],
  threads: { threads: EmailThreadView[]; activityIds: string[] },
): Array<T | ThreadTimelineItem> {
  const hidden = new Set(threads.activityIds);
  const items: ThreadTimelineItem[] = threads.threads.map((t) => {
    const last = t.messages[t.messages.length - 1];
    return {
      id: `thread-${t.threadId}`,
      type: 'email',
      subject: t.subject || last?.subject || '',
      body: last?.snippet ?? '',
      due_at: null,
      done: 0,
      pinned: 0,
      direction: last?.direction === 'out' ? 'outbound' : 'inbound',
      outcome: '',
      duration_min: null,
      created_at: t.lastAt,
      external: true,
      thread: t,
    };
  });
  const key = (iso: string): string => (iso.includes('T') ? iso : iso.replace(' ', 'T'));
  return [...activities.filter((a) => !hidden.has(a.id)), ...items].sort((a, b) => {
    if (a.pinned !== b.pinned) return b.pinned - a.pinned;
    return key(b.due_at ?? b.created_at).localeCompare(key(a.due_at ?? a.created_at));
  });
}
