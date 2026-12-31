import fs from 'fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * Docs: colores de sintaxis en los bloques de código. En el editor se pintan con la API de resaltados
 * del navegador (el texto editable no cambia); en la página publicada van como <span>.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

type Block = { id: string; type: string; content: string; language?: string };

/** Capturas para revisar a ojo: en CI van al artifact e2e-results. */
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-code-${name}.png` });
}

/** Textos pintados con un color de sintaxis en toda la página (lo que cubre cada rango). */
const painted = (page: Page, type: string) =>
  page.evaluate((name) => {
    const reg = (CSS as unknown as { highlights?: Map<string, Set<Range>> }).highlights;
    return [...(reg?.get(name) ?? [])].map((r) => r.toString());
  }, `docs-tok-${type}`);

const SAMPLE = [
  'import { useState } from "react";',
  '',
  '// Cuenta los clics',
  'export function Counter() {',
  '  const [n, setN] = useState(0);',
  '  return n > 10 ? null : `clics: ${n}`;',
  '}',
].join('\n');

test('Docs: el código se colorea según su lenguaje mientras se escribe, sin tocar el texto', async ({ request, page }) => {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Código ${uid()}` } })).json()) as { id: string };
  const res = await request.patch(`/api/docs/pages/${doc.id}`, {
    data: {
      content: [
        { id: 'c1', type: 'code', content: SAMPLE.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), language: 'TypeScript' },
        { id: 'c2', type: 'code', content: '{ "name": "docs", "private": true, "n": 3 }', language: 'JSON' },
        { id: 'c3', type: 'code', content: 'const no = "color";', language: 'Plain text' },
        { id: 'p', type: 'paragraph', content: 'const fuera = 1;' },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });

  // Palabras clave, textos, comentarios y números de los bloques con lenguaje; nada del de texto plano ni del párrafo.
  await expect.poll(() => painted(page, 'keyword')).toEqual(['import', 'from', 'export', 'function', 'const', 'return']);
  expect(await painted(page, 'string')).toEqual(['"react"', '`clics: ${n}`', '"docs"']);
  expect(await painted(page, 'comment')).toEqual(['// Cuenta los clics']);
  expect(await painted(page, 'number')).toEqual(['0', '10', '3']);
  expect(await painted(page, 'key')).toEqual(['"name"', '"private"', '"n"']);
  expect(await painted(page, 'literal')).toEqual(['null', 'true']);
  // El texto editable sigue siendo texto: ningún <span> de color adentro.
  expect(await page.locator('.docs-code span').count()).toBe(0);
  await shot(page, 'editor');

  // Al escribir se repinta y el cursor sigue donde estaba.
  const first = page.locator('.docs-code').first();
  await first.evaluate((el: HTMLElement) => {
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
  });
  await page.keyboard.press('Enter');
  await page.keyboard.type('const fin = "listo"; // ok');
  await expect.poll(() => painted(page, 'comment')).toEqual(['// Cuenta los clics', '// ok']);
  expect(await painted(page, 'string')).toContain('"listo"');
  await expect(first).toContainText('const fin = "listo"; // ok');
  await expect
    .poll(async () => ((await (await request.get(`/api/docs/pages/${doc.id}`)).json()) as { content: Block[] }).content[0].content, { timeout: 10_000 })
    .toContain('; // ok');

  // Cambiar el lenguaje a texto plano saca los colores de ese bloque (el JSON sigue con los suyos).
  const lang = page.getByRole('combobox', { name: 'Code language' }).first();
  await lang.fill('Plain text');
  await expect.poll(() => painted(page, 'keyword')).toEqual([]);
  expect(await painted(page, 'key')).toEqual(['"name"', '"private"', '"n"']);

  // Modo oscuro y teléfono: se sigue leyendo y sin scroll lateral de la página.
  await lang.fill('TypeScript');
  await expect.poll(async () => (await painted(page, 'keyword')).length).toBeGreaterThan(5);
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, 'editor-dark');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(first).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, 'editor-390');
});

test('Docs: la página publicada muestra el código con colores', async ({ request, page }) => {
  const tag = uid();
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Snippet ${tag}` } })).json()) as { id: string };
  const res = await request.patch(`/api/docs/pages/${doc.id}`, {
    data: {
      published: true,
      content: [
        { id: 'c1', type: 'code', content: 'if (a &lt; b) return "&lt;b&gt;"; // fin', language: 'JavaScript' },
        { id: 'c2', type: 'code', content: '&lt;script&gt;alert(1)&lt;/script&gt;', language: 'HTML' },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^Share/ }).click();
  const publicHref = await page.locator('.docs-public-meta a').first().getAttribute('href');
  expect(publicHref).toMatch(/^\/en\/h\/[^/]+\/[^/]+$/);

  let alerted = false;
  page.on('dialog', (d) => {
    alerted = true;
    void d.dismiss();
  });
  await page.goto(publicHref!, { waitUntil: 'networkidle' });
  const js = page.locator('pre code').first();
  await expect(js).toHaveText('if (a < b) return "<b>"; // fin');
  await expect(js.locator('.tok-keyword')).toHaveText(['if', 'return']);
  await expect(js.locator('.tok-string')).toHaveText('"<b>"');
  await expect(js.locator('.tok-comment')).toHaveText('// fin');
  // El código HTML se muestra como texto, con sus etiquetas coloreadas; nada se ejecuta.
  const html = page.locator('pre code').nth(1);
  await expect(html).toHaveText('<script>alert(1)</script>');
  await expect(html.locator('.tok-tag').first()).toHaveText('<script');
  expect(await page.locator('pre code script').count()).toBe(0);
  expect(alerted).toBe(false);
  const colors = await js.evaluate((el) => [getComputedStyle(el.querySelector('.tok-keyword')!).color, getComputedStyle(el).color]);
  expect(colors[0]).not.toBe(colors[1]);
  await shot(page, 'published');
});
