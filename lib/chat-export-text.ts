/**
 * "Exportar chat" como el de WhatsApp: un .txt con una línea por mensaje,
 * "[19/12/26, 14:05:33] Nombre: texto", que otras herramientas (y la gente)
 * ya saben leer. Lo usan Inbox (/api/inbox/threads/<id>/messages?export=txt)
 * y Lines (/api/groups/export?type=messages&format=txt). Sin archivos: la
 * media queda como "<adjunto: nombre>", igual que el export sin archivos de
 * WhatsApp.
 */

export type ExportLang = 'en' | 'es' | 'pt';

export interface ExportLine {
  /** ISO 8601. */
  at: string;
  author: string;
  text: string;
  /** Tipo de media de WhatsApp (image, video, audio, ptt, document, sticker, ...) o vacío. */
  mediaType?: string;
  mediaName?: string;
  revoked?: boolean;
  /** Aviso del grupo (creado, agregó, salió): sin autor, como en WhatsApp. */
  system?: boolean;
}

const STRINGS: Record<ExportLang, { media: string; attached: (n: string) => string; deleted: string; header: (n: string) => string; you: string }> = {
  en: { media: '<Media omitted>', attached: (n) => `<attached: ${n}>`, deleted: 'This message was deleted', header: (n) => `Chat with ${n}`, you: 'You' },
  es: { media: '<Multimedia omitido>', attached: (n) => `<adjunto: ${n}>`, deleted: 'Se eliminó este mensaje', header: (n) => `Chat con ${n}`, you: 'Vos' },
  pt: { media: '<Mídia oculta>', attached: (n) => `<anexado: ${n}>`, deleted: 'Esta mensagem foi apagada', header: (n) => `Conversa com ${n}`, you: 'Você' },
};

export function exportLang(raw: string | null | undefined): ExportLang {
  const l = (raw ?? '').slice(0, 2).toLowerCase();
  return l === 'es' || l === 'pt' ? l : 'en';
}

/** Zona horaria válida de Intl, o UTC. */
export function exportTimeZone(raw: string | null | undefined): string {
  if (!raw || raw.length > 64) return 'UTC';
  try {
    new Intl.DateTimeFormat('en', { timeZone: raw });
    return raw;
  } catch {
    return 'UTC';
  }
}

export function youLabel(lang: ExportLang): string {
  return STRINGS[lang].you;
}

const MEDIA = new Set(['image', 'video', 'audio', 'ptt', 'voice', 'document', 'sticker', 'gif', 'file']);

function stamp(at: string, timeZone: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  // Día/mes/año como el export de WhatsApp en español y portugués; en inglés, también (el formato del iPhone).
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const g = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? '';
  return `${g('day')}/${g('month')}/${g('year')}, ${g('hour')}:${g('minute')}:${g('second')}`;
}

/** Una línea por mensaje; los saltos de línea del texto siguen en las líneas de abajo, como en WhatsApp. */
export function chatExportText(chatName: string, lines: ExportLine[], opts: { lang?: ExportLang; timeZone?: string } = {}): string {
  const s = STRINGS[opts.lang ?? 'en'];
  const tz = opts.timeZone ?? 'UTC';
  const out: string[] = [s.header(chatName.replace(/[\r\n]+/g, ' ').trim()), ''];
  for (const m of lines) {
    let text: string;
    if (m.revoked) text = s.deleted;
    else {
      const media = m.mediaType && MEDIA.has(m.mediaType) ? (m.mediaName ? s.attached(m.mediaName.replace(/[\r\n]+/g, ' ')) : s.media) : '';
      text = [media, m.text.replace(/\r\n?/g, '\n').trim()].filter(Boolean).join(' ');
    }
    if (!text) continue;
    const author = m.author.replace(/[\r\n]+/g, ' ').trim();
    out.push(m.system || !author ? `[${stamp(m.at, tz)}] ${text}` : `[${stamp(m.at, tz)}] ${author}: ${text}`);
  }
  return out.join('\n') + '\n';
}

/** Nombre de archivo seguro, como "WhatsApp Chat - <nombre>.txt". */
export function exportFileName(chatName: string): string {
  const safe = chatName.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim().slice(0, 60) || 'chat';
  return `WhatsApp Chat - ${safe}.txt`;
}

/** Los parámetros de idioma y zona horaria de la pantalla, para pedir el export desde el navegador. */
export function exportQuery(locale: string): string {
  let tz = 'UTC';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    /* UTC */
  }
  return `lang=${encodeURIComponent(exportLang(locale))}&tz=${encodeURIComponent(tz)}`;
}

/** Content-Disposition con el nombre en UTF-8 (RFC 5987) y uno ASCII de respaldo. */
export function exportDisposition(chatName: string): string {
  const name = exportFileName(chatName);
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
