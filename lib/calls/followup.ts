/**
 * Calls: borrador del email de seguimiento de una llamada (como "Generate
 * follow-up email" de Gong). Reglas puras, sin base ni modelo: el armado sin
 * IA de los tests y el link mailto: que abre el cliente de correo. El pedido
 * al modelo está en ./ai.ts (draftFollowUp).
 */
import type { CallAnalysis } from './types';

/** recap: resumen completo con próximos pasos (primer seguimiento). short: unas líneas. */
export const FOLLOWUP_STYLES = ['recap', 'short'] as const;
export type FollowUpStyle = (typeof FOLLOWUP_STYLES)[number];

export interface FollowUpDraft {
  subject: string;
  body: string;
  /** Invitados de afuera con email (la lista sale del evento del calendario). */
  to: string[];
}

export const MAX_SUBJECT = 200;
export const MAX_BODY = 6000;

/** Los clientes de correo cortan los mailto: largos; arriba de esto conviene copiar. */
export const MAILTO_MAX = 1900;

/** Link mailto: con destinatarios, asunto y cuerpo. */
export function mailtoHref(d: FollowUpDraft): string {
  const to = d.to.map((e) => encodeURIComponent(e.trim())).filter(Boolean).join(',');
  const q = [`subject=${encodeURIComponent(d.subject)}`, `body=${encodeURIComponent(d.body)}`].join('&');
  return `mailto:${to}?${q}`;
}

/** Nombre de pila de quien recibe, para el saludo ("" si no hay uno claro). */
export function greetingName(names: string[]): string {
  const first = names.map((n) => n.trim().split(/\s+/)[0] ?? '').filter(Boolean);
  return first.length === 1 ? first[0] : '';
}

const COPY = {
  en: { subject: 'Follow-up: ', hi: (n: string) => (n ? `Hi ${n},` : 'Hi,'), thanks: 'Thanks for your time today. A short recap of what we covered:', steps: 'Next steps:', recording: 'Recording of the call:', bye: 'Best,' },
  es: { subject: 'Seguimiento: ', hi: (n: string) => (n ? `Hola ${n}:` : 'Hola:'), thanks: 'Gracias por tu tiempo hoy. Un resumen corto de lo que hablamos:', steps: 'Próximos pasos:', recording: 'Grabación de la llamada:', bye: 'Saludos,' },
  pt: { subject: 'Acompanhamento: ', hi: (n: string) => (n ? `Olá ${n},` : 'Olá,'), thanks: 'Obrigado pelo seu tempo hoje. Um resumo curto do que conversamos:', steps: 'Próximos passos:', recording: 'Gravação da chamada:', bye: 'Abraço,' },
} as const;

export type FollowUpLang = keyof typeof COPY;

export function followUpLang(raw: string | null | undefined): FollowUpLang {
  const l = (raw ?? '').slice(0, 2).toLowerCase();
  return l === 'es' || l === 'pt' ? l : 'en';
}

/**
 * Borrador armado sin modelo (CALLS_AI_FAKE y respaldo): el resumen y los
 * próximos pasos del análisis, el link público si la llamada está compartida
 * y la firma de quien grabó. Siempre igual para la misma entrada.
 */
export function plainFollowUp(opts: {
  title: string;
  analysis: Pick<CallAnalysis, 'summary' | 'nextSteps'> | null;
  firstLines: string[];
  recipientNames: string[];
  senderName: string;
  shareUrl: string | null;
  style: FollowUpStyle;
  lang: FollowUpLang;
}): Pick<FollowUpDraft, 'subject' | 'body'> {
  const c = COPY[opts.lang];
  const summary = opts.analysis?.summary?.trim() || opts.firstLines.join(' ').trim();
  const steps = opts.analysis?.nextSteps ?? [];
  const parts: string[] = [c.hi(greetingName(opts.recipientNames)), '', c.thanks, '', opts.style === 'short' ? firstSentences(summary, 2) : summary];
  if (steps.length) {
    parts.push('', c.steps);
    for (const s of opts.style === 'short' ? steps.slice(0, 3) : steps) parts.push(`- ${s.text}${s.due ? ` (${s.due})` : ''}`);
  }
  if (opts.shareUrl) parts.push('', `${c.recording} ${opts.shareUrl}`);
  parts.push('', c.bye, opts.senderName.trim());
  return {
    subject: `${c.subject}${opts.title.trim() || '…'}`.slice(0, MAX_SUBJECT),
    body: parts.join('\n').trim().slice(0, MAX_BODY),
  };
}

function firstSentences(text: string, n: number): string {
  const s = text.match(/[^.!?]+[.!?]+/g);
  return s ? s.slice(0, n).join('').trim() : text;
}
