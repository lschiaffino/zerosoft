/**
 * Inbox: leer el encabezado List-Unsubscribe de un correo (RFC 2369) y List-Unsubscribe-Post (RFC 8058, la baja en
 * un clic). Sin dependencias de servidor: lo usan la sincronización de Gmail y Outlook y los tests.
 */

/** Cómo darse de baja de una lista: lo que se guarda en el meta del correo recibido (`unsub`). */
export interface UnsubInfo {
  /** Link de la baja (https, o http solo para abrirlo en el navegador). */
  url?: string;
  /** Dirección de la baja por correo, con el asunto y el texto que pida el mailto (si pide). */
  mailto?: { to: string; subject?: string; body?: string };
  /** RFC 8058: el remitente acepta la baja con un POST al link, sin abrir nada. Solo con un link https. */
  oneClick?: boolean;
  /** Cuándo se pidió la baja desde zerosoft (ISO). */
  at?: string;
}

export type UnsubMethod = 'oneclick' | 'mailto' | 'link';

const MAX_URL = 2000;

function parseMailto(raw: string): UnsubInfo['mailto'] | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'mailto:') return null;
  const to = decodeURIComponent(url.pathname).split(',')[0]?.trim().toLowerCase() ?? '';
  if (!/^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/.test(to) || to.length > 254) return null;
  const subject = (url.searchParams.get('subject') ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
  const body = (url.searchParams.get('body') ?? '').trim().slice(0, 2000);
  return { to, ...(subject ? { subject } : {}), ...(body ? { body } : {}) };
}

function parseHttp(raw: string): string | null {
  if (raw.length > MAX_URL) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  return url.toString();
}

/**
 * `<https://x.com/u?id=1>, <mailto:baja@x.com?subject=unsubscribe>` → { url, mailto, oneClick }. Se queda con el
 * primer link https (o http si no hay https) y el primer mailto. `oneClick` solo si List-Unsubscribe-Post dice
 * "List-Unsubscribe=One-Click" y el link es https (RFC 8058). null si no hay nada que sirva.
 */
export function parseListUnsubscribe(header: string | null | undefined, postHeader?: string | null): UnsubInfo | null {
  if (!header) return null;
  const entries = [...header.slice(0, 8000).matchAll(/<\s*([^>]+?)\s*>/g)].map((m) => m[1].replace(/\s+/g, ''));
  let url: string | null = null;
  let mailto: UnsubInfo['mailto'] | null = null;
  for (const e of entries) {
    if (/^mailto:/i.test(e)) {
      mailto ??= parseMailto(e);
      continue;
    }
    const u = parseHttp(e);
    if (!u) continue;
    if (!url || (url.startsWith('http:') && u.startsWith('https:'))) url = u;
  }
  if (!url && !mailto) return null;
  const oneClick = !!url && url.startsWith('https:') && /List-Unsubscribe\s*=\s*One-Click/i.test(postHeader ?? '');
  return { ...(url ? { url } : {}), ...(mailto ? { mailto } : {}), ...(oneClick ? { oneClick: true } : {}) };
}

/** La forma de darse de baja que se usa: un clic si se puede, si no por correo, si no abriendo el link. */
export function unsubMethod(info: UnsubInfo | null | undefined): UnsubMethod | null {
  if (!info) return null;
  if (info.oneClick && info.url) return 'oneclick';
  if (info.mailto) return 'mailto';
  if (info.url) return 'link';
  return null;
}

/** Lo que ve el navegador: la forma, el link solo si hay que abrirlo, a quién va si es por correo, y si ya se pidió. */
export interface PublicUnsub {
  method: UnsubMethod;
  url?: string;
  to?: string;
  at?: string;
}

export function publicUnsub(info: UnsubInfo | null | undefined): PublicUnsub | null {
  const method = unsubMethod(info);
  if (!info || !method) return null;
  return {
    method,
    ...(method === 'link' && info.url ? { url: info.url } : {}),
    ...(method === 'mailto' && info.mailto ? { to: info.mailto.to } : {}),
    ...(info.at ? { at: info.at } : {}),
  };
}

/** El meta guardado de un correo, de vuelta: su `unsub` válido o null. */
export function unsubOfMeta(meta: string | null | undefined): UnsubInfo | null {
  if (!meta) return null;
  try {
    const parsed = JSON.parse(meta) as { unsub?: UnsubInfo };
    const u = parsed?.unsub;
    if (!u || typeof u !== 'object') return null;
    const url = typeof u.url === 'string' ? parseHttp(u.url) : null;
    const mailto = u.mailto && typeof u.mailto.to === 'string' ? parseMailto(`mailto:${u.mailto.to}`) : null;
    if (!url && !mailto) return null;
    return {
      ...(url ? { url } : {}),
      ...(mailto ? { mailto: { ...mailto, ...(typeof u.mailto?.subject === 'string' ? { subject: u.mailto.subject.slice(0, 200) } : {}), ...(typeof u.mailto?.body === 'string' ? { body: u.mailto.body.slice(0, 2000) } : {}) } } : {}),
      ...(u.oneClick === true && url?.startsWith('https:') ? { oneClick: true } : {}),
      ...(typeof u.at === 'string' ? { at: u.at } : {}),
    };
  } catch {
    return null;
  }
}
