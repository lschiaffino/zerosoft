import { asDraft } from '@/lib/draft-store';
import { LINES_DRAFT_PREFIX } from '@/lib/optimistic-send';

/**
 * Los borradores de Lines (lo escrito en un chat sin mandar) viven en el navegador, uno por chat y por persona
 * (components/groups/ChatThread.tsx, clave `gr-draft:<me>:<chatId>` de ./optimistic.ts). La vista Borradores
 * (/app/lines/drafts) los junta: solo los de quien mira y con texto (uno de solo espacios no es un borrador). El
 * orden final lo pone la vista con la última actividad de cada chat; acá van en un orden estable.
 */
export interface LinesDraft {
  chatId: string;
  text: string;
}

type DraftStore = Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'>;

export function listLinesDrafts(me: string, store: DraftStore | null | undefined): LinesDraft[] {
  if (!me || !store) return [];
  const prefix = `${LINES_DRAFT_PREFIX}${me}:`;
  const out: LinesDraft[] = [];
  try {
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (!key || !key.startsWith(prefix)) continue;
      const chatId = key.slice(prefix.length);
      const text = store.getItem(key) ?? '';
      if (!chatId || !asDraft(text).trim()) continue;
      out.push({ chatId, text });
    }
  } catch {
    // Sin storage: sin borradores.
    return [];
  }
  return out.sort((a, b) => a.chatId.localeCompare(b.chatId));
}

export function discardLinesDraft(me: string, chatId: string, store: DraftStore | null | undefined): void {
  try {
    store?.removeItem(`${LINES_DRAFT_PREFIX}${me}:${chatId}`);
  } catch {
    // Sin storage: no hay nada que borrar.
  }
}

/** Para una línea de la lista: el borrador en una sola línea, sin saltos ni espacios de más. */
export function draftPreview(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}
