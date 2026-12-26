import { describe, expect, it } from 'vitest';
import { emojiKeywordsMatch, loadAllEmoji } from '@/lib/emoji-all';
import { loadDocsEmoji } from '@/lib/docs-emoji';
import { emojiIndexSize, emojiSuggestions, matchEmojiShortcode } from '@/lib/docs-shortcuts';

describe('Docs: el conjunto completo de emojis', () => {
  it('antes de cargar, por nombre solo salen los de siempre', () => {
    expect(emojiSuggestions('jirafa')).toEqual([]);
    expect(emojiSuggestions('fuego')[0].emoji).toBe('🔥');
  });

  it('trae los nueve grupos de Unicode, sin tonos de piel ni repetidos', async () => {
    const groups = await loadAllEmoji();
    expect(groups.map((g) => g.key)).toEqual(['smileys', 'people', 'nature', 'food', 'travel', 'activities', 'objects', 'symbols', 'flags']);
    const rows = groups.flatMap((g) => g.emojis);
    expect(rows.length).toBeGreaterThan(1800);
    for (const g of groups) expect(g.emojis.length, g.key).toBeGreaterThan(50);
    expect(new Set(rows.map((r) => r[0])).size).toBe(rows.length);
    expect(new Set(rows.map((r) => r[1])).size).toBe(rows.length);
    for (const [emoji, name, keywords] of rows) {
      expect(emoji.length, name).toBeGreaterThan(0);
      expect(name, emoji).toMatch(/^[a-z0-9_+-]+$/);
      // Palabras en minúsculas y sin tildes: así se busca igual con o sin acento.
      expect(keywords, emoji).toMatch(/^[a-z0-9_+ -]+$/);
      expect(/[\u{1F3FB}-\u{1F3FF}]/u.test(emoji), emoji).toBe(false);
    }
  });

  it('busca por palabras en inglés, español y portugués', async () => {
    const rows = (await loadAllEmoji()).flatMap((g) => g.emojis);
    const find = (query: string) => rows.filter((r) => emojiKeywordsMatch(r[2], query)).map((r) => r[0]);
    expect(find('giraffe')).toContain('🦒');
    expect(find('jirafa')).toContain('🦒');
    expect(find('girafa')).toContain('🦒');
    expect(find('Argentina')).toContain('🇦🇷');
    expect(find('bandera argent')).toEqual(['🇦🇷']);
    expect(find('corazón rojo')).toContain('❤️');
    expect(find('zzzzqq')).toEqual([]);
    expect(find('  ').length).toBe(rows.length);
  });

  it('después de cargar, `:nombre` encuentra cualquiera y los de siempre siguen primero', async () => {
    const before = emojiIndexSize();
    const groups = await loadDocsEmoji();
    const total = groups.reduce((n, g) => n + g.emojis.length, 0);
    expect(emojiIndexSize()).toBeGreaterThan(before);
    expect(emojiIndexSize()).toBeGreaterThanOrEqual(total);
    // Cargar de nuevo no repite nada.
    const size = emojiIndexSize();
    await loadDocsEmoji();
    expect(emojiIndexSize()).toBe(size);

    expect(emojiSuggestions('jirafa')[0]).toEqual({ emoji: '🦒', name: 'jirafa' });
    expect(emojiSuggestions('giraf')[0].emoji).toBe('🦒');
    expect(emojiSuggestions('argentina').map((e) => e.emoji)).toContain('🇦🇷');
    expect(matchEmojiShortcode('listo :giraffe:')).toEqual({ emoji: '🦒', start: 6 });
    expect(matchEmojiShortcode(':flag_ar:')?.emoji).toBe('🇦🇷');
    // Los de escribir siguen dando lo esperado.
    expect(emojiSuggestions('fire')[0].emoji).toBe('🔥');
    expect(emojiSuggestions('+1')[0].emoji).toBe('👍');
    expect(emojiSuggestions('tada')[0].emoji).toBe('🎉');
    expect(emojiSuggestions('corazón')[0].emoji).toBe('❤️');
    const all = emojiSuggestions('s', 500).map((e) => e.emoji);
    expect(new Set(all).size).toBe(all.length);
  });
});
