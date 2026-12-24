import { describe, expect, it } from 'vitest';
import { CHAT_TONES, chatToneOf, cueToneFor, isChatTone, parseChatTones, withChatTone } from '@/lib/wa-message-cue';

describe('tono por chat (Lines e Inbox)', () => {
  it('sin nada guardado, cada chat suena con el de siempre', () => {
    expect(parseChatTones(null)).toEqual({});
    expect(chatToneOf({}, 'c1')).toBe('default');
  });

  it('lo roto o desconocido se ignora', () => {
    expect(parseChatTones('{no es json')).toEqual({});
    expect(parseChatTones('[1,2]')).toEqual({});
    expect(parseChatTones('"bell"')).toEqual({});
    expect(parseChatTones(JSON.stringify({ a: 'bell', b: 'trompeta', c: 3, d: 'default', ['x'.repeat(200)]: 'pop' }))).toEqual({ a: 'bell' });
  });

  it('elegir un tono lo guarda y volver al de siempre lo borra', () => {
    const saved = withChatTone({}, 'c1', 'chime');
    expect(parseChatTones(saved)).toEqual({ c1: 'chime' });
    const two = withChatTone(parseChatTones(saved), 'c2', 'none');
    expect(parseChatTones(two)).toEqual({ c1: 'chime', c2: 'none' });
    expect(withChatTone(parseChatTones(withChatTone({}, 'c1', 'bell')), 'c1', 'default')).toBeNull();
  });

  it('no crece para siempre: se olvidan los más viejos', () => {
    let tones = {};
    for (let i = 0; i < 520; i++) tones = parseChatTones(withChatTone(tones, `c${i}`, 'pop'));
    expect(Object.keys(tones)).toHaveLength(500);
    expect(chatToneOf(tones, 'c0')).toBe('default');
    expect(chatToneOf(tones, 'c519')).toBe('pop');
  });

  it('suena el tono del primero que llegó; "Ninguno" no suena pero no tapa a los demás', () => {
    const tones = { a: 'none', b: 'bell' } as const;
    expect(cueToneFor(['a', 'b'], tones)).toBe('bell');
    expect(cueToneFor(['c', 'b'], tones)).toBe('default');
    expect(cueToneFor(['a'], tones)).toBeNull();
    expect(cueToneFor([], tones)).toBeNull();
  });

  it('la lista de tonos empieza por el de siempre y termina en Ninguno', () => {
    expect(CHAT_TONES[0]).toBe('default');
    expect(CHAT_TONES.at(-1)).toBe('none');
    expect(CHAT_TONES.every(isChatTone)).toBe(true);
    expect(isChatTone('trompeta')).toBe(false);
  });
});
