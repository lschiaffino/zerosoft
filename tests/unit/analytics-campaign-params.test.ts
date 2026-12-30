/**
 * Parámetros de campaña: el snippet real (public/zs.js) guarda en cada evento,
 * además de los UTM, los IDs de clic de anuncios (gclid, fbclid, msclkid...) y
 * los parámetros propios que se pasan en custom_campaign_params.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { Window } from 'happy-dom';
import { describe, expect, it, vi } from 'vitest';

const SRC = readFileSync(path.join(process.cwd(), 'public/zs.js'), 'utf8');

interface Sent {
  event: string;
  properties: Record<string, unknown>;
}

type Zs = { push: (a: unknown[]) => void; flush: () => void; capture: (e: string, p?: Record<string, unknown>) => void };

async function boot(url: string, initOpts: Record<string, unknown> = {}) {
  const win = new Window({ url, width: 1280, height: 720 });
  const doc = win.document;
  const sent: Sent[] = [];
  let decided = false;
  const fetchStub = async (u: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    if (String(u).endsWith('/api/ingest/decide')) {
      decided = true;
      return { ok: true, json: async () => ({ featureFlags: {}, config: { autocapture: false } }) };
    }
    if (String(u).endsWith('/api/ingest/e')) sent.push(...(body.batch as Sent[]));
    return { ok: true, json: async () => ({}) };
  };
  Object.defineProperty(win, 'fetch', { value: fetchStub, configurable: true });
  Object.defineProperty(win.navigator, 'sendBeacon', { value: undefined, configurable: true });
  new Function('window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'location', SRC)(
    win,
    doc,
    win.navigator,
    win.localStorage,
    win.sessionStorage,
    win.location,
  );
  const zs = (win as unknown as { zs: Zs }).zs;
  zs.push(['init', 'zsp_test', { api_host: 'https://zs.test', capture_pageview: false, ...initOpts }]);
  await vi.waitFor(() => expect(decided).toBe(true));
  zs.push(['capture', 'signup']);
  zs.flush();
  await new Promise((r) => setTimeout(r, 0));
  const ev = sent.find((e) => e.event === 'signup');
  expect(ev).toBeTruthy();
  return ev!.properties;
}

describe('snippet: parámetros de campaña', () => {
  it('guarda los IDs de clic de anuncios junto a los UTM', async () => {
    const p = await boot('https://shop.test/?utm_source=google&gclid=abc123&fbclid=fb_9&msclkid=ms1&ttclid=tt&li_fat_id=li');
    expect(p.utm_source).toBe('google');
    expect(p.gclid).toBe('abc123');
    expect(p.fbclid).toBe('fb_9');
    expect(p.msclkid).toBe('ms1');
    expect(p.ttclid).toBe('tt');
    expect(p.li_fat_id).toBe('li');
  });

  it('no inventa propiedades si la URL no las trae', async () => {
    const p = await boot('https://shop.test/pricing?ref=x');
    expect(p).not.toHaveProperty('gclid');
    expect(p).not.toHaveProperty('ref');
  });

  it('custom_campaign_params suma parámetros propios', async () => {
    const p = await boot('https://shop.test/?ref=partner-7&promo=XMAS&other=1', { custom_campaign_params: ['ref', 'promo'] });
    expect(p.ref).toBe('partner-7');
    expect(p.promo).toBe('XMAS');
    expect(p).not.toHaveProperty('other');
  });

  it('custom_campaign_params ignora nombres inválidos y no pisa propiedades del sistema', async () => {
    const p = await boot('https://shop.test/?%24current_url=evil&a%20b=1&ok=1', { custom_campaign_params: ['$current_url', 'a b', 42, 'ok'] });
    expect(p.$current_url).toBe('https://shop.test/?%24current_url=evil&a%20b=1&ok=1');
    expect(p).not.toHaveProperty('a b');
    expect(p.ok).toBe('1');
  });

  it('custom_campaign_params no guarda parámetros que parecen secretos', async () => {
    const p = await boot('https://shop.test/?promo_code=X1&access_token=t&email=a&ref=r', {
      custom_campaign_params: ['promo_code', 'access_token', 'email', 'ref'],
    });
    expect(p).not.toHaveProperty('promo_code');
    expect(p).not.toHaveProperty('access_token');
    expect(p).not.toHaveProperty('email');
    expect(p.ref).toBe('r');
  });
});
