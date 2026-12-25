import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Docs: cuánto tarda el editor en una página larga. Mide, con el build de producción en CI, abrir la
 * página, escribir en el medio y crear bloques con Enter, en una página corta, en una de 300 bloques y en una de 1000.
 * Los números salen en el log ("DOCS_PERF {...}") para comparar entre corridas; los topes son anchos:
 * avisan de una regresión grande, no de ruido.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

function blocksFor(count: number) {
  const out: Record<string, unknown>[] = [];
  for (let i = 0; i < count; i++) {
    const id = `b${i}`;
    if (i % 25 === 0) out.push({ id, type: 'heading', level: 2, content: `Sección ${i / 25 + 1}` });
    else if (i % 25 === 12) out.push({ id, type: 'table', content: '', rows: [['Plan', 'Precio', 'Notas'], ['Básico', '10', 'Mensual'], ['Equipo', '25', 'Anual']] });
    else if (i % 25 === 18) out.push({ id, type: 'code', language: 'TypeScript', content: 'const total = items.reduce((sum, x) =&gt; sum + x.price, 0);\nreturn total;' });
    else if (i % 5 === 3) out.push({ id, type: 'bulleted_list_item', content: `Punto ${i} con un <strong>dato</strong> y un <a href="https://example.com">link</a>` });
    else out.push({ id, type: 'paragraph', content: `Párrafo ${i}: un texto de largo normal para una página de trabajo, con algo de <em>formato</em> en el medio.` });
  }
  return out;
}

async function makePage(request: APIRequestContext, count: number) {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Perf ${count} ${uid()}` } })).json()) as { id: string };
  const res = await request.patch(`/api/docs/pages/${doc.id}`, { data: { content: blocksFor(count) } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return doc.id;
}

interface Sample {
  blocks: number;
  openMs: number;
  /** Reloj de la prueba por tecla, sin la pausa (incluye el viaje de Playwright al navegador). */
  typeMsPerChar: number;
  enterMsPerBlock: number;
  /** Del navegador (Event Timing): de la tecla al cuadro pintado. Las de menos de 16 ms no se informan y cuentan como 8. */
  typeKeyP75Ms: number;
  typeKeyMaxMs: number;
  enterKeyP75Ms: number;
  enterKeyMaxMs: number;
  longTasks: number;
  longestTaskMs: number;
}

/** Pausa entre teclas (ms); se descuenta del reloj de la prueba. */
const PAUSE = 40;

/** Espera a que el navegador haya pintado lo último (dos cuadros). */
const painted = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

type Probe = { long: number[]; keys: Array<{ key: string; ms: number }> };

/** Vacía lo juntado por los observadores y lo devuelve. */
async function drain(page: Page): Promise<Probe> {
  await painted(page);
  await page.waitForTimeout(150);
  return page.evaluate(() => {
    const w = window as unknown as { __probe: Probe };
    const out = w.__probe;
    w.__probe = { long: [], keys: [] };
    return out;
  });
}

function p75(values: number[], presses: number): number {
  // Las teclas que el navegador no informó tardaron menos de 16 ms.
  const all = [...values, ...Array(Math.max(0, presses - values.length)).fill(8)].sort((x, y) => x - y);
  return all.length ? Math.round(all[Math.min(all.length - 1, Math.floor(all.length * 0.75))]) : 0;
}

async function measure(page: Page, request: APIRequestContext, count: number): Promise<Sample> {
  const id = await makePage(request, count);
  const t0 = Date.now();
  await page.goto(`/en/app/docs/${id}`, { waitUntil: 'commit' });
  const middle = page.locator('.docs-blocks .docs-editable', { hasText: `Párrafo ${Math.floor(count / 2) + 1}:` }).first();
  await middle.waitFor({ state: 'visible' });
  await painted(page);
  const openMs = Date.now() - t0;
  await page.waitForLoadState('networkidle');

  // Tareas largas del hilo principal (más de 50 ms) y demora de cada tecla hasta el cuadro pintado.
  await page.evaluate(() => {
    const w = window as unknown as { __probe: { long: number[]; keys: Array<{ key: string; ms: number }> } };
    w.__probe = { long: [], keys: [] };
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__probe.long.push(e.duration);
    }).observe({ type: 'longtask', buffered: false });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (e.name === 'keydown') w.__probe.keys.push({ key: 'k', ms: e.duration });
    }).observe({ type: 'event', durationThreshold: 16, buffered: false } as PerformanceObserverInit);
  });

  await middle.click();
  await page.keyboard.press('End');
  await drain(page);
  const text = ' y cuarenta caracteres más para medir el tipeo';
  const t1 = Date.now();
  // Con pausa entre teclas, como escribe una persona: cada tecla tiene su cuadro y la medida no se encima.
  await page.keyboard.type(text, { delay: PAUSE });
  await expect(middle).toContainText('medir el tipeo');
  await painted(page);
  const typeMs = Date.now() - t1;
  const typed = await drain(page);

  const enters = 10;
  const before = await page.locator('.docs-blocks .docs-block').count();
  const t2 = Date.now();
  for (let i = 0; i < enters; i++) {
    await page.keyboard.press('Enter');
    await page.waitForTimeout(PAUSE);
  }
  await expect(page.locator('.docs-blocks .docs-block')).toHaveCount(before + enters);
  await painted(page);
  const enterMs = Date.now() - t2;
  const entered = await drain(page);

  const long = [...typed.long, ...entered.long];
  const typeKeys = typed.keys.map((k) => k.ms);
  const enterKeys = entered.keys.map((k) => k.ms);
  return {
    blocks: count,
    openMs,
    typeMsPerChar: Math.round((typeMs / text.length - PAUSE) * 10) / 10,
    enterMsPerBlock: Math.round((enterMs / enters - PAUSE) * 10) / 10,
    typeKeyP75Ms: p75(typeKeys, text.length),
    typeKeyMaxMs: Math.round(Math.max(8, ...typeKeys)),
    enterKeyP75Ms: p75(enterKeys, enters),
    enterKeyMaxMs: Math.round(Math.max(8, ...enterKeys)),
    longTasks: long.length,
    longestTaskMs: Math.round(Math.max(0, ...long)),
  };
}

test('Docs: abrir, escribir y crear bloques en una página de 300 bloques', async ({ request, page }) => {
  test.setTimeout(300_000);
  const small = await measure(page, request, 30);
  const large = await measure(page, request, 300);
  // 1000 bloques: solo se mide (queda en el log); el tope sigue sobre la de 300.
  const huge = await measure(page, request, 1000);
  // eslint-disable-next-line no-console
  console.log(`DOCS_PERF ${JSON.stringify({ small, large, huge })}`);
  test.info().annotations.push({ type: 'docs-perf', description: JSON.stringify({ small, large, huge }) });

  // Topes anchos (el build de producción en CI queda muy por debajo): una tecla no puede costar un cuarto
  // de segundo ni un bloque nuevo medio segundo, y la página larga abre en menos de 15 s.
  expect(large.typeMsPerChar).toBeLessThan(250);
  expect(large.enterMsPerBlock).toBeLessThan(500);
  expect(large.openMs).toBeLessThan(15_000);
});
