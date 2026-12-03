/**
 * Inbox: el HTML de un correo recibido, para verlo como en Gmail sin que pueda hacer nada en zerosoft. Se sirve como
 * un documento aparte (/api/inbox/media/<id>?html=1) adentro de un iframe con sandbox sin scripts, sin formularios y
 * sin el origen de zerosoft (ni cookies ni sesión). La política de contenido no deja cargar nada de afuera: las
 * imágenes remotas solo con ?images=1 ("Cargar imágenes"), y los links abren en otra pestaña sin opener ni referrer.
 * Server-only.
 */
import sanitizeHtml from 'sanitize-html';
import { getDb } from '../db';

/** Más que esto no se guarda (un boletín enorme se ve en texto). */
export const EMAIL_HTML_MAX = 500_000;

/** Guarda el HTML de un correo recibido (si no tiene todavía). */
export async function storeEmailHtml(owner: string, threadId: string, externalId: string, html: string): Promise<void> {
  if (!html.trim() || html.length > EMAIL_HTML_MAX) return;
  await getDb()
    .prepare(
      `INSERT INTO inbox_email_html (message_id, owner_id, html)
       SELECT m.id, m.owner_id, ? FROM inbox_messages m WHERE m.thread_id = ? AND m.external_id = ? AND m.owner_id = ?
       ON CONFLICT (message_id) DO NOTHING`,
    )
    .run(html, threadId, externalId, owner);
}

/** De estos mensajes, cuáles tienen HTML guardado. */
export async function messagesWithHtml(owner: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = (await getDb()
    .prepare(`SELECT message_id FROM inbox_email_html WHERE owner_id = ? AND message_id IN (${ids.map(() => '?').join(',')})`)
    .all(owner, ...ids)) as Array<{ message_id: string }>;
  return new Set(rows.map((r) => r.message_id));
}

export async function getEmailHtml(owner: string, messageId: string): Promise<string | null> {
  const row = (await getDb().prepare('SELECT html FROM inbox_email_html WHERE message_id = ? AND owner_id = ?').get(messageId, owner)) as { html: string } | undefined;
  return row?.html ?? null;
}

/**
 * La política de contenido del documento: nada de scripts, ni formularios, ni marcos, ni cargas de afuera. Con
 * `images`, las imágenes remotas (https) sí. Los estilos en línea del correo se respetan.
 */
export function emailHtmlCsp(images: boolean): string {
  return [
    "default-src 'none'",
    `img-src data:${images ? ' https:' : ''}`,
    "style-src 'unsafe-inline'",
    "font-src data:",
    "form-action 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
    // Solo lo enmarca zerosoft (la conversación de Inbox).
    "frame-ancestors 'self'",
    'sandbox allow-popups allow-popups-to-escape-sandbox',
  ].join('; ');
}

/** Lo que un correo usa para verse bien: formato, tablas, imágenes. Nada de scripts, marcos, formularios, <meta>, <link> ni <base>. */
const ALLOWED_TAGS = [
  ...sanitizeHtml.defaults.allowedTags,
  'img', 'map', 'area', 'font', 'center', 'span', 'div', 'style', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'u', 's', 'strike', 'small', 'big', 'sub', 'sup', 'col', 'colgroup',
];
const COMMON_ATTRS = ['style', 'class', 'id', 'align', 'valign', 'width', 'height', 'bgcolor', 'background', 'color', 'border', 'cellpadding', 'cellspacing', 'dir', 'lang', 'title', 'role'];

/** Un link de un correo: siempre a otra pestaña, sin opener ni referrer (también los <area> de un mapa de imagen). */
const toNewTab = (tagName: string, attribs: Record<string, string>) => ({ tagName, attribs: { ...attribs, target: '_blank', rel: 'noopener noreferrer' } });

/**
 * El documento a servir: el HTML del correo pasado por un parser (sanitize-html): sin scripts, sin <meta> (refresh),
 * sin <link> (prefetch), sin <base>, sin formularios ni marcos, con cada <a> y <area> a otra pestaña sin opener. El
 * sandbox del iframe y la política de contenido son la segunda capa (aunque algo pasara, no corre ni carga nada).
 */
export function emailHtmlDocument(html: string): string {
  const body = sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowVulnerableTags: true,
    allowedAttributes: {
      '*': COMMON_ATTRS,
      // target y rel los pone toNewTab (siempre _blank y noopener noreferrer): lo que traía el correo se pisa.
      a: ['href', 'name', 'target', 'rel', ...COMMON_ATTRS],
      area: ['href', 'shape', 'coords', 'alt', 'target', 'rel', ...COMMON_ATTRS],
      img: ['src', 'alt', 'usemap', ...COMMON_ATTRS],
      map: ['name'],
      font: ['face', 'size', 'color'],
      td: ['colspan', 'rowspan', ...COMMON_ATTRS],
      th: ['colspan', 'rowspan', ...COMMON_ATTRS],
      ol: ['start', 'type', ...COMMON_ATTRS],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: { img: ['http', 'https', 'data'] },
    allowProtocolRelative: false,
    transformTags: { a: toNewTab, area: toNewTab },
  });
  const head = '<meta charset="utf-8"><meta name="referrer" content="no-referrer"><base target="_blank"><style>html,body{margin:0;padding:8px;background:#fff;color:#111;font-family:Arial,Helvetica,sans-serif;font-size:14px;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}</style>';
  return `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
}
