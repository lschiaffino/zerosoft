import { describe, expect, it } from 'vitest';
import { extractUrls, parseInline } from '../../lib/talk-markdown';

describe('Talk: a bare link keeps its own closing parenthesis', () => {
  it('keeps ")" when the link ends a sentence with a period', () => {
    expect(extractUrls('See https://en.wikipedia.org/wiki/Python_(language).')).toEqual([
      'https://en.wikipedia.org/wiki/Python_(language)',
    ]);
  });

  it('keeps the inner ")" and drops the one that closes the sentence', () => {
    expect(extractUrls('(see https://en.wikipedia.org/wiki/Python_(language))')).toEqual([
      'https://en.wikipedia.org/wiki/Python_(language)',
    ]);
    expect(extractUrls('(see https://en.wikipedia.org/wiki/Python_(language)).')).toEqual([
      'https://en.wikipedia.org/wiki/Python_(language)',
    ]);
  });

  it('still drops a ")" that only closes surrounding text', () => {
    expect(extractUrls('(see https://example.com/a).')).toEqual(['https://example.com/a']);
    expect(extractUrls('(see https://example.com/a)')).toEqual(['https://example.com/a']);
    expect(extractUrls('Done: https://example.com/a!?')).toEqual(['https://example.com/a']);
  });

  it('leaves the stripped punctuation as text after the link', () => {
    expect(parseInline('https://en.wikipedia.org/wiki/A_(b)).')).toEqual([
      { t: 'link', href: 'https://en.wikipedia.org/wiki/A_(b)', label: 'https://en.wikipedia.org/wiki/A_(b)' },
      { t: 'text', v: ').' },
    ]);
  });
});
