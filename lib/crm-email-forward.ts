/**
 * CRM — reenviar un email desde el timeline, como "Forward" en HubSpot. Puro: lo usa el composer (cliente) y se
 * prueba sin navegador.
 *
 * Reenviar arma un email nuevo (otro hilo): el asunto con "Fwd:" y, en el cuerpo, el encabezado del mensaje
 * original (de, fecha, asunto, para) seguido de su texto. El cuerpo es markdown, como todo lo que escribe el
 * composer con formato: un mensaje que salió con formato lo conserva; uno en texto plano entra tal como se lee.
 */
import { plainToMarkdown } from './crm-note-format';

/** Prefijos de reenvío que ya traen los asuntos (inglés, español, portugués): no se repite. */
const FORWARDED = /^\s*(fwd?|rv|reenv|enc)\s*:/i;

export function forwardSubject(subject: string): string {
  const base = subject.trim();
  return FORWARDED.test(base) ? base : `Fwd: ${base}`.trim();
}

export interface ForwardLabels {
  header: string;
  from: string;
  date: string;
  subject: string;
  to: string;
  cc: string;
}

export interface ForwardSource {
  from: string;
  to: string;
  cc?: string;
  subject: string;
  /** La fecha ya escrita para quien lee (idioma y zona de quien reenvía). */
  sentAt: string;
  body: string;
  bodyMd?: string;
}

/** El cuerpo (markdown) con el que arranca el reenvío, recortado al tope del composer. */
export function forwardBody(msg: ForwardSource, labels: ForwardLabels, max = 20_000): string {
  const header = [
    labels.header,
    `${labels.from}: ${msg.from}`,
    `${labels.date}: ${msg.sentAt}`,
    `${labels.subject}: ${msg.subject}`,
    `${labels.to}: ${msg.to}`,
    ...(msg.cc ? [`${labels.cc}: ${msg.cc}`] : []),
  ].join('\n');
  const original = msg.bodyMd?.trim() ? msg.bodyMd : plainToMarkdown(msg.body);
  return `${plainToMarkdown(header)}\n\n${original}`.slice(0, max).trimEnd();
}
