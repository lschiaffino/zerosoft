import { describe, expect, it } from 'vitest';
import { genericLinkExternalId, normalizeIssueLink } from '@/lib/track-issue-links';

describe('links de un issue', () => {
  it('acepta http y https, y nada más', () => {
    expect(normalizeIssueLink(' https://docs.example.com/spec ')).toBe('https://docs.example.com/spec');
    expect(normalizeIssueLink('http://intranet.example.com/a?b=1#c')).toBe('http://intranet.example.com/a?b=1#c');
    expect(normalizeIssueLink('https://EXAMPLE.com')).toBe('https://example.com/');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://example.com/x', 'mailto:a@b.c', 'example.com', '', 'https://user:pass@example.com/']) {
      expect(normalizeIssueLink(bad), bad).toBeNull();
    }
    expect(normalizeIssueLink(`https://example.com/${'a'.repeat(2000)}`)).toBeNull();
  });

  it('la clave de un link común es por issue: el mismo link en dos issues son dos filas', () => {
    const a = genericLinkExternalId('issue-a', 'https://example.com/');
    expect(a).toBe(genericLinkExternalId('issue-a', 'https://example.com/'));
    expect(a).not.toBe(genericLinkExternalId('issue-b', 'https://example.com/'));
    expect(a).not.toBe(genericLinkExternalId('issue-a', 'https://example.com/x'));
    expect(a.startsWith('url:issue-a:')).toBe(true);
  });
});
