/**
 * Todos los emojis estándar, por grupo de Unicode, con su nombre corto y sus palabras de búsqueda en inglés,
 * español y portugués. Los datos pesan (unos 280 KB) y van en un archivo aparte que se pide la primera vez
 * que hacen falta: al abrir el selector de íconos de Docs o al escribir `:` en una página.
 *
 * Fuente: emojibase-data (MIT), con los nombres de Unicode CLDR. Se arma con scripts/gen-emoji-data.mjs.
 */
export type EmojiGroupKey = 'smileys' | 'people' | 'nature' | 'food' | 'travel' | 'activities' | 'objects' | 'symbols' | 'flags';

/**
 * [emoji, nombre corto, palabras de búsqueda sin tildes y en minúsculas separadas por espacios, y si el
 * emoji admite tono de piel, sus cinco variantes del más claro al más oscuro].
 */
export type EmojiRow = [emoji: string, name: string, keywords: string, skins?: string[]];

export interface EmojiGroup {
  key: EmojiGroupKey;
  emojis: EmojiRow[];
}

let loading: Promise<EmojiGroup[]> | null = null;

/** Los grupos, en el orden de Unicode. La segunda vez responde con lo que ya se cargó. */
export function loadAllEmoji(): Promise<EmojiGroup[]> {
  loading ??= import('./emoji-data.generated.json')
    .then((mod) => (mod.default ?? mod).groups as unknown as EmojiGroup[])
    .catch((err) => {
      // Si la descarga falla, el próximo intento vuelve a pedir.
      loading = null;
      throw err;
    });
  return loading;
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** ¿Las palabras de un emoji coinciden con la búsqueda? Cada palabra buscada tiene que empezar alguna. */
export function emojiKeywordsMatch(keywords: string, query: string): boolean {
  const parts = fold(query.trim()).split(/\s+/).filter(Boolean);
  if (!parts.length) return true;
  const words = keywords.split(' ');
  return parts.every((part) => words.some((w) => w.startsWith(part)));
}
