import { describe, expect, it } from 'vitest';
import { loadAllEmoji } from '@/lib/emoji-all';
import { hasSkinTones, parseSkinTone, registerSkinTones, withSkinTone } from '@/lib/emoji-skin';

describe('Docs: tono de piel de los emojis', () => {
  it('antes de cargar el conjunto completo, todo queda como está', () => {
    expect(withSkinTone('👋', 3)).toBe('👋');
    expect(hasSkinTones('👋')).toBe(false);
  });

  it('cada fila con tonos trae los cinco, sin el emoji base repetido', async () => {
    const rows = (await loadAllEmoji()).flatMap((g) => g.emojis);
    const toned = rows.filter((r) => r[3]);
    expect(toned.length).toBeGreaterThan(300);
    for (const [emoji, name, , skins] of toned) {
      expect(skins, name).toHaveLength(5);
      expect(new Set(skins).size, name).toBe(5);
      expect(skins, name).not.toContain(emoji);
      for (const s of skins!) expect(/[\u{1F3FB}-\u{1F3FF}]/u.test(s), name).toBe(true);
    }
    // Las caras y los objetos no tienen tonos.
    expect(rows.find((r) => r[0] === '😀')?.[3]).toBeUndefined();
    expect(rows.find((r) => r[0] === '🚀')?.[3]).toBeUndefined();
  });

  it('aplica el tono elegido a manos y personas, y vuelve al amarillo con el 0', async () => {
    registerSkinTones(await loadAllEmoji());
    expect(withSkinTone('👋', 1)).toBe('👋🏻');
    expect(withSkinTone('👋', 5)).toBe('👋🏿');
    expect(withSkinTone('👍', 3)).toBe('👍🏽');
    // Emoji con selector de variante (🖐️) y secuencias con ZWJ.
    expect(withSkinTone('🖐️', 2)).toBe('🖐🏼');
    expect(withSkinTone('🧑‍💻', 4)).toBe('🧑🏾‍💻');
    // Parejas: el mismo tono para las dos personas.
    expect(withSkinTone('🧑‍🤝‍🧑', 2)).toBe('🧑🏼‍🤝‍🧑🏼');
    // De un tono a otro, y de vuelta a la base.
    expect(withSkinTone('👋🏻', 5)).toBe('👋🏿');
    expect(withSkinTone('👋🏻', 0)).toBe('👋');
    expect(withSkinTone('👋', 0)).toBe('👋');
    // Sin tonos: igual.
    expect(withSkinTone('🔥', 4)).toBe('🔥');
    expect(withSkinTone('🇦🇷', 4)).toBe('🇦🇷');
    expect(hasSkinTones('👋🏽')).toBe(true);
    expect(hasSkinTones('🔥')).toBe(false);
  });

  it('lee el tono guardado y descarta valores raros', () => {
    expect(parseSkinTone('3')).toBe(3);
    expect(parseSkinTone(5)).toBe(5);
    expect(parseSkinTone(null)).toBe(0);
    expect(parseSkinTone('9')).toBe(0);
    expect(parseSkinTone('2.5')).toBe(0);
    expect(parseSkinTone(-1)).toBe(0);
  });
});
