/**
 * Atajos de teclado del editor de Docs que no son Markdown: convertir el bloque con un número (como
 * Notion) y escribir un emoji por su nombre (`:fuego`). Puro, sin DOM: lo usan el editor y sus menús.
 */
import { EMOJI_KEYWORDS } from './emoji-names';

/**
 * Convertir el bloque: el número elige el tipo, igual que en Notion (0 texto, 1 a 3 títulos, 4 to-do,
 * 5 viñetas, 6 lista numerada, 7 toggle, 8 código, 9 una subpágina). Los valores son las claves del menú `/`.
 */
export const TURN_INTO_KEYS = ['p', 'h1', 'h2', 'h3', 'todo', 'bulleted', 'numbered', 'toggle', 'code', 'subpage'] as const;

interface KeyLike {
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/**
 * Dígito del atajo de "convertir en", o null. En Mac es Cmd+Opt+número; en Windows y Linux,
 * Ctrl+Shift+número (Ctrl+Alt es AltGr en varios teclados y escribe símbolos). Se mira `code` y no
 * `key`: con Opt o Shift la tecla del 1 produce otro carácter.
 */
export function turnIntoDigit(e: KeyLike): number | null {
  const mac = e.metaKey && e.altKey && !e.ctrlKey && !e.shiftKey;
  const other = e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey;
  if (!mac && !other) return null;
  const m = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
  return m ? Number(m[1]) : null;
}

/** Cómo se muestra el atajo de un tipo del menú "Convertir en" ("⌘⌥1", "Ctrl+Shift+1"); null si no tiene. */
export function turnIntoShortcut(commandKey: string, mac: boolean): string | null {
  const digit = (TURN_INTO_KEYS as readonly string[]).indexOf(commandKey);
  if (digit === -1) return null;
  return mac ? `⌘⌥${digit}` : `Ctrl+Shift+${digit}`;
}

/**
 * Emojis frecuentes al escribir que el selector de íconos no tiene (reacciones, manos, estados), con
 * sus nombres en inglés (el primero es el de los shortcodes de siempre) y sinónimos en es/pt.
 */
const WRITING_EMOJI: Record<string, string> = {
  '👍': 'thumbsup +1 like yes ok pulgar arriba bien joinha',
  '👎': 'thumbsdown -1 dislike no pulgar abajo mal',
  '❤️': 'heart love red corazon amor coracao',
  '🎉': 'tada party celebrate fiesta festejo festa parabens',
  '👀': 'eyes look see ojos mirar olhos',
  '⚠️': 'warning caution alert advertencia cuidado atencion aviso',
  '🙏': 'pray thanks please gracias por favor obrigado',
  '👏': 'clap applause aplauso bravo palmas',
  '🙌': 'raised hands hooray celebrar manos maos',
  '🤝': 'handshake deal agreement acuerdo trato acordo',
  '💯': '100 hundred perfect cien perfecto cem',
  '🤔': 'thinking hmm think pensando duda',
  '😢': 'cry sad tear triste llorar chorar',
  '😭': 'sob crying loud llanto choro',
  '😡': 'rage angry mad enojado furioso bravo raiva',
  '😴': 'sleeping zzz sleep dormir sueno sono',
  '👋': 'wave hello bye hola chau adios oi tchau',
  '💪': 'muscle strong flex fuerza fuerte forca',
  '🎯': 'dart target goal objetivo meta alvo',
  '⏰': 'alarm clock time reloj alarma hora relogio',
  '🐛': 'bug insect error bicho falla',
  '🔗': 'link chain url enlace vinculo',
  '📎': 'paperclip attachment clip adjunto anexo',
  '💬': 'speech balloon comment chat comentario mensaje mensagem',
  '⛔': 'no entry stop blocked prohibido bloqueado proibido',
  '🚧': 'construction wip work in progress obra en progreso em andamento',
  '💰': 'moneybag money cash dinero plata dinheiro',
  '📈': 'chart increasing up growth sube crecimiento crescimento',
  '📉': 'chart decreasing down drop baja caida queda',
  '🏆': 'trophy win prize trofeo premio ganar',
  '🎁': 'gift present regalo presente',
  '☀️': 'sunny sun sol',
  '🌙': 'moon night luna noche lua noite',
  '👉': 'point right pointing derecha direita',
  '👈': 'point left pointing izquierda esquerda',
  '👇': 'point down pointing abajo baixo',
  '👆': 'point up pointing arriba cima',
  '✍️': 'writing hand write escribir escrever',
  '🧠': 'brain mind cerebro mente',
  '🕐': 'clock one time hora reloj relogio',
  '📣': 'megaphone announcement anuncio aviso',
  '🆕': 'new nuevo novo',
  '🔁': 'repeat loop again repetir de nuevo',
  '➕': 'plus add mas sumar mais',
  '➖': 'minus remove menos restar',
  '🟰': 'equals igual',
  '🙂': 'slight smile smile sonrisa sorriso',
  '😐': 'neutral face meh neutro',
  '😬': 'grimacing awkward mueca',
  '🥲': 'smiling tear bittersweet',
  '🤷': 'shrug dunno no se nao sei',
  '🤦': 'facepalm',
};

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

interface EmojiEntry {
  emoji: string;
  /** Nombre que se muestra al lado (la primera palabra clave). */
  name: string;
  /** Palabras clave sin tildes y en minúsculas. */
  words: string[];
}

const EMOJI_INDEX: EmojiEntry[] = (() => {
  const seen = new Set<string>();
  const out: EmojiEntry[] = [];
  // Los de escribir primero: `:+1`, `:heart` y `:tada` tienen que dar lo esperado.
  for (const [emoji, keywords] of [...Object.entries(WRITING_EMOJI), ...Object.entries(EMOJI_KEYWORDS)]) {
    if (seen.has(emoji)) continue;
    seen.add(emoji);
    const words = fold(keywords).split(/\s+/).filter(Boolean);
    out.push({ emoji, name: words[0] ?? '', words });
  }
  return out;
})();

const INDEXED = new Set(EMOJI_INDEX.map((e) => e.emoji));

/**
 * Suma al índice los emojis del conjunto completo (lib/emoji-all.ts) cuando terminan de cargar. Van
 * después de los de escribir, así `:fire`, `:+1` y `:tada` siguen dando lo de siempre. Llamarla dos veces
 * no repite nada.
 */
export function extendEmojiIndex(rows: ReadonlyArray<readonly [emoji: string, name: string, keywords: string, ...rest: unknown[]]>): void {
  for (const [emoji, name, keywords] of rows) {
    if (INDEXED.has(emoji)) continue;
    INDEXED.add(emoji);
    EMOJI_INDEX.push({ emoji, name, words: keywords.split(' ').filter(Boolean) });
  }
}

/** Cuántos emojis se pueden escribir por nombre ahora mismo. */
export function emojiIndexSize(): number {
  return EMOJI_INDEX.length;
}

/**
 * `:nombre` recién tipeado antes del cursor: los dos puntos al principio o después de un espacio y al
 * menos dos caracteres de nombre. Una hora ("10:30"), una URL ("http://") o ":)" no cuentan.
 */
export function matchEmojiQuery(before: string): { query: string; start: number } | null {
  const m = /(?:^|\s):([\p{L}\p{N}_+-]{2,30})$/u.exec(before);
  if (!m) return null;
  return { query: m[1], start: before.length - m[1].length - 1 };
}

/** `:nombre:` cerrado con los segundos dos puntos: el emoji de ese nombre exacto, si existe. */
export function matchEmojiShortcode(before: string): { emoji: string; start: number } | null {
  const m = /(?:^|\s):([\p{L}\p{N}_+-]{2,30}):$/u.exec(before);
  if (!m) return null;
  const name = fold(m[1]);
  const hit = EMOJI_INDEX.find((e) => e.words.includes(name));
  return hit ? { emoji: hit.emoji, start: before.length - m[1].length - 2 } : null;
}

/**
 * Emojis para lo tipeado después de `:`: primero los que tienen una palabra igual, después los que
 * tienen una que empieza así. Sin coincidencias no hay lista (y el texto queda como se escribió).
 */
export function emojiSuggestions(query: string, limit = 8): Array<{ emoji: string; name: string }> {
  const q = fold(query.trim());
  if (!q) return [];
  const exact: EmojiEntry[] = [];
  const prefix: EmojiEntry[] = [];
  for (const e of EMOJI_INDEX) {
    if (e.words.includes(q)) exact.push(e);
    else if (e.words.some((w) => w.startsWith(q))) prefix.push(e);
  }
  return [...exact, ...prefix].slice(0, limit).map((e) => {
    // Al lado va la palabra que coincidió (si se buscó en español, se ve en español).
    const word = e.words.find((w) => w === q) ?? e.words.find((w) => w.startsWith(q)) ?? e.name;
    return { emoji: e.emoji, name: word };
  });
}
