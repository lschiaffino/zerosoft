import { describe, expect, it } from 'vitest';
import { firstUrl, linkify } from '@/components/groups/wa/format';

const WIKI = 'https://en.wikipedia.org/wiki/Mercury_(planet)';

describe('links with parentheses (Lines and Inbox)', () => {
  it('keeps a closing parenthesis that belongs to the URL', () => {
    expect(linkify(`look ${WIKI} now`)[1]).toEqual({ text: WIKI, href: WIKI });
    expect(firstUrl(`look ${WIKI} now`)).toBe(WIKI);
  });

  it('still leaves out a parenthesis that wraps the URL', () => {
    expect(linkify('(see https://example.com/a)')[1]).toEqual({ text: 'https://example.com/a', href: 'https://example.com/a' });
    expect(firstUrl('(see https://example.com/a)')).toBe('https://example.com/a');
  });

  it('a wrapped URL with its own parentheses, then a period', () => {
    const parts = linkify(`(${WIKI}).`);
    expect(parts).toEqual([{ text: '(' }, { text: WIKI, href: WIKI }, { text: ').' }]);
    expect(firstUrl(`(${WIKI}).`)).toBe(WIKI);
  });

  it('www links keep their own parentheses too', () => {
    expect(linkify('www.example.com/a_(b) ok')[0]).toEqual({ text: 'www.example.com/a_(b)', href: 'https://www.example.com/a_(b)' });
  });

  it('unbalanced closing parentheses stay out', () => {
    expect(linkify('https://example.com/a))')[0]).toEqual({ text: 'https://example.com/a', href: 'https://example.com/a' });
  });
});
