/**
 * CRM, direcciones BCC y de reenvío: lo puro (sin base). Leer listas de
 * direcciones con nombre y sacar el email original de un reenvío (Gmail,
 * Outlook y Apple Mail, en inglés, español y portugués). Lo usa
 * lib/crm-bcc.ts.
 */

/** Qué se hace con destinatarios que no son contactos: se crean (por defecto) o se ignoran. */
export const BCC_UNKNOWN_MODES = ['create', 'ignore'] as const;
export type BccUnknownMode = (typeof BCC_UNKNOWN_MODES)[number];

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
};

function headerLine(line: string): { key: HeaderKey; value: string } | null {
  const m = line.replace(/^>\s?/, '').match(/^\s*\*{0,2}([A-Za-zÀ-ÿ]+)\*{0,2}\s*:\s*\*{0,2}\s*(.*)$/);
  if (!m) return null;
  const key = KEYS[m[1].toLowerCase()];
  return key ? { key, value: m[2].trim() } : null;
}

/** Fecha de un header de reenvío ("Mon, Dec 7, 2026 at 10:00 AM"); null si no se entiende. */
export function parseForwardDate(raw: string): Date | null {
  const clean = raw.replace(/\s+at\s+/i, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  const t = Date.parse(clean);
  return Number.isNaN(t) ? null : new Date(t);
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
  if (start < 0) return null;

  const fields: Partial<Record<HeaderKey, string>> = {};
  let last: HeaderKey | null = null;
  let i = start;
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) break;
    const h = headerLine(line);
    if (h && fields[h.key] === undefined) {
      fields[h.key] = h.value;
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
    date: parseForwardDate(fields.date ?? ''),
    body,
  };
}
