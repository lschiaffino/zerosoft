/**
 * Tono de piel de los emojis de Docs (selector de íconos y `:nombre`), como en Notion: se elige una vez y
 * vale para todas las manos y personas. Se guarda en este navegador (localStorage), sin escribir en la base.
 *
 * Las variantes salen del conjunto completo (lib/emoji-all.ts): cada fila con tonos trae los cinco. Hasta
 * que ese conjunto carga, los emojis se ven en amarillo (el tono por defecto).
 */
import type { EmojiGroup } from './emoji-all';

/** 0 = amarillo (sin tono); 1 a 5 = de más claro a más oscuro (Fitzpatrick 1-2 a 6). */
export type SkinTone = 0 | 1 | 2 | 3 | 4 | 5;
export const SKIN_TONES: readonly SkinTone[] = [0, 1, 2, 3, 4, 5];

export const SKIN_TONE_KEY = 'zs.emoji.skinTone';
/** Emoji con que se muestra cada tono en el botón y en la fila de tonos. */
export const SKIN_TONE_SAMPLE = ['✋', '✋🏻', '✋🏼', '✋🏽', '✋🏾', '✋🏿'] as const;

/** Emoji base → sus cinco tonos. También cada variante → la misma lista, para cambiar de un tono a otro. */
const VARIANTS = new Map<string, readonly string[]>();
const BASE = new Map<string, string>();

/** Registra los tonos del conjunto completo. Llamarla dos veces no cambia nada. */
export function registerSkinTones(groups: readonly EmojiGroup[]): void {
  for (const g of groups) {
    for (const row of g.emojis) {
      const skins = row[3];
      if (!skins || skins.length !== 5) continue;
      VARIANTS.set(row[0], skins);
      for (const s of skins) BASE.set(s, row[0]);
    }
  }
}

/** ¿Este emoji (o la base de esta variante) tiene tonos? */
export function hasSkinTones(emoji: string): boolean {
  return VARIANTS.has(BASE.get(emoji) ?? emoji);
}

/** El emoji con el tono pedido. Sin tonos (o tono 0) devuelve la base; uno sin variantes queda igual. */
export function withSkinTone(emoji: string, tone: SkinTone): string {
  const base = BASE.get(emoji) ?? emoji;
  const skins = VARIANTS.get(base);
  if (!skins) return emoji;
  return tone === 0 ? base : (skins[tone - 1] ?? base);
}

export function parseSkinTone(raw: unknown): SkinTone {
  const n = typeof raw === 'string' && /^[0-5]$/.test(raw) ? Number(raw) : typeof raw === 'number' ? raw : 0;
  return (SKIN_TONES as readonly number[]).includes(n) ? (n as SkinTone) : 0;
}

const listeners = new Set<(tone: SkinTone) => void>();

/** El tono guardado en este navegador (0 si no hay o no hay storage). */
export function readSkinTone(): SkinTone {
  try {
    return parseSkinTone(window.localStorage.getItem(SKIN_TONE_KEY));
  } catch {
    return 0;
  }
}

/** Guarda el tono y avisa a los selectores abiertos (y a otras pestañas, por el evento storage). */
export function writeSkinTone(tone: SkinTone): void {
  try {
    if (tone === 0) window.localStorage.removeItem(SKIN_TONE_KEY);
    else window.localStorage.setItem(SKIN_TONE_KEY, String(tone));
  } catch {
    /* sin storage: vale para esta visita */
  }
  for (const fn of listeners) fn(tone);
}

/** Avisa cuando cambia el tono, en esta pestaña o en otra. Devuelve cómo dejar de escuchar. */
export function onSkinToneChange(fn: (tone: SkinTone) => void): () => void {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key === SKIN_TONE_KEY) fn(parseSkinTone(e.newValue));
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener('storage', onStorage);
  };
}
