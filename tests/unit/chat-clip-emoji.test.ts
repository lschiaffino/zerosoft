import { describe, expect, it } from 'vitest';
import { clipText } from '@/lib/chat-clip';
import { cleanVisitorIdentity, visitorFormAnswers } from '@/lib/chat-data';

/** Un texto recortado no puede terminar en medio de un emoji (medio par sustituto → "�"). */
function hasLoneSurrogate(s: string): boolean {
  return /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(s);
}

describe('Chat: recortes sin partir emojis', () => {
  it('clipText deja el emoji afuera entero si el corte cae en el medio', () => {
    expect(clipText('ab😀', 3)).toBe('ab');
    expect(clipText('ab😀', 4)).toBe('ab😀');
    expect(clipText('abc', 3)).toBe('abc');
    expect(clipText('abcd', 3)).toBe('abc');
  });

  it('el nombre del visitante (identify del widget) no termina en medio emoji', () => {
    const name = 'a'.repeat(119) + '😀';
    const out = cleanVisitorIdentity(null, name).name ?? '';
    expect(hasLoneSurrogate(out)).toBe(false);
    expect(out).toBe('a'.repeat(119));
  });

  it('una respuesta del formulario pre-chat no termina en medio emoji', () => {
    const widget = { fields: JSON.stringify([{ id: 'f1', name: 'Empresa', type: 'text' }]) };
    const value = 'x'.repeat(999) + '🎉';
    const { entries } = visitorFormAnswers(widget, { f1: value });
    expect(hasLoneSurrogate(entries[0].value)).toBe(false);
    expect(entries[0].value).toBe('x'.repeat(999));
  });
});
