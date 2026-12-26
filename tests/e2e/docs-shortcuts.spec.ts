import fs from 'fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Docs: atajos de teclado como Notion y Google Docs (convertir el bloque con un número, código en línea,
 * tachado y resaltado) y emojis por nombre con `:`.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

type Block = { id: string; type: string; content: string; level?: number };

async function pageWith(request: APIRequestContext, title: string, content: Block[]) {
  const doc = (await (await request.post('/api/docs/pages', { data: { title } })).json()) as { id: string };
  const res = await request.patch(`/api/docs/pages/${doc.id}`, { data: { content } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return doc;
}

const saved = async (request: APIRequestContext, id: string) => ((await (await request.get(`/api/docs/pages/${id}`)).json()) as { content: Block[] }).content;

/** Capturas para revisar a ojo: en CI van al artifact e2e-results. */
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-shortcuts-${name}.png` });
}

const editable = (page: Page, text: string) => page.locator('.docs-blocks .docs-editable', { hasText: text });

/** Selecciona `word` dentro del bloque que tiene `text` (un rango de verdad, como arrastrar el mouse). */
async function selectWord(page: Page, text: string, word: string) {
  await editable(page, text).first().evaluate((el, w) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const at = (n as Text).data.indexOf(w);
      if (at === -1) continue;
      (el as HTMLElement).focus();
      const range = document.createRange();
      range.setStart(n, at);
      range.setEnd(n, at + w.length);
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
      return;
    }
    throw new Error(`"${w}" not found`);
  }, word);
}

test('Docs: un número convierte el bloque sin sacar las manos del teclado', async ({ request, page }) => {
  const doc = await pageWith(request, `Atajos ${uid()}`, [
    { id: 'a', type: 'paragraph', content: 'Un título' },
    { id: 'b', type: 'paragraph', content: 'Una tarea' },
    { id: 'c', type: 'paragraph', content: 'Un punto' },
    { id: 'd', type: 'heading', level: 2, content: 'Vuelve a texto' },
    { id: 'e', type: 'paragraph', content: 'const x = 1' },
  ]);
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });

  // Ctrl+Shift+número (Windows y Linux) y Cmd+Opt+número (Mac) hacen lo mismo.
  await editable(page, 'Un título').click();
  await page.keyboard.press('Control+Shift+Digit2');
  await editable(page, 'Una tarea').click();
  await page.keyboard.press('Meta+Alt+Digit4');
  await editable(page, 'Un punto').click();
  await page.keyboard.press('Control+Shift+Digit5');
  await editable(page, 'Vuelve a texto').click();
  await page.keyboard.press('Control+Shift+Digit0');
  await editable(page, 'const x = 1').click();
  await page.keyboard.press('Control+Shift+Digit8');
  await expect
    .poll(async () => (await saved(request, doc.id)).map((b) => `${b.type}${b.level ?? ''}`), { timeout: 10_000 })
    .toEqual(['heading2', 'todo', 'bulleted_list_item', 'paragraph', 'code']);
  // El texto queda igual y el cursor sigue en el bloque: se sigue escribiendo ahí.
  await editable(page, 'Un punto').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Control+Shift+Digit6');
  await page.keyboard.type(' y sigo');
  await expect(editable(page, 'Un punto y sigo')).toBeVisible();
  await expect.poll(async () => (await saved(request, doc.id))[2]).toMatchObject({ type: 'numbered_list_item', content: 'Un punto y sigo' });

  // El menú "Turn into" muestra el atajo de cada tipo.
  await page.locator('.docs-block-outer', { hasText: 'Un título' }).first().hover();
  await page.locator('.docs-block-outer', { hasText: 'Un título' }).first().locator('.docs-block-grip').click();
  await page.getByRole('menuitem', { name: /Turn into/ }).click();
  const sub = page.locator('.docs-bmenu-sub');
  await expect(sub.getByRole('menuitem', { name: /Heading 1/ }).first().locator('.docs-bmenu-kbd')).toHaveText(/^(⌘⌥1|Ctrl\+Shift\+1)$/);
  await expect(sub.getByRole('menuitem', { name: /^Callout/ }).locator('.docs-bmenu-kbd')).toHaveCount(0);
  await shot(page, 'turn-into-menu');
  await page.keyboard.press('Escape');

  // El 9 crea una subpágina (lo mismo que /page): deja el link debajo y entra a escribirla.
  await editable(page, 'Vuelve a texto').click();
  await page.keyboard.press('Control+Shift+Digit9');
  await expect(page).not.toHaveURL(new RegExp(`${doc.id}$`), { timeout: 15_000 });
  const childId = page.url().split('/').pop()!;
  const child = (await (await request.get(`/api/docs/pages/${childId}`)).json()) as { parent_id: string | null };
  expect(child.parent_id).toBe(doc.id);
  await expect.poll(async () => (await saved(request, doc.id))[4]?.content ?? '', { timeout: 10_000 }).toContain(`data-page="${childId}"`);
});

test('Docs: código en línea, tachado y resaltado con el teclado', async ({ request, page }) => {
  const doc = await pageWith(request, `Formato ${uid()}`, [{ id: 'a', type: 'paragraph', content: 'uno dos tres cuatro' }]);
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });

  await selectWord(page, 'uno dos', 'uno');
  await page.keyboard.press('ControlOrMeta+e');
  await selectWord(page, 'uno dos', 'dos');
  await page.keyboard.press('ControlOrMeta+Shift+s');
  await selectWord(page, 'uno dos', 'tres');
  await page.keyboard.press('ControlOrMeta+Shift+x');
  await selectWord(page, 'uno dos', 'cuatro');
  await page.keyboard.press('ControlOrMeta+Shift+h');
  await expect
    .poll(async () => (await saved(request, doc.id))[0].content, { timeout: 10_000 })
    .toBe('<code>uno</code> <s>dos</s> <s>tres</s> <span data-color="yellow_bg">cuatro</span>');
  await shot(page, 'inline-format');

  // El mismo atajo lo saca.
  await selectWord(page, 'uno dos', 'uno');
  await page.keyboard.press('ControlOrMeta+e');
  await selectWord(page, 'uno dos', 'cuatro');
  await page.keyboard.press('ControlOrMeta+Shift+h');
  await expect.poll(async () => (await saved(request, doc.id))[0].content, { timeout: 10_000 }).toBe('uno <s>dos</s> <s>tres</s> cuatro');
  // La barra de formato dice el atajo de cada botón.
  await selectWord(page, 'uno dos', 'uno');
  await expect(page.locator('.docs-format-toolbar').getByRole('button', { name: 'Inline code' })).toHaveAttribute('title', /Inline code \((⌘|Ctrl\+)E\)/);
});

test('Docs: `:nombre` ofrece emojis y `:nombre:` lo escribe', async ({ request, page }) => {
  const doc = await pageWith(request, `Emoji ${uid()}`, [{ id: 'a', type: 'paragraph', content: '' }]);
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  const first = page.locator('.docs-blocks .docs-editable').first();
  await first.click();

  // La lista aparece al tipear el nombre; flechas y Enter eligen, y se sigue escribiendo.
  await page.keyboard.type('Sale hoy :fueg');
  const popover = page.getByTestId('docs-emoji-popover');
  await expect(popover).toBeVisible();
  await expect(popover.getByRole('option').first()).toHaveText(/🔥\s*:fuego:/);
  await expect(popover.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await shot(page, 'emoji-popover');
  await page.keyboard.press('Enter');
  await expect(popover).toHaveCount(0);
  await expect(first).toHaveText('Sale hoy 🔥');
  await page.keyboard.type(' y va');

  // Cerrado con los segundos dos puntos queda el emoji sin elegir nada.
  await page.keyboard.type(' :tada:');
  await expect(first).toHaveText('Sale hoy 🔥 y va 🎉');

  // Esc cierra la lista y deja el texto como se escribió; después Enter hace una línea nueva.
  await page.keyboard.type(' :rock');
  await expect(popover).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
  await expect(first).toHaveText('Sale hoy 🔥 y va 🎉 :rock');
  // Con el mouse también se elige, y un clic afuera cierra.
  await page.keyboard.type('e');
  await expect(popover).toBeVisible();
  await popover.getByRole('option').first().click();
  await expect(first).toHaveText('Sale hoy 🔥 y va 🎉 🚀');
  await page.keyboard.type(' :coh');
  await expect(popover).toBeVisible();
  await page.locator('.docs-title').click();
  await expect(popover).toHaveCount(0);

  // Una hora o una URL no abren nada, y Enter sigue siendo Enter.
  await first.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Reunión a las 10:30 en http://ejemplo.com :)');
  await expect(popover).toHaveCount(0);
  await expect
    .poll(async () => (await saved(request, doc.id))[0].content, { timeout: 10_000 })
    .toContain('10:30');

  // En el teléfono la lista entra en la pantalla.
  await page.setViewportSize({ width: 390, height: 844 });
  await first.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' :smi');
  await expect(popover).toBeVisible();
  const box = (await popover.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect((await popover.getByRole('option').first().boundingBox())!.height).toBeGreaterThanOrEqual(32);
  await shot(page, 'emoji-popover-390');
  await page.keyboard.press('Escape');
});
