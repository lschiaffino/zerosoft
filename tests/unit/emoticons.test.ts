import { describe, expect, it } from 'vitest';
import { replaceEmoticon } from '@/lib/emoticons';
import { DEFAULT_DISPLAY, cleanDisplay, patchDisplay } from '@/lib/chat-display';
import { enterSends } from '@/components/groups/wa/keyboard';

/** Escribe `typed` al final de `text` y devuelve lo que queda (como el onChange del composer, letra por letra). */
function type(typed: string, text = ''): string {
  let out = text;
  for (const ch of typed) {
    out += ch;
    const r = replaceEmoticon(out, out.length);
    if (r) out = r.text;
  }
  return out;
}

describe('replaceEmoticon', () => {
  it('replaces the ones that end in a sign as soon as they are typed', () => {
    expect(type(':)')).toBe('🙂');
    expect(type('hi :)')).toBe('hi 🙂');
    expect(type('ok :-(')).toBe('ok 🙁');
    expect(type(';)')).toBe('😉');
    expect(type("lol :')")).toBe('lol 😂');
    expect(type('(y)')).toBe('👍');
  });

  it('replaces the ones that end in a letter only after a space, so :do still searches emoji by name', () => {
    expect(type(':D')).toBe(':D');
    expect(type(':D ')).toBe('😀 ');
    expect(type(':do')).toBe(':do');
    expect(type('x <3 ')).toBe('x ❤️ ');
    expect(type('<30 ')).toBe('<30 ');
    expect(type('see :P\n')).toBe('see 😛\n');
  });

  it('leaves times, links and text glued to the emoticon alone', () => {
    expect(type('10:30 ')).toBe('10:30 ');
    expect(type('http://x ')).toBe('http://x ');
    expect(type('f(x) ')).toBe('f(x) ');
    expect(type('a:)')).toBe('a:)');
  });

  it('works in the middle of the text and puts the caret after the emoji', () => {
    const text = 'a :) b';
    const r = replaceEmoticon(text, 4);
    expect(r).toEqual({ text: 'a 🙂 b', caret: 2 + '🙂'.length });
    expect(replaceEmoticon('a :D b', 5)).toEqual({ text: 'a 😀 b', caret: 2 + '😀'.length + 1 });
  });
});

describe('keyboard settings', () => {
  it('default to how the chats worked before (Enter sends, spell check on, no emoji replacing)', () => {
    expect(DEFAULT_DISPLAY).toMatchObject({ enterSends: true, spellCheck: true, emojiReplace: false });
    expect(cleanDisplay('{}')).toMatchObject({ enterSends: true, spellCheck: true, emojiReplace: false });
  });

  it('keep only booleans', () => {
    expect(patchDisplay(DEFAULT_DISPLAY, { enterSends: false, emojiReplace: true, spellCheck: 'no' })).toMatchObject({ enterSends: false, emojiReplace: true, spellCheck: true });
  });

  it('Enter makes a new line with "Enter sends" off; Cmd or Ctrl+Enter still sends', () => {
    expect(enterSends({ metaKey: false, ctrlKey: false }, false)).toBe(false);
    expect(enterSends({ metaKey: true, ctrlKey: false }, false)).toBe(true);
    expect(enterSends({ metaKey: false, ctrlKey: true }, false)).toBe(true);
  });
});
