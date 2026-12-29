/**
 * Descarga del navegador (app de Mac, repo zerosoft-browser): el último release
 * de GitHub con ZeroBrowser-mac.zip, prereleases incluidos (las vistas previas
 * salen así y /releases/latest las saltea). Lo usa /app/browser, solo staff.
 *
 * Caché en memoria de 10 minutos por instancia (la API anónima de GitHub da 60
 * pedidos por hora); si GitHub no responde, el botón lleva a la lista de
 * releases. BROWSER_RELEASES_FAKE=1 (e2e) devuelve un release fijo sin salir a
 * internet. Server-only.
 */
import { safeFetch } from './safe-fetch';

export const BROWSER_REPO = 'lschiaffino/zerosoft-browser';
export const BROWSER_ASSET = 'ZeroBrowser-mac.zip';
export const BROWSER_RELEASES_URL = `https://github.com/${BROWSER_REPO}/releases`;

const CACHE_MS = 10 * 60_000;
const RETRY_MS = 60_000;

interface Release {
  tag_name: string;
  draft: boolean;
  html_url: string;
  assets: Array<{ name: string; browser_download_url: string }>;
}

export interface BrowserDownload {
  /** El zip, o la lista de releases si no se sabe cuál es el último. */
  url: string;
  /** Versión sin la "v" (0.1.0-preview.1), null si no se sabe. */
  version: string | null;
}

/** El release más nuevo (GitHub los lista del más nuevo al más viejo) que no es borrador y trae el zip. */
export function pickBrowserDownload(releases: readonly Release[]): BrowserDownload | null {
  for (const r of releases) {
    if (r.draft) continue;
    const asset = r.assets.find((a) => a.name === BROWSER_ASSET);
    if (asset && asset.browser_download_url.startsWith('https://')) {
      return { url: asset.browser_download_url, version: r.tag_name.replace(/^v/, '') };
    }
  }
  return null;
}

const FAKE: BrowserDownload = {
  url: `${BROWSER_RELEASES_URL}/download/v0.1.0-preview.1/${BROWSER_ASSET}`,
  version: '0.1.0-preview.1',
};

let cache: { until: number; value: BrowserDownload | null } | null = null;

export async function latestBrowserDownload(): Promise<BrowserDownload> {
  if (process.env.BROWSER_RELEASES_FAKE === '1') return FAKE;
  const fallback: BrowserDownload = { url: BROWSER_RELEASES_URL, version: null };
  if (cache && cache.until > Date.now()) return cache.value ?? fallback;
  let value: BrowserDownload | null = null;
  try {
    const res = await safeFetch(
      `https://api.github.com/repos/${BROWSER_REPO}/releases?per_page=20`,
      { headers: { accept: 'application/vnd.github+json', 'user-agent': 'zerosoft-site' } },
      4000,
    );
    if (res.ok) {
      const data = (await res.json()) as unknown;
      if (Array.isArray(data)) value = pickBrowserDownload(data as Release[]);
    }
  } catch {
    value = null;
  }
  // Si GitHub falla se sigue sirviendo lo último que anduvo, y se reintenta al minuto.
  const last = cache?.value ?? null;
  if (value === null && last) {
    cache = { until: Date.now() + RETRY_MS, value: last };
    return last;
  }
  cache = { until: Date.now() + (value ? CACHE_MS : RETRY_MS), value };
  return value ?? fallback;
}
