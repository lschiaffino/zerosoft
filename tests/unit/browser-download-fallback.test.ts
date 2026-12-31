import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import BrowserDownloadActions from '@/components/products/BrowserDownloadActions';
import { BROWSER_RELEASES_URL, type BrowserDownload } from '@/lib/browser-release';

const labels = { download: 'Download for Mac', releases: 'All versions', unavailable: 'No latest build' };
const html = (download: BrowserDownload) =>
  renderToStaticMarkup(createElement(BrowserDownloadActions, { download, releasesUrl: BROWSER_RELEASES_URL, labels }));
const hrefs = (out: string) => [...out.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);

describe('/app/browser download buttons', () => {
  it('with the zip: Download for Mac goes to the zip, All versions to the releases list', () => {
    const zip = `${BROWSER_RELEASES_URL}/download/v0.1.0-preview.1/ZeroBrowser-mac.zip`;
    const out = html({ url: zip, version: '0.1.0-preview.1' });
    expect(hrefs(out)).toEqual([zip, BROWSER_RELEASES_URL]);
    expect(out).toContain('Download for Mac');
    expect(out).not.toContain('No latest build');
  });

  it('without the latest release (GitHub did not answer): one button to the releases list, and why', () => {
    const out = html({ url: BROWSER_RELEASES_URL, version: null });
    // Antes eran dos botones a la misma lista, y "Descargar para Mac" no descargaba nada.
    expect(hrefs(out)).toEqual([BROWSER_RELEASES_URL]);
    expect(out).not.toContain('Download for Mac');
    expect(out).not.toContain('data-testid="browser-download"');
    expect(out).toContain('All versions');
    expect(out).toContain('No latest build');
  });
});
