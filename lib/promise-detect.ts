/**
 * Promesas con fecha en un mensaje que mandé ("te lo mando el viernes", "I'll
 * send it tomorrow", "te confirmo mañana"), para Lines y para Inbox (correo y
 * WhatsApp). Puro y sin IA: lo corre el navegador sobre el último mensaje mío
 * del chat, con la hora local de la persona, y la tarjeta de arriba del campo
 * (components/groups/wa/PromiseCue.tsx) ofrece el recordatorio para ese día.
 *
 * Pide las dos cosas en la misma oración: un compromiso en primera persona y
 * una fecha (hoy, mañana, pasado mañana, un día de la semana, la semana que
 * viene, en N días). Las preguntas y las negaciones no cuentan. Entiende
 * español, inglés y portugués, sin importar el idioma de la interfaz.
 *
 * Sirve igual para lo que te prometieron ("mañana te paso los planos" del otro
 * lado): la promesa es en primera persona de quien la escribió. Para esas, el
 * recordatorio va al final del día prometido (theirDue), para ver si llegó.
 */

export interface DetectedPromise {
  /** La oración con la promesa, tal como se escribió (recortada). */
  quote: string;
  /** Cuándo recordarla: 9:00 del día prometido, o 17:00 si era para hoy. */
  due: Date;
}

const QUOTE_MAX = 120;

/** Minúsculas y sin tildes, para comparar ("mañana" → "manana"). */
function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Lo citado de un correo (líneas con ">" y lo que sigue a "El … escribió:" / "On … wrote:"), fuera. */
function ownText(body: string): string {
  const out: string[] = [];
  for (const line of body.split('\n')) {
    const l = line.trim();
    if (/^(on|el|em)\b.{0,200}\b(wrote|escribio|escribió|escreveu):$/i.test(l)) break;
    if (/^-{2,}\s*(original message|mensaje original|mensagem original)/i.test(l)) break;
    if (l.startsWith('>')) continue;
    out.push(line);
  }
  return out.join('\n');
}

const COMMIT = [
  // Inglés.
  /\b(i'll|i will|i'm going to|im going to|i am going to|we'll|we will|we're going to|let me get back|i'll get back)\b/,
  // Español: "te lo mando", "le paso", "te confirmo", "voy a".
  /\b(te|le|les|se)( lo| la| los| las)? (mando|paso|envio|confirmo|aviso|llamo|escribo|respondo|contesto|digo|comparto|doy|traigo|reviso)\b/,
  /\b(voy|vamos) a\b/,
  /\b(lo|la|los|las) (mando|paso|envio|reviso|confirmo|preparo|termino)\b/,
  // Portugués: "te mando", "vou", "envio".
  /\b(te|lhe|lhes)( o| a)? (mando|passo|envio|confirmo|aviso|ligo|escrevo|respondo|retorno)\b/,
  /\b(vou|vamos) [a-z]{3,}/,
  /\b[a-z]{2,}(arei|erei|irei)\b/,
];
/** Futuro en primera persona con tilde ("enviaré", "confirmaré"): sin tilde se confunde con palabras en inglés. */
const FUTURE_ES = /\p{L}{2,}(aré|eré|iré|aremos|eremos|iremos)(?!\p{L})/u;
const NEGATION = /\b(no|nao|not|won't|wont|can't|cant|never|nunca)\b(\s+\w+){0,2}\s+(voy|vamos|vou|mando|paso|envio|puedo|posso|will|be able|going|get)\b|\b(i won't|i will not|i can't|we won't|no voy|no vamos|nao vou)\b/;

const WEEKDAYS: Array<[RegExp, number]> = [
  [/\b(sunday|domingo)\b/, 0],
  [/\b(monday|lunes|segunda-feira|(na|ate|para a|pra|esta) segunda)\b/, 1],
  [/\b(tuesday|martes|terca-feira|(na|ate|para a|pra|esta) terca)\b/, 2],
  [/\b(wednesday|miercoles|quarta-feira|(na|ate|para a|pra|esta) quarta)\b/, 3],
  [/\b(thursday|jueves|quinta-feira|(na|ate|para a|pra|esta) quinta)\b/, 4],
  [/\b(friday|viernes|sexta-feira|(na|ate|para a|pra|esta) sexta)\b/, 5],
  [/\b(saturday|sabado)\b/, 6],
];
const SMALL_NUMBERS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, dos: 2, dois: 2, tres: 3, cuatro: 4, quatro: 4, cinco: 5 };

function at(day: Date, plusDays: number, hour: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + plusDays, hour, 0, 0, 0);
}

/** La fecha que nombra la oración (ya plegada), contada desde cuando se mandó. */
function dueFrom(s: string, sent: Date): Date | null {
  if (/\b(day after tomorrow|pasado manana|depois de amanha)\b/.test(s)) return at(sent, 2, 9);
  // "Mañana" de mañana, no de "esta mañana" o "por la mañana".
  if (/\btomorrow\b|\bamanha\b|(?<!\b(esta|la|una|de|cada|toda) )\bmanana\b/.test(s)) return at(sent, 1, 9);
  if (/\b(today|tonight|eod|end of (the )?day|hoy|esta tarde|esta noche|hoje|ainda hoje|(fin|final) del dia|fim do dia)\b/.test(s)) {
    const five = at(sent, 0, 17);
    return five.getTime() > sent.getTime() + 30 * 60_000 ? five : new Date(sent.getTime() + 2 * 3_600_000);
  }
  if (/\b(next week|la semana que viene|la proxima semana|semana que vem|proxima semana)\b/.test(s)) {
    const toMonday = ((8 - sent.getDay()) % 7) || 7;
    return at(sent, toMonday, 9);
  }
  const inDays = s.match(/\b(?:in|en|em) (\d{1,2}|two|three|four|five|dos|dois|tres|cuatro|quatro|cinco) (?:days|dias)\b/);
  if (inDays) {
    const n = /^\d+$/.test(inDays[1]) ? Number(inDays[1]) : SMALL_NUMBERS[inDays[1]];
    if (n >= 1 && n <= 30) return at(sent, n, 9);
  }
  for (const [re, dow] of WEEKDAYS) {
    if (re.test(s)) {
      const ahead = ((dow - sent.getDay() + 7) % 7) || 7;
      return at(sent, ahead, 9);
    }
  }
  return null;
}

/** La primera promesa con fecha de un mensaje mío, o null. */
export function detectPromise(body: string, sentAt: Date | string): DetectedPromise | null {
  const sent = typeof sentAt === 'string' ? new Date(sentAt) : sentAt;
  if (!body || Number.isNaN(sent.getTime())) return null;
  const text = ownText(body).slice(0, 2000);
  // Oraciones con su puntuación final, para dejar afuera las preguntas.
  const sentences = text.match(/[^.!?\n]+[.!?]*/g) ?? [];
  for (const raw of sentences) {
    const original = raw.trim();
    if (original.length < 6) continue;
    if (original.endsWith('?') || original.startsWith('¿')) continue;
    const s = fold(original).replace(/[’`]/g, "'");
    if (NEGATION.test(s)) continue;
    if (!COMMIT.some((re) => re.test(s)) && !FUTURE_ES.test(original.toLowerCase())) continue;
    const due = dueFrom(s, sent);
    if (!due) continue;
    const quote = original.length > QUOTE_MAX ? `${original.slice(0, QUOTE_MAX - 1).trimEnd()}…` : original;
    return { quote, due };
  }
  return null;
}

/** Lo que te prometieron: el recordatorio va a las 17:00 del día prometido (si era para hoy, como vino), para fijarse si llegó. */
export function theirDue(p: DetectedPromise): Date {
  if (p.due.getHours() !== 9) return p.due;
  const d = new Date(p.due);
  d.setHours(17, 0, 0, 0);
  return d;
}
