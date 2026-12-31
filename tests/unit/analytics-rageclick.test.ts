/**
 * Rage clicks: el snippet real (public/zs.js) dentro de un navegador de mentira
 * manda un $rageclick por ráfaga de 3 clics rápidos en el mismo lugar, y los
 * heatmaps leen ese evento cuando se pide ?kind=rage.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { Window } from 'happy-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HEATMAP_KIND_EVENT, heatmapKind } from '@/lib/analytics/heatmap-core';

const SRC = readFileSync(path.join(process.cwd(), 'public/zs.js'), 'utf8');

interface Sent {
  event: string;
  properties: Record<string, unknown>;
}

type Zs = { push: (a: unknown[]) => void; flush: () => void };

async function boot(config: Record<string, unknown> = { autocapture: true, heatmaps: false }, initOpts: Record<string, unknown> = {}) {
  const win = new Window({ url: 'https://shop.test/pricing', width: 1280, height: 720 });
  const doc = win.document;
  doc.body.innerHTML = `
    <button id="buy">Buy now</button>
    <p id="plain">Plain text</p>
    <div class="zs-no-rageclick"><button id="stepper">+</button></div>
    <div class="zs-no-capture"><button id="private">Private</button></div>`;
  const sent: Sent[] = [];
  let decided = false;
  const fetchStub = async (url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    if (String(url).endsWith('/api/ingest/decide')) {
      decided = true;
      return { ok: true, json: async () => ({ featureFlags: {}, config }) };
    }
    if (String(url).endsWith('/api/ingest/e')) sent.push(...(body.batch as Sent[]));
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
  zs.push(['init', 'zsp_test', { api_host: 'https://zs.test', ...initOpts }]);
  await vi.waitFor(() => expect(decided).toBe(true));
  // Que termine de procesar la respuesta de decide (prende autocapture).
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));

  const click = (id: string, x: number, y: number, detail = 1) => {
    const el = doc.getElementById(id)!;
    el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y, detail }));
  };
  const rage = async () => {
    zs.flush();
    await new Promise((r) => setTimeout(r, 0));
    return sent.filter((e) => e.event === '$rageclick');
  };
  return { win, click, rage, sent };
}

describe('snippet: $rageclick', () => {
  let now = 1_700_000_000_000;
  beforeEach(() => {
    now = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('3 clics en menos de un segundo y en el mismo lugar mandan un solo $rageclick por ráfaga', async () => {
    const { click, rage } = await boot();
    click('buy', 100, 100);
    now += 200;
    click('buy', 104, 102);
    now += 200;
    click('buy', 102, 99);
    // El 4.º y el 5.º de la misma ráfaga no mandan otro.
    now += 100;
    click('buy', 101, 100);
    now += 100;
    click('buy', 101, 100);
    const events = await rage();
    expect(events).toHaveLength(1);
    expect(events[0].properties).toMatchObject({ $el_tag: 'button', $el_id: 'buy', $el_text: 'Buy now', $event_type: 'click', $pathname: '/pricing' });
    // Sin heatmaps prendidos no va la posición.
    expect(events[0].properties.$click_x).toBeUndefined();
  });

  it('clics lentos, lejos entre sí o de teclado no son rage clicks', async () => {
    const { click, rage } = await boot();
    // Lentos: 3 clics en 1,2 s.
    click('buy', 100, 100);
    now += 600;
    click('buy', 100, 100);
    now += 600;
    click('buy', 100, 100);
    // Lejos: 3 clics rápidos a 200 px.
    now += 5000;
    click('buy', 100, 100);
    now += 50;
    click('plain', 300, 100);
    now += 50;
    click('buy', 100, 100);
    // De teclado: sin posición ni detail.
    now += 5000;
    for (let i = 0; i < 3; i++) {
      click('buy', 0, 0, 0);
      now += 50;
    }
    expect(await rage()).toHaveLength(0);
  });

  it('respeta zs-no-rageclick y zs-no-capture; en un elemento sin link ni botón no manda texto', async () => {
    const { click, rage } = await boot();
    for (const id of ['stepper', 'private']) {
      now += 5000;
      for (let i = 0; i < 3; i++) {
        click(id, 50, 50);
        now += 50;
      }
    }
    expect(await rage()).toHaveLength(0);
    now += 5000;
    for (let i = 0; i < 3; i++) {
      click('plain', 60, 60);
      now += 50;
    }
    const events = await rage();
    expect(events).toHaveLength(1);
    expect(events[0].properties).toMatchObject({ $el_tag: 'p', $el_id: 'plain' });
    expect(events[0].properties.$el_text).toBeUndefined();
  });

  it('con heatmaps prendidos lleva la posición para dibujarlo', async () => {
    const { click, rage } = await boot({ autocapture: true, heatmaps: true });
    for (let i = 0; i < 3; i++) {
      click('buy', 100, 100);
      now += 100;
    }
    const [ev] = await rage();
    expect(ev.properties.$viewport_width).toBe(1280);
    expect(typeof ev.properties.$click_x).toBe('number');
    expect(typeof ev.properties.$click_y).toBe('number');
  });

  it('con autocapture apagado no manda nada', async () => {
    const { click, rage } = await boot({ autocapture: false, heatmaps: false });
    for (let i = 0; i < 3; i++) {
      click('buy', 100, 100);
      now += 100;
    }
    expect(await rage()).toHaveLength(0);
  });

  const burst = async (click: (id: string, x: number, y: number) => void, id: string, n: number) => {
    now += 5000;
    for (let i = 0; i < n; i++) {
      click(id, 80, 80);
      now += 50;
    }
  };

  it('init con rageclick: false lo apaga', async () => {
    const { click, rage } = await boot(undefined, { rageclick: false });
    await burst(click, 'buy', 3);
    expect(await rage()).toHaveLength(0);
  });

  it('init ajusta la cantidad de clics, la distancia y la lista de selectores que se saltean', async () => {
    const { click, rage } = await boot(undefined, { rageclick: { click_count: 5, css_selector_ignorelist: ['#plain', 'not a [valid selector'] } });
    await burst(click, 'buy', 4);
    expect(await rage()).toHaveLength(0);
    await burst(click, 'buy', 5);
    expect(await rage()).toHaveLength(1);
    // Con una lista propia, .zs-no-rageclick deja de saltearse y #plain se saltea; zs-no-capture sigue afuera.
    await burst(click, 'plain', 5);
    await burst(click, 'private', 5);
    await burst(click, 'stepper', 5);
    const events = await rage();
    expect(events.map((e) => e.properties.$el_id)).toEqual(['buy', 'stepper']);
  });

  it('valores locos se recortan: nunca un rage click con un solo clic', async () => {
    const { click, rage } = await boot(undefined, { rageclick: { click_count: -4, threshold_px: 1e9, timeout_ms: 'x' } });
    await burst(click, 'buy', 1);
    expect(await rage()).toHaveLength(0);
    await burst(click, 'buy', 2);
    expect(await rage()).toHaveLength(1);
  });
});

describe('heatmaps: tipo de mapa', () => {
  it('solo clicks o rage; cualquier otro valor cae en clicks', () => {
    expect(heatmapKind('rage')).toBe('rage');
    expect(heatmapKind('clicks')).toBe('clicks');
    for (const v of [null, undefined, '', 'RAGE', "rage' OR 1=1", '$rageclick']) expect(heatmapKind(v)).toBe('clicks');
    expect(HEATMAP_KIND_EVENT).toEqual({ clicks: '$autocapture', rage: '$rageclick' });
  });
});
