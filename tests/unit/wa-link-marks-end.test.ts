import { describe, expect, it } from 'vitest';
import { firstUrl, linkify, previewUrl } from '@/components/groups/wa/format';
import { urlsIn } from '@/lib/wa-url-end';
import { previewKeysIn } from '@/lib/wa-extras';

const WIKI = 'https://en.wikipedia.org/wiki/Mercury_(planet)';

describe('a link inside WhatsApp formatting (Lines and Inbox)', () => {
  it('the preview card fetches the link without the closing mark', () => {
    expect(firstUrl('*https://example.com/promo*')).toBe('https://example.com/promo');
    expect(previewUrl('_more at https://example.com/a_')).toBe('https://example.com/a');
    expect(firstUrl('~old: https://example.com/a~ now')).toBe('https://example.com/a');
    expect(firstUrl('*Promo:* https://example.com/a* ok')).toBe('https://example.com/a');
  });

  it('a link that ends in "_" with no mark before it keeps it', () => {
    expect(firstUrl('see https://example.com/file_')).toBe('https://example.com/file_');
    expect(linkify('see https://example.com/file_')[1]).toEqual({ text: 'https://example.com/file_', href: 'https://example.com/file_' });
  });

  it('linkify leaves the closing mark out when it opened before the link', () => {
    expect(linkify('*https://example.com/a*')).toEqual([{ text: '*' }, { text: 'https://example.com/a', href: 'https://example.com/a' }, { text: '*' }]);
  });
});

describe('a link between typographic quotes (the iPhone turns " into “ ”)', () => {
  const A = 'https://example.com/promo';

  it('the message link opens the page without the closing quote', () => {
    expect(linkify(`look “${A}”`)).toEqual([{ text: 'look “' }, { text: A, href: A }, { text: '”' }]);
    expect(linkify(`look ‘${A}’ now`)[1]).toEqual({ text: A, href: A });
    expect(linkify(`mirá «${A}» dale`)[1]).toEqual({ text: A, href: A });
    expect(linkify(`German „${A}“ ok`)[1]).toEqual({ text: A, href: A });
    expect(linkify(`see ${A}…`)[1]).toEqual({ text: A, href: A });
  });

  it('the preview card and the Links tab use the same link', () => {
    expect(firstUrl(`look “${A}”.`)).toBe(A);
    expect(firstUrl(`(“${A}”)`)).toBe(A);
    expect(urlsIn(`“${A}” and «https://example.com/b»`)).toEqual([A, 'https://example.com/b']);
  });

  it('a quote that has its pair inside the link stays', () => {
    expect(urlsIn('https://example.com/wiki/“Title”')).toEqual(['https://example.com/wiki/“Title”']);
    expect(urlsIn('https://example.com/a’s-guide')).toEqual(['https://example.com/a’s-guide']);
  });
});

describe('the Links tab of the chat info (both apps)', () => {
  it('keeps the parentheses of the link and drops the ones around it', () => {
    expect(urlsIn(`read ${WIKI} and (also https://example.com/guide).`)).toEqual([WIKI, 'https://example.com/guide']);
  });

  it('drops a closing formatting mark and repeats', () => {
    expect(urlsIn('*https://example.com/a* and https://example.com/a')).toEqual(['https://example.com/a']);
  });

  it('the preview cache cleanup covers the link the chat shows', () => {
    const keys = previewKeysIn('*https://example.com/promo*');
    const shown = previewKeysIn('https://example.com/promo');
    for (const k of shown) expect(keys.has(k)).toBe(true);
  });
});
