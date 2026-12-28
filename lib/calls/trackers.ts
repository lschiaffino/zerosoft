/**
 * Calls: trackers de palabras (como los keyword trackers de Gong). Un tracker
 * tiene nombre, palabras o frases, quién las tiene que decir (cualquiera, el
 * equipo o el cliente) y si cuenta las formas de la palabra ("renov" encuentra
 * "renovación"). Se buscan en la transcripción al leer la llamada, así un
 * tracker nuevo vale también para las llamadas viejas. Puro: sin base.
 */
import type { Speaker, SpeakerSide, Utterance } from './types';

export const TRACKER_SIDES = ['any', 'internal', 'external'] as const;
export type TrackerSide = (typeof TRACKER_SIDES)[number];

export interface KeywordTracker {
  id: string;
  name: string;
  terms: string[];
  side: TrackerSide;
  /** true: también palabras que empiezan con el término (renew → renewal, renewing). */
  forms: boolean;
}

export const MAX_TRACKERS = 30;
export const MAX_TRACKER_TERMS = 30;

export interface TrackerHit {
  term: string;
  atMs: number;
  speakerId: string;
  quote: string;
}

export interface TrackerResult {
  id: string;
  name: string;
  hits: TrackerHit[];
}

/** Minúsculas y sin acentos, para que "precio" encuentre "Precio" y "decisión" a "decision". */
export function foldText(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
}

/** Términos limpios: sin vacíos ni repetidos (sin importar mayúsculas ni acentos), con su tope. */
export function cleanTerms(terms: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of terms) {
    const t = raw.replace(/\s+/g, ' ').trim().slice(0, 60);
    const k = foldText(t);
    if (t.length < 2 || seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out.slice(0, MAX_TRACKER_TERMS);
}

/** Expresión de un término: palabra entera (o su comienzo con forms), frases con cualquier espacio. */
export function termRegex(term: string, forms: boolean): RegExp {
  const body = foldText(term)
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s+');
  const end = forms ? '' : '(?=$|[^\\p{L}\\p{N}])';
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${body}${end}`, 'u');
}

function sideOk(side: TrackerSide, speaker: SpeakerSide | undefined): boolean {
  if (side === 'any') return true;
  // Sin lado conocido (un hablante que no está en la lista) cuenta como cliente.
  return (speaker ?? 'external') === side;
}

/** Menciones de cada tracker en la llamada, en orden de tiempo (una por tramo, con el primer término que aparece). */
export function matchTrackers(trackers: KeywordTracker[], utterances: Utterance[], speakers: Speaker[]): TrackerResult[] {
  const sides = new Map(speakers.map((s) => [s.id, s.side]));
  const folded = utterances.map((u) => foldText(u.t));
  return trackers.map((tr) => {
    const res = tr.terms.map((term) => ({ term, re: termRegex(term, tr.forms) }));
    const hits: TrackerHit[] = [];
    utterances.forEach((u, i) => {
      if (!sideOk(tr.side, sides.get(u.s))) return;
      const hit = res.find((r) => r.re.test(folded[i]));
      if (hit) hits.push({ term: hit.term, atMs: u.a, speakerId: u.s, quote: u.t.slice(0, 240) });
    });
    return { id: tr.id, name: tr.name, hits: hits.slice(0, 200) };
  });
}
