/**
 * CRM, direcciones BCC y de reenvío: lo puro (sin base). Leer listas de
 * direcciones con nombre y sacar el email original de un reenvío (Gmail,
 * Outlook y Apple Mail, en inglés, español y portugués). Lo usa
 * lib/crm-bcc.ts.
 */

/** Qué se hace con destinatarios que no son contactos: se crean (por defecto) o se ignoran. */
export const BCC_UNKNOWN_MODES = ['create', 'ignore'] as const;
export type BccUnknownMode = (typeof BCC_UNKNOWN_MODES)[number];

/**
 * A qué negocio se asocia el email registrado (como HubSpot): al negocio abierto más reciente del
 * contacto que la persona ve (por defecto) o a ninguno. Igual se ve en los negocios del contacto.
 */
export const BCC_DEAL_MODES = ['recent_open', 'none'] as const;
export type BccDealMode = (typeof BCC_DEAL_MODES)[number];

export interface ParsedAddress {
  email: string;
  name: string;
}

const EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/;

/**
 * "Ana Pérez <ana@x.com>, \"Lopez, Juan\" <juan@y.com>, bob@z.com" → direcciones en minúscula con su
 * nombre ('' si no tiene), sin repetidas y en orden.
 */
export function splitAddresses(header: string): ParsedAddress[] {
  const out: ParsedAddress[] = [];
  const seen = new Set<string>();
  const re = /(?:"([^"]*)"\s*|([^,;<>"]*?)\s*)<([^<>\s]+)>|([^\s,;<>"]+@[^\s,;<>"]+)/g;
  for (const m of header.slice(0, 20_000).matchAll(re)) {
    const email = (m[3] ?? m[4] ?? '').trim().replace(/^mailto:/i, '').toLowerCase();
    if (!EMAIL_RE.test(email) || seen.has(email)) continue;
    seen.add(email);
    const name = (m[1] ?? m[2] ?? '').replace(/\s+/g, ' ').trim();
    out.push({ email: email.slice(0, 254), name: name.includes('@') ? '' : name.slice(0, 120) });
  }
  return out;
}

/** "Ana María Pérez" → nombre "Ana", apellido "María Pérez". */
export function splitName(name: string): { firstName: string; lastName: string } {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return { firstName: '', lastName: '' };
  return { firstName: words[0].slice(0, 100), lastName: words.slice(1).join(' ').slice(0, 100) };
}

/** Asunto sin "Fwd:", "Fw:", "RV:", "Enc:" ni "Re:" del principio. */
export function stripSubjectPrefixes(subject: string): string {
  return subject.replace(/^\s*((re|fw|fwd|rv|enc|tr|wg)\s*:\s*)+/i, '').trim();
}

export interface ForwardedEmail {
  from: ParsedAddress;
  /** El From tal como venía ("Ana <ana@x.com>"). */
  fromRaw: string;
  to: ParsedAddress[];
  cc: ParsedAddress[];
  toRaw: string;
  ccRaw: string;
  subject: string;
  /** La fecha del email original como venía (puede no entenderse). */
  dateRaw: string;
  /** La fecha si se entendió; null si no. */
  date: Date | null;
  body: string;
}

/** Líneas que anuncian el email reenviado. */
const MARKERS = [
  /^-{2,}\s*(forwarded message|mensaje reenviado|mensagem encaminhada|original message|mensaje original|mensagem original)\s*-{2,}\s*$/i,
  /^(begin forwarded message|inicio del mensaje reenviado|comienzo del mensaje reenviado|início da mensagem encaminhada|mensagem encaminhada)\s*:?\s*$/i,
  /^_{8,}\s*$/,
];

type HeaderKey = 'from' | 'to' | 'cc' | 'subject' | 'date';
const KEYS: Record<string, HeaderKey> = {
  from: 'from',
  de: 'from',
  to: 'to',
  para: 'to',
  cc: 'cc',
  subject: 'subject',
  asunto: 'subject',
  assunto: 'subject',
  date: 'date',
  sent: 'date',
  fecha: 'date',
  data: 'date',
  enviado: 'date',
  enviada: 'date',
  'enviado el': 'date',
  'enviada el': 'date',
  'enviado em': 'date',
  'enviada em': 'date',
};

/** Claves de fecha en español o portugués: una fecha numérica es día/mes/año. */
const DAY_FIRST_KEYS = new Set(['fecha', 'data', 'enviado', 'enviada', 'enviado el', 'enviada el', 'enviado em', 'enviada em']);

function headerLine(line: string): { key: HeaderKey; name: string; value: string } | null {
  const m = line.replace(/^>\s?/, '').match(/^\s*\*{0,2}([A-Za-zÀ-ÿ]+(?: [A-Za-zÀ-ÿ]+)?)\*{0,2}\s*:\s*\*{0,2}\s*(.*)$/);
  if (!m) return null;
  const name = m[1].toLowerCase();
  const key = KEYS[name];
  return key ? { key, name, value: m[2].trim() } : null;
}

/** Meses en español y portugués (completos y abreviados, sin tildes) → 0-11. */
const MONTHS: Record<string, number> = {
  enero: 0, ene: 0, janeiro: 0, jan: 0,
  febrero: 1, feb: 1, fevereiro: 1, fev: 1,
  marzo: 2, marco: 2, mar: 2,
  abril: 3, abr: 3,
  mayo: 4, may: 4, maio: 4, mai: 4,
  junio: 5, jun: 5, junho: 5,
  julio: 6, jul: 6, julho: 6,
  agosto: 7, ago: 7,
  septiembre: 8, setiembre: 8, sept: 8, sep: 8, setembro: 8, set: 8,
  octubre: 9, oct: 9, outubro: 9, out: 9,
  noviembre: 10, nov: 10, novembro: 10,
  diciembre: 11, dic: 11, dezembro: 11, dez: 11,
};

/** Zonas con nombre que usan los clientes de correo de la región (en minutos). */
const ZONES: Record<string, number> = { utc: 0, gmt: 0, brt: -180, art: -180, uyt: -180, cet: 60, cest: 120, est: -300, edt: -240, pst: -480, pdt: -420 };

/** Hora y zona de un texto ya normalizado: [hora, minuto, segundo, desfase en minutos o null]. */
function timeOf(s: string): [number, number, number, number | null] {
  const t = s.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap])\s*m\b)?/);
  let h = 0;
  let min = 0;
  let sec = 0;
  if (t) {
    h = Number(t[1]);
    min = Number(t[2]);
    sec = Number(t[3] ?? 0);
    if (t[4] === 'p' && h < 12) h += 12;
    if (t[4] === 'a' && h === 12) h = 0;
  }
  const rest = t ? s.slice((t.index ?? 0) + t[0].length) : s;
  let offset: number | null = null;
  const z = rest.match(/(?:\b(utc|gmt)\s*)?([+-])(\d{1,2})(?::?(\d{2}))?\b/);
  if (z && (z[1] || z[3].length === 2 || z[4])) {
    const hh = Number(z[3]);
    const mm = Number(z[4] ?? 0);
    offset = (z[2] === '-' ? -1 : 1) * (hh * 60 + mm);
  } else {
    const named = rest.match(/\b(utc|gmt|brt|art|uyt|cet|cest|est|edt|pst|pdt)\b/);
    if (named) offset = ZONES[named[1]];
  }
  return [h, min, sec, offset];
}

function utcDate(y: number, mo: number, d: number, time: [number, number, number, number | null]): Date | null {
  const [h, min, sec, offset] = time;
  if (mo < 0 || mo > 11 || d < 1 || d > 31 || h > 23 || min > 59 || sec > 59 || y < 1970 || y > 2200) return null;
  const ms = Date.UTC(y, mo, d, h, min, sec) - (offset ?? 0) * 60_000;
  const out = new Date(ms);
  // 31 de febrero y parecidos no valen.
  return new Date(Date.UTC(y, mo, d)).getUTCMonth() === mo ? out : null;
}

/**
 * Fecha de un header de reenvío o de una línea "El … escribió:". Entiende el
 * inglés que lee Date.parse ("Mon, Dec 7, 2026 at 10:00 AM") y el español y
 * el portugués de Gmail, Outlook y Apple Mail ("lunes, 7 de diciembre de
 * 2026 10:00", "lun, 7 dic 2026 a las 10:00", "seg., 7 de dez. de 2026 às
 * 10:00", "7 de dezembro de 2026 10:00:00 BRT"). Sin zona se toma UTC. Con
 * `dayFirst` (claves en español o portugués), "10/12/2026" es 10 de
 * diciembre. null si no se entiende.
 */
export function parseForwardDate(raw: string, opts: { dayFirst?: boolean } = {}): Date | null {
  const s = raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return null;
  // "7 de diciembre de 2026", "7 dic 2026", "10 de dez de 2026".
  const named = s.match(/\b(\d{1,2})\s+(?:de\s+)?([a-z]+)\s+(?:de\s+)?(\d{4})\b/);
  if (named && MONTHS[named[2]] !== undefined) {
    return utcDate(Number(named[3]), MONTHS[named[2]], Number(named[1]), timeOf(s.slice((named.index ?? 0) + named[0].length)));
  }
  // "10/12/2026 10:00" en una clave en español o portugués.
  const numeric = opts.dayFirst ? s.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/) : null;
  if (numeric) return utcDate(Number(numeric[3]), Number(numeric[2]) - 1, Number(numeric[1]), timeOf(s.slice((numeric.index ?? 0) + numeric[0].length)));
  // Inglés u otro formato que Date.parse entiende; con un año, así un texto suelto no da una fecha cualquiera.
  if (!/\b\d{4}\b/.test(s)) return null;
  const clean = raw.replace(/\s+at\s+/i, ' ').replace(/\s+/g, ' ').trim();
  const t = Date.parse(clean);
  return Number.isNaN(t) ? null : new Date(t);
}

/** Línea de cita "On … wrote:" / "El … escribió:" / "Em … escreveu:". */
const ATTRIBUTION_RE = /^\s*(?:on|el|em|le)\s+(.+?)\s*(?:wrote|escribi[oó]|escreveu|a écrit)\s*:\s*$/i;

/**
 * Lee una línea "On Thu, Dec 10, 2026 at 10:00 AM Ana <ana@x.com> wrote:"
 * (o "El … escribió:", "Em … escreveu:"): quién y cuándo. null si no es una
 * de esas o no trae un email.
 */
export function parseAttribution(line: string): { from: ParsedAddress; dateRaw: string; date: Date | null } | null {
  const m = line.replace(/^>\s?/, '').match(ATTRIBUTION_RE);
  if (!m) return null;
  const inner = m[1];
  const from = splitAddresses(inner)[0];
  if (!from) return null;
  // La fecha va antes del nombre: hasta la hora (con AM/PM si hay) o, sin hora, hasta el año.
  const time = inner.match(/^.*?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?\s?m\.?)?/i);
  const year = inner.match(/^.*?\b\d{4}\b/);
  const dateRaw = (time?.[0] ?? year?.[0] ?? '').replace(/,\s*$/, '').trim();
  return { from, dateRaw: dateRaw.slice(0, 200), date: dateRaw ? parseForwardDate(dateRaw, { dayFirst: !/^on\b/i.test(line.trim()) }) : null };
}

/**
 * El email original dentro de un reenvío: la cabecera (De, Para, Cc, Asunto,
 * Fecha) después del separador del cliente de correo y el cuerpo que sigue.
 * Sin separador vale un bloque que empiece con "From:" o "De:" y tenga al
 * menos otra clave. null si no hay un remitente con email.
 */
export function parseForwarded(text: string): ForwardedEmail | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let start = -1;
  for (let i = 0; i < lines.length && start < 0; i++) {
    const line = lines[i].replace(/^>\s?/, '').trim();
    if (MARKERS.some((re) => re.test(line))) {
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      if (j < lines.length && headerLine(lines[j])) start = j;
    } else if (headerLine(lines[i])?.key === 'from') {
      const next = headerLine(lines[i + 1] ?? '');
      if (next && next.key !== 'from') start = i;
    }
  }
  if (start < 0) return attributedQuote(lines);

  const fields: Partial<Record<HeaderKey, string>> = {};
  let dateKey = '';
  let last: HeaderKey | null = null;
  let i = start;
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) break;
    const h = headerLine(line);
    if (h && fields[h.key] === undefined) {
      fields[h.key] = h.value;
      if (h.key === 'date') dateKey = h.name;
      last = h.key;
    } else if (last && (last === 'to' || last === 'cc') && /^\s/.test(line)) {
      // Lista larga de destinatarios partida en varias líneas.
      fields[last] = `${fields[last]} ${line.trim()}`;
    } else {
      break;
    }
  }
  const fromRaw = fields.from ?? '';
  const from = splitAddresses(fromRaw)[0];
  if (!from) return null;
  const body = lines.slice(i).join('\n').trim();
  const toRaw = fields.to ?? '';
  const ccRaw = fields.cc ?? '';
  return {
    from,
    fromRaw: fromRaw.slice(0, 500),
    to: splitAddresses(toRaw),
    cc: splitAddresses(ccRaw),
    toRaw: toRaw.slice(0, 2000),
    ccRaw: ccRaw.slice(0, 2000),
    subject: stripSubjectPrefixes(fields.subject ?? ''),
    dateRaw: (fields.date ?? '').slice(0, 200),
    date: parseForwardDate(fields.date ?? '', { dayFirst: DAY_FIRST_KEYS.has(dateKey) }),
    body,
  };
}

/**
 * Sin cabecera de reenvío: un email citado con "On … wrote:" / "El …
 * escribió:" / "Em … escreveu:" seguido de las líneas con "> ". El remitente
 * y la fecha salen de esa línea; el cuerpo, de lo citado.
 */
function attributedQuote(lines: string[]): ForwardedEmail | null {
  for (let i = 0; i < lines.length; i++) {
    // Gmail parte la línea larga en dos ("… Ana <" / "ana@x.com> wrote:").
    const one = parseAttribution(lines[i]);
    const a = one ?? (lines[i + 1] !== undefined ? parseAttribution(`${lines[i].trimEnd()}${lines[i].trimEnd().endsWith('<') ? '' : ' '}${lines[i + 1].trim()}`) : null);
    if (!a) continue;
    const quoted: string[] = [];
    for (let j = i + (one ? 1 : 2); j < lines.length; j++) {
      if (/^>/.test(lines[j])) quoted.push(lines[j].replace(/^>\s?/, ''));
      else if (lines[j].trim() || quoted.length) break;
    }
    const body = quoted.join('\n').trim();
    if (!body) return null;
    return {
      from: a.from,
      fromRaw: (a.from.name ? `${a.from.name} <${a.from.email}>` : a.from.email).slice(0, 500),
      to: [],
      cc: [],
      toRaw: '',
      ccRaw: '',
      subject: '',
      dateRaw: a.dateRaw,
      date: a.date,
      body,
    };
  }
  return null;
}
