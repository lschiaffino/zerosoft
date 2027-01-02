import { describe, expect, it } from 'vitest';
import { decodeEntities, parseSiteMeta } from '@/lib/crm-domain';
import { parseSiteProfile } from '@/lib/crm-site-profile';

// A company home page with a numeric entity outside Unicode (or a lone
// surrogate) used to throw a RangeError from String.fromCodePoint, which
// made the whole enrichment of the company fail.
describe('decodeEntities with invalid numeric entities', () => {
  it('does not throw on code points past U+10FFFF', () => {
    expect(() => decodeEntities('A&#x110000;B')).not.toThrow();
    expect(() => decodeEntities('A&#99999999;B')).not.toThrow();
    expect(decodeEntities('A&#x110000;B')).toBe('A\uFFFDB');
    expect(decodeEntities('A&#99999999999999999999;B')).toBe('A\uFFFDB');
  });

  it('replaces null and surrogate code points with U+FFFD', () => {
    expect(decodeEntities('&#0;')).toBe('\uFFFD');
    expect(decodeEntities('&#xD800;')).toBe('\uFFFD');
    expect(decodeEntities('&#57343;')).toBe('\uFFFD');
  });

  it('still decodes valid entities', () => {
    expect(decodeEntities('&#x1F600; &#233; &amp; &#39;')).toBe("😀 é & '");
  });

  it('parses a home page that contains one', () => {
    const html =
      '<html><head><title>Acme &#x110000; | Tools</title><meta name="description" content="Built &#99999999; here"></head>' +
      '<body><a href="https://www.linkedin.com/company/acme&#x110000;">in</a></body></html>';
    expect(() => parseSiteMeta(html, 'https://acme.com/')).not.toThrow();
    expect(() => parseSiteProfile(html, 'https://acme.com/')).not.toThrow();
    expect(parseSiteMeta(html, 'https://acme.com/').name).toBe('Tools');
  });
});
