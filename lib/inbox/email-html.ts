/**
 * Inbox: el HTML de un correo recibido, para verlo como en Gmail sin que pueda hacer nada en zerosoft. Se sirve como
 * un documento aparte (/api/inbox/media/<id>?html=1) adentro de un iframe con sandbox sin scripts y sin formularios.
 * Comparte el origen (allow-same-origin) solo para que la conversación mida su alto: sin scripts, nada adentro puede
 * leer cookies ni sesión. La política de contenido no deja cargar nada de afuera: las
 * imágenes remotas solo con ?images=1 ("Cargar imágenes"), y los links abren en otra pestaña sin opener ni referrer.
 * Server-only.
 */
import sanitizeHtml from 'sanitize-html';
import { getDb } from '../db';
import { OWN_PIXEL_RE } from './read-receipts';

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
    // allow-same-origin: solo para que la conversación mida el alto del documento (MailFrame). Sin allow-scripts ni
    // script-src no corre ningún script, así que el origen no le da al correo nada que usar.
    'sandbox allow-same-origin allow-popups allow-popups-to-escape-sandbox',
  ].join('; ');
}

/** Lo que un correo usa para verse bien: formato, tablas, imágenes. Nada de scripts, marcos, formularios, <meta>, <link> ni <base>. */
const ALLOWED_TAGS = [
  ...sanitizeHtml.defaults.allowedTags,
  'img', 'map', 'area', 'font', 'center', 'span', 'div', 'style', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'u', 's', 'strike', 'small', 'big', 'sub', 'sup', 'col', 'colgroup',
];
const COMMON_ATTRS = ['style', 'class', 'id', 'align', 'valign', 'width', 'height', 'bgcolor', 'background', 'color', 'border', 'cellpadding', 'cellspacing', 'dir', 'lang', 'title', 'role'];

/**
 * Las imágenes del propio correo (src="cid:…", como el logo de una firma): no son de afuera, así que se ven sin
 * "Cargar imágenes". La política del marco no deja pedir nada a zerosoft (img-src solo data:, y https: con "Cargar
 * imágenes"), así que van dentro del documento como data:. Solo PNG, JPEG, GIF y WebP
 * verificados por sus bytes, hasta 20, de 1 MB cada una y 2,5 MB en total; en el documento, cada <img> que usa una cuenta
 * (una imagen repetida no se copia sin fin): hasta INLINE_DOCUMENT_CHARS de data: (la respuesta entra en una función).
 */
export const INLINE_IMAGE_MAX_BYTES = 1_000_000;
export const INLINE_IMAGES_TOTAL_BYTES = 2_500_000;
export const INLINE_DOCUMENT_CHARS = 3_400_000;
/** Lo que se espera a Gmail por las imágenes del correo antes de mostrarlo sin ellas. */
export const INLINE_IMAGES_DEADLINE_MS = 5_000;
const INLINE_IMAGES_MAX = 20;

const IMAGE_MAGIC: Array<[string, (b: Buffer) => boolean]> = [
  ['image/png', (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47],
  ['image/jpeg', (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/gif', (b) => b.length > 6 && b.subarray(0, 4).toString('latin1') === 'GIF8'],
  ['image/webp', (b) => b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'],
];

/** El tipo de imagen por sus bytes (no por lo que dice el correo), o null si no es una de las que se muestran. */
export function imageTypeOf(bytes: Buffer): string | null {
  return IMAGE_MAGIC.find(([, ok]) => ok(bytes))?.[0] ?? null;
}

/** Un Content-ID normalizado (sin <>, decodificado, en minúsculas), para comparar el del HTML con el de la parte. */
export const cidKey = (raw: string) => {
  let v = raw.trim();
  try {
    v = decodeURIComponent(v);
  } catch {
    // Queda como vino.
  }
  return v.replace(/^<|>$/g, '').trim().toLowerCase();
};

/** Los Content-ID que usa el HTML del correo (src="cid:…"), sin repetir y hasta 20. */
export function cidsIn(html: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/\bsrc\s*=\s*["']?\s*cid:([^"'\s>]+)/gi)) {
    out.add(cidKey(m[1]));
    if (out.size >= INLINE_IMAGES_MAX) break;
  }
  return [...out];
}

/**
 * Las imágenes del correo que pide el HTML, como data: (Content-ID → data:…). Se piden juntas con `loadAll` (Gmail, con
 * la cuenta del correo: el mensaje una vez); la que falla, no es imagen o se pasa del tamaño queda afuera (se ve el
 * texto alternativo).
 */
export async function inlineCidImages<R extends { part: string; cid?: string; size: number }>(cids: string[], refs: R[], loadAll: (refs: R[]) => Promise<Map<string, Buffer>>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const wanted: Array<[string, R]> = [];
  for (const cid of cids.slice(0, INLINE_IMAGES_MAX)) {
    const ref = refs.find((r) => r.cid && cidKey(r.cid) === cid);
    if (ref && ref.size <= INLINE_IMAGE_MAX_BYTES) wanted.push([cid, ref]);
  }
  if (!wanted.length) return out;
  const bytesOf = await loadAll(wanted.map(([, r]) => r)).catch(() => new Map<string, Buffer>());
  let total = 0;
  for (const [cid, ref] of wanted) {
    const bytes = bytesOf.get(ref.part);
    if (!bytes || bytes.length > INLINE_IMAGE_MAX_BYTES || total + bytes.length > INLINE_IMAGES_TOTAL_BYTES) continue;
    const type = imageTypeOf(bytes);
    if (!type) continue;
    total += bytes.length;
    out.set(cid, `data:${type};base64,${bytes.toString('base64')}`);
  }
  return out;
}

/** Un link de un correo: siempre a otra pestaña, sin opener ni referrer (también los <area> de un mapa de imagen). */
const toNewTab = (tagName: string, attribs: Record<string, string>) => ({ tagName, attribs: { ...attribs, target: '_blank', rel: 'noopener noreferrer' } });

/**
 * El documento a servir: el HTML del correo pasado por un parser (sanitize-html): sin scripts, sin <meta> (refresh),
 * sin <link> (prefetch), sin <base>, sin formularios ni marcos, con cada <a> y <area> a otra pestaña sin opener. El
 * sandbox del iframe y la política de contenido son la segunda capa (aunque algo pasara, no corre ni carga nada).
 * `inline`: las imágenes del propio correo (cid:) como data: (inlineCidImages); una cid: sin la suya queda sin src.
 */
export function emailHtmlDocument(html: string, inline: Map<string, string> = new Map()): string {
  // Cada <img> que usa una imagen del correo cuenta: una repetida mil veces no arma una respuesta enorme.
  let budget = INLINE_DOCUMENT_CHARS;
  const img = (tagName: string, attribs: Record<string, string>) => {
    const src = attribs.src ?? '';
    // Nuestro pixel de confirmación de lectura (un correo mío citado en una respuesta): sin src, así verlo acá no cuenta
    // como que lo abrió quien lo recibió (lib/inbox/read-receipts.ts).
    if (OWN_PIXEL_RE.test(src)) {
      const { src: _own, ...rest } = attribs;
      void _own;
      return { tagName, attribs: rest };
    }
    if (!/^\s*cid:/i.test(src)) return { tagName, attribs };
    const data = inline.get(cidKey(src.replace(/^\s*cid:/i, '')));
    const { src: _drop, ...rest } = attribs;
    void _drop;
    if (!data || data.length > budget) return { tagName, attribs: rest };
    budget -= data.length;
    return { tagName, attribs: { ...rest, src: data } };
  };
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
    transformTags: { a: toNewTab, area: toNewTab, img },
  });
  const head = '<meta charset="utf-8"><meta name="referrer" content="no-referrer"><base target="_blank"><style>html,body{margin:0;padding:8px;background:#fff;color:#111;font-family:Arial,Helvetica,sans-serif;font-size:14px;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}</style>';
  return `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
}

/**
 * El HTML de un correo para reenviarlo (lib/inbox/forward.ts): pasado por el mismo parser (sin scripts, formularios,
 * marcos, <meta>, <link> ni <base>), sin nuestro pixel de confirmación de lectura y con cada imagen del propio correo
 * (cid:) apuntando al Content-ID nuevo con el que sale (`cids`: el de antes, normalizado con cidKey, al nuevo). Una
 * cid: sin el suyo queda sin src (se ve su texto alternativo). Los links quedan como venían. Puro.
 */
export function forwardableHtml(html: string, cids: Map<string, string> = new Map()): string {
  const img = (tagName: string, attribs: Record<string, string>) => {
    const src = attribs.src ?? '';
    const { src: _drop, ...rest } = attribs;
    void _drop;
    if (OWN_PIXEL_RE.test(src)) return { tagName, attribs: rest };
    if (!/^\s*cid:/i.test(src)) return { tagName, attribs };
    const next = cids.get(cidKey(src.replace(/^\s*cid:/i, '')));
    return { tagName, attribs: next ? { ...rest, src: `cid:${next}` } : rest };
  };
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowVulnerableTags: true,
    allowedAttributes: {
      '*': COMMON_ATTRS,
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
    allowedSchemesByTag: { img: ['http', 'https', 'data', 'cid'] },
    allowProtocolRelative: false,
    transformTags: { img },
  });
}
