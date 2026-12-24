import { describe, expect, it } from 'vitest';
import { emojiSuggestions, matchEmojiQuery, matchEmojiShortcode, TURN_INTO_KEYS, turnIntoDigit, turnIntoShortcut } from '@/lib/docs-shortcuts';

const key = (code: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({
  code,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe('Docs: convertir el bloque con un número', () => {
  it('Cmd+Opt+número en Mac y Ctrl+Shift+número en el resto', () => {
    expect(turnIntoDigit(key('Digit1', { metaKey: true, altKey: true }))).toBe(1);
    expect(turnIntoDigit(key('Digit0', { metaKey: true, altKey: true }))).toBe(0);
    expect(turnIntoDigit(key('Digit8', { ctrlKey: true, shiftKey: true }))).toBe(8);
    expect(turnIntoDigit(key('Numpad3', { ctrlKey: true, shiftKey: true }))).toBe(3);
  });

  it('otras combinaciones no convierten (AltGr, solo Cmd, otra tecla, una letra)', () => {
    // Ctrl+Alt es AltGr en varios teclados: escribe símbolos.
    expect(turnIntoDigit(key('Digit2', { ctrlKey: true, altKey: true }))).toBeNull();
    expect(turnIntoDigit(key('Digit1', { metaKey: true }))).toBeNull();
    expect(turnIntoDigit(key('Digit1', { altKey: true }))).toBeNull();
    expect(turnIntoDigit(key('Digit1', { metaKey: true, altKey: true, shiftKey: true }))).toBeNull();
    expect(turnIntoDigit(key('Minus', { metaKey: true, altKey: true }))).toBeNull();
    expect(turnIntoDigit(key('KeyB', { metaKey: true, altKey: true }))).toBeNull();
    expect(turnIntoDigit(key('Digit1'))).toBeNull();
  });

  it('los números son los de Notion y cada tipo muestra su atajo', () => {
    expect([...TURN_INTO_KEYS]).toEqual(['p', 'h1', 'h2', 'h3', 'todo', 'bulleted', 'numbered', 'toggle', 'code', 'subpage']);
    expect(turnIntoDigit(key('Digit9', { metaKey: true, altKey: true }))).toBe(9);
    expect(turnIntoShortcut('subpage', false)).toBe('Ctrl+Shift+9');
    expect(turnIntoShortcut('h2', true)).toBe('⌘⌥2');
    expect(turnIntoShortcut('h2', false)).toBe('Ctrl+Shift+2');
    expect(turnIntoShortcut('p', true)).toBe('⌘⌥0');
    expect(turnIntoShortcut('callout', true)).toBeNull();
  });
});

describe('Docs: emojis por nombre con dos puntos', () => {
  it('detecta `:nombre` al principio o después de un espacio', () => {
    expect(matchEmojiQuery(':fire')).toEqual({ query: 'fire', start: 0 });
    expect(matchEmojiQuery('Listo :coh')).toEqual({ query: 'coh', start: 6 });
    expect(matchEmojiQuery('ok :+1')).toEqual({ query: '+1', start: 3 });
    expect(matchEmojiQuery('acción :corazón')).toEqual({ query: 'corazón', start: 7 });
  });

  it('una hora, una URL, una carita o una sola letra no abren la lista', () => {
    expect(matchEmojiQuery('a las 10:30')).toBeNull();
    expect(matchEmojiQuery('http://ejemplo')).toBeNull();
    expect(matchEmojiQuery('hola :)')).toBeNull();
    expect(matchEmojiQuery('hola :D')).toBeNull();
    expect(matchEmojiQuery('Nota: algo')).toBeNull();
    expect(matchEmojiQuery('clave:valor')).toBeNull();
  });

  it('sugiere por nombre en inglés, español y portugués, lo exacto primero', () => {
    expect(emojiSuggestions('fire')[0].emoji).toBe('🔥');
    expect(emojiSuggestions('fuego')[0]).toEqual({ emoji: '🔥', name: 'fuego' });
    expect(emojiSuggestions('fogo')[0].emoji).toBe('🔥');
    expect(emojiSuggestions('+1')[0].emoji).toBe('👍');
    expect(emojiSuggestions('tada')[0].emoji).toBe('🎉');
    expect(emojiSuggestions('corazón')[0].emoji).toBe('❤️');
    // Por prefijo, y sin pasarse del tope.
    expect(emojiSuggestions('coh').map((e) => e.emoji)).toContain('🚀');
    expect(emojiSuggestions('s', 5).length).toBeLessThanOrEqual(5);
    expect(emojiSuggestions('zzzzqq')).toEqual([]);
    expect(emojiSuggestions('  ')).toEqual([]);
    // Sin repetidos.
    const all = emojiSuggestions('s', 200).map((e) => e.emoji);
    expect(new Set(all).size).toBe(all.length);
  });

  it('`:nombre:` cerrado da el emoji de ese nombre exacto, y si no existe deja el texto', () => {
    expect(matchEmojiShortcode('Va :rocket:')).toEqual({ emoji: '🚀', start: 3 });
    expect(matchEmojiShortcode(':tada:')).toEqual({ emoji: '🎉', start: 0 });
    expect(matchEmojiShortcode(':cohete:')).toEqual({ emoji: '🚀', start: 0 });
    // Un prefijo no alcanza: tiene que ser el nombre entero.
    expect(matchEmojiShortcode(':rock:')).toBeNull();
    expect(matchEmojiShortcode('entre 10:30:')).toBeNull();
    expect(matchEmojiShortcode(':noexiste:')).toBeNull();
  });
});
