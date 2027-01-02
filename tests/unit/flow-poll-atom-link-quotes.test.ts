import { describe, expect, it } from 'vitest';
import { parseFeed } from '@/lib/flow-poll';

// XML permite atributos entre comillas simples: el link de un feed Atom
// escrito así tiene que llegar al disparador igual que con comillas dobles.
describe('Flow: link de un feed Atom', () => {
  const entry = (links: string) => `<feed><entry><id>e1</id><title>Post</title>${links}</entry></feed>`;

  it('lee href y rel entre comillas simples', () => {
    expect(parseFeed(entry("<link href='https://a.test/post?a=1&amp;b=2'/>"))[0].link).toBe('https://a.test/post?a=1&b=2');
    expect(
      parseFeed(entry("<link rel='replies' href='https://a.test/c'/><link rel='alternate' href='https://a.test/p'/>"))[0].link,
    ).toBe('https://a.test/p');
  });

  it('una comilla del otro tipo adentro del valor no lo corta', () => {
    expect(parseFeed(entry(`<link href='https://a.test/say-"hi"'/>`))[0].link).toBe('https://a.test/say-"hi"');
    expect(parseFeed(entry(`<link href="https://a.test/it's"/>`))[0].link).toBe("https://a.test/it's");
  });

  it('comillas dobles y rel por defecto siguen igual', () => {
    expect(parseFeed(entry('<link rel="self" href="https://a.test/s"/><link href="https://a.test/p"/>'))[0].link).toBe(
      'https://a.test/p',
    );
    expect(parseFeed(entry('<link rel="enclosure" href="https://a.test/e.mp3"/>'))[0].link).toBe('');
  });
});
