import { loadAllEmoji, type EmojiGroup } from './emoji-all';
import { extendEmojiIndex } from './docs-shortcuts';

let ready: Promise<EmojiGroup[]> | null = null;

/**
 * Carga el conjunto completo de emojis y lo suma a los que se escriben por nombre (`:jirafa`). Se llama
 * al abrir el selector de íconos y al escribir `:` en una página; la segunda vez no pide nada.
 */
export function loadDocsEmoji(): Promise<EmojiGroup[]> {
  ready ??= loadAllEmoji()
    .then((groups) => {
      for (const g of groups) extendEmojiIndex(g.emojis);
      return groups;
    })
    .catch((err) => {
      ready = null;
      throw err;
    });
  return ready;
}
