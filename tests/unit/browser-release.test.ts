import { describe, expect, it } from 'vitest';
import { BROWSER_ASSET, pickBrowserDownload } from '@/lib/browser-release';

const rel = (tag: string, opts: { draft?: boolean; assets?: string[] } = {}) => ({
  tag_name: tag,
  draft: opts.draft ?? false,
  html_url: `https://github.com/lschiaffino/zerosoft-browser/releases/tag/${tag}`,
  assets: (opts.assets ?? [BROWSER_ASSET]).map((name) => ({
    name,
    browser_download_url: `https://github.com/lschiaffino/zerosoft-browser/releases/download/${tag}/${name}`,
  })),
});

describe('pickBrowserDownload', () => {
  it('toma el release más nuevo con el zip, prereleases incluidos, y saca la v de la versión', () => {
    expect(pickBrowserDownload([rel('v0.1.0-preview.2'), rel('v0.1.0-preview.1')])).toEqual({
      url: 'https://github.com/lschiaffino/zerosoft-browser/releases/download/v0.1.0-preview.2/ZeroBrowser-mac.zip',
      version: '0.1.0-preview.2',
    });
  });

  it('saltea borradores y releases sin el zip', () => {
    const picked = pickBrowserDownload([rel('v0.3.0', { draft: true }), rel('v0.2.0', { assets: ['notes.txt'] }), rel('v0.1.0')]);
    expect(picked?.version).toBe('0.1.0');
  });

  it('null si ninguno sirve (la página lleva a la lista de releases)', () => {
    expect(pickBrowserDownload([])).toBeNull();
    expect(pickBrowserDownload([rel('v0.1.0', { assets: [] })])).toBeNull();
  });
});
